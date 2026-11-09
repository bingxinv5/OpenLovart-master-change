import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LocalImageScheduler } from './scheduler.mjs';
import { sdCppAdapter } from './adapters/sd-cpp.mjs';

const serviceRoot = dirname(fileURLToPath(import.meta.url));
const projectRoot = resolve(serviceRoot, '..');
const models = JSON.parse(readFileSync(resolve(projectRoot, 'src/lib/local-image-models.json'), 'utf8'));
const runtimeConfigs = JSON.parse(readFileSync(process.env.LOCAL_IMAGE_RUNTIME_CONFIG || resolve(serviceRoot, 'models.runtime.json'), 'utf8'));
const modelById = new Map();
for (const model of models) {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(model.id) || modelById.has(model.id)) throw new Error('本机模型注册表存在无效或重复的 ID');
  if (!runtimeConfigs[model.id] || runtimeConfigs[model.id].adapter !== model.adapter) throw new Error(`本机模型 ${model.id} 缺少匹配的运行配置`);
  if (!Object.keys(model.sizes).length || !model.aspectRatios.length || !Number.isInteger(model.dimensionMultiple) || model.dimensionMultiple < 1) {
    throw new Error(`本机模型 ${model.id} 的尺寸配置无效`);
  }
  if (!Number.isInteger(model.maxReferenceImages) || model.maxReferenceImages < 0 || model.maxReferenceImages > 6 || model.maxGenerateCount !== 1) {
    throw new Error(`本机模型 ${model.id} 的任务能力配置无效`);
  }
  modelById.set(model.id, model);
}

const port = Number(process.env.LOCAL_IMAGE_PORT || 18234);
const nativePort = Number(process.env.LOCAL_IMAGE_NATIVE_PORT || 18235);
if (!Number.isInteger(port) || !Number.isInteger(nativePort) || port < 1024 || nativePort < 1024 || port > 65535 || nativePort > 65535 || port === nativePort) {
  throw new Error('本机服务和模型端口必须是不同的有效端口');
}
const scheduler = new LocalImageScheduler({
  adapters: { 'sd-cpp': sdCppAdapter },
  runtimeConfigs,
  nativePort,
  root: projectRoot,
});
const maxRequestBytes = 2 * 1024 * 1024 + Math.max(...models.map((model) => model.maxReferenceImages), 1) * 14 * 1024 * 1024;

function send(response, status, data) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(data));
}

async function readBody(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > maxRequestBytes) throw Object.assign(new Error('请求数据超过本机模型允许的大小'), { status: 413 });
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw Object.assign(new Error('无效的 JSON 请求'), { status: 400 }); }
}

function normalizeRequest(body) {
  const model = modelById.get(body?.model);
  if (!model) throw Object.assign(new Error('本机模型未注册'), { status: 400 });
  if (typeof body.prompt !== 'string' || !body.prompt.trim() || body.prompt.length > 20_000) {
    throw Object.assign(new Error('提示词无效'), { status: 400 });
  }
  const imageSize = body.imageSize ?? model.defaultSize;
  const longEdge = model.sizes[imageSize];
  if (!Number.isInteger(longEdge) || longEdge < 32 || longEdge > 4096) {
    throw Object.assign(new Error('本机模型不支持该分辨率'), { status: 400 });
  }
  const aspectRatio = body.aspectRatio === 'auto' || body.aspectRatio == null ? model.defaultAspectRatio : body.aspectRatio;
  if (!model.aspectRatios.includes(aspectRatio)) throw Object.assign(new Error('本机模型不支持该画面比例'), { status: 400 });
  const [horizontal, vertical] = aspectRatio.split(':').map(Number);
  if (!Number.isInteger(horizontal) || !Number.isInteger(vertical) || horizontal < 1 || vertical < 1) {
    throw Object.assign(new Error('画面比例配置无效'), { status: 500 });
  }
  const round = (value) => Math.max(model.dimensionMultiple, Math.round(value / model.dimensionMultiple) * model.dimensionMultiple);
  const width = horizontal >= vertical ? longEdge : round(longEdge * horizontal / vertical);
  const height = horizontal >= vertical ? round(longEdge * vertical / horizontal) : longEdge;
  const referenceImages = body.referenceImages ?? [];
  if (!Array.isArray(referenceImages) || referenceImages.length > model.maxReferenceImages
    || referenceImages.some((image) => typeof image !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(image) || image.length > 14 * 1024 * 1024)) {
    throw Object.assign(new Error('参考图数量或格式无效'), { status: 400 });
  }
  if (body.generateCount != null && body.generateCount !== 1) {
    throw Object.assign(new Error('本机模型每次仅生成一张图片'), { status: 400 });
  }
  return { model: model.id, prompt: body.prompt, width, height, referenceImages };
}

const server = createServer(async (request, response) => {
  try {
    const path = new URL(request.url, `http://127.0.0.1:${port}`).pathname;
    if (request.method === 'GET' && path === '/v1/health') {
      send(response, 200, { status: 'ok', ...scheduler.state() });
      return;
    }
    if (request.method === 'GET' && path === '/v1/models') {
      send(response, 200, { models });
      return;
    }
    if (request.method === 'POST' && path === '/v1/jobs') {
      const job = scheduler.enqueue(normalizeRequest(await readBody(request)));
      send(response, 202, { id: job.id, status: job.status });
      return;
    }
    const jobMatch = request.method === 'GET' && /^\/v1\/jobs\/(job_[A-Za-z0-9_-]+)$/.exec(path);
    if (jobMatch) {
      scheduler.prune();
      const job = scheduler.get(jobMatch[1]);
      send(response, job ? 200 : 404, job ?? { error: '本机任务已失效' });
      return;
    }
    send(response, 404, { error: '路径不存在' });
  } catch (error) {
    send(response, error?.status ?? 500, { error: error instanceof Error ? error.message : '本机服务错误' });
  }
});

server.on('error', (error) => {
  console.error('[local-image] listener error:', error.message);
  process.exitCode = 1;
});
server.listen(port, '127.0.0.1', () => {
  console.log(`[local-image] listening at http://127.0.0.1:${port}; native port ${nativePort}; models ${models.map((model) => model.id).join(', ')}`);
});

let closing = false;
async function close() {
  if (closing) return;
  closing = true;
  server.close();
  await scheduler.shutdown();
  process.exit();
}
process.on('SIGINT', close);
process.on('SIGTERM', close);
