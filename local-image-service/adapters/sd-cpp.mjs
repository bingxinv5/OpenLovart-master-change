import { spawn } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync } from 'node:fs';
import { createServer } from 'node:net';
import { dirname, isAbsolute, join, resolve } from 'node:path';

const sleep = (ms) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms));
const filePath = (root, path) => isAbsolute(path) ? path : resolve(root, path);

function requiredFile(root, path, label) {
  const fullPath = filePath(root, path);
  if (!existsSync(fullPath)) throw new Error(`${label} 不存在：${fullPath}`);
  return fullPath;
}

async function readJson(response) {
  try { return await response.json(); } catch { return {}; }
}

function upstreamError(data, fallback) {
  const detail = data?.error?.message ?? data?.error;
  return typeof detail === 'string' && detail ? detail : fallback;
}

async function assertPortAvailable(port) {
  await new Promise((done, reject) => {
    const probe = createServer();
    probe.once('error', () => reject(new Error(`本机模型端口 ${port} 已被其他进程占用`)));
    probe.listen(port, '127.0.0.1', () => probe.close(done));
  });
}

export const sdCppAdapter = {
  async start({ config, port, root }) {
    await assertPortAvailable(port);
    const executable = requiredFile(root, config.executable, 'sd-server');
    const diffusion = requiredFile(root, config.diffusion, 'diffusion');
    const textEncoder = requiredFile(root, config.textEncoder, 'text encoder');
    const vae = requiredFile(root, config.vae, 'VAE');
    const args = [
      '--diffusion-model', diffusion,
      '--llm', textEncoder,
      '--vae', vae,
      '--backend', config.backend ?? 'CUDA0',
      '--max-vram', String(-Math.max(1, Number(config.vramReserveGiB) || 1)),
      '--cfg-scale', String(config.guidanceScale ?? 6),
      '--sampling-method', config.samplingMethod ?? 'euler',
      '--listen-ip', '127.0.0.1',
      '--listen-port', String(port),
      '--log-level', 'info',
    ];
    if (config.vision) args.push('--llm_vision', requiredFile(root, config.vision, 'vision projection'));
    if (config.offloadToCpu) args.push('--offload-to-cpu');
    if (config.flashAttention) args.push('--fa');
    if (config.vaeTiling) args.push('--vae-tiling');
    if (config.streamLayers) args.push('--stream-layers');

    const logDir = join(root, '.runtime');
    mkdirSync(logDir, { recursive: true });
    const logFd = openSync(join(logDir, 'local-image-native.log'), 'a');
    let child;
    try {
      child = spawn(executable, args, {
        cwd: dirname(executable),
        stdio: ['ignore', logFd, logFd],
        windowsHide: true,
      });
    } finally {
      closeSync(logFd);
    }
    let startupError = null;
    child.on('error', (error) => {
      startupError = error;
      console.error('[local-image] native process error:', error);
    });
    const handle = { child, baseUrl: `http://127.0.0.1:${port}`, config };
    try {
      for (let attempt = 0; attempt < 60; attempt++) {
        if (startupError) throw startupError;
        if (!this.isAlive(handle)) throw new Error(`sd-server 已退出，代码 ${child.exitCode}`);
        try {
          const response = await fetch(`${handle.baseUrl}/`, { signal: AbortSignal.timeout(1000) });
          if (response.ok) return handle;
        } catch { /* Wait for the child to bind its loopback port. */ }
        await sleep(500);
      }
      throw new Error('sd-server 启动超时');
    } catch (error) {
      await this.stop(handle);
      throw error;
    }
  },

  isAlive(handle) {
    return handle.child.exitCode === null && handle.child.signalCode === null;
  },

  async stop(handle) {
    const child = handle.child;
    if (!this.isAlive(handle)) return;
    child.kill();
    await Promise.race([
      new Promise((done) => child.once('exit', done)),
      sleep(10_000),
    ]);
    if (this.isAlive(handle) && process.platform === 'win32' && child.pid) {
      const killer = spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
      await new Promise((done) => killer.once('exit', done));
    }
    if (this.isAlive(handle)) throw new Error('无法停止先前的本机模型进程');
  },

  async generate(handle, request, onProgress) {
    const body = {
      prompt: request.prompt,
      width: request.width,
      height: request.height,
      seed: -1,
      batch_count: 1,
      output_format: 'png',
      sample_params: {
        sample_steps: handle.config.sampleSteps ?? 20,
        sample_method: handle.config.samplingMethod ?? 'euler',
        guidance: { txt_cfg: handle.config.guidanceScale ?? 6 },
      },
      ...(request.referenceImages.length ? { ref_images: request.referenceImages } : {}),
    };
    const response = await fetch(`${handle.baseUrl}/sdcpp/v1/img_gen`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    });
    const data = await readJson(response);
    if (!response.ok) throw new Error(upstreamError(data, `sd-server 提交失败 (${response.status})`));
    if (typeof data.id !== 'string' || !/^job_[A-Za-z0-9_-]+$/.test(data.id)) {
      throw new Error('sd-server 未返回有效任务号');
    }

    const deadline = Date.now() + 45 * 60 * 1000;
    while (Date.now() < deadline) {
      await sleep(1500);
      if (!this.isAlive(handle)) throw new Error('本机模型进程意外退出');
      const result = await fetch(`${handle.baseUrl}/sdcpp/v1/jobs/${data.id}`, {
        signal: AbortSignal.timeout(15_000),
      });
      const status = await readJson(result);
      if (!result.ok) throw new Error(upstreamError(status, `sd-server 状态查询失败 (${result.status})`));
      if (status.status === 'completed') {
        const encoded = status.result?.images?.[0]?.b64_json;
        if (typeof encoded !== 'string' || !encoded.startsWith('iVBORw0KGgo')) {
          throw new Error('sd-server 未返回有效 PNG');
        }
        return `data:image/png;base64,${encoded}`;
      }
      if (status.status === 'failed' || status.status === 'cancelled') {
        throw new Error(upstreamError(status, '本机生图失败'));
      }
      if (status.status !== 'queued' && status.status !== 'generating') {
        throw new Error('sd-server 返回未知任务状态');
      }
      onProgress(typeof status.progress === 'number' ? status.progress : 2);
    }
    throw new Error('本机模型生成超时');
  },
};
