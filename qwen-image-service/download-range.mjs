import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { appendFile, copyFile, mkdir, open, readFile, rename, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '.runtime', 'qwen21-eval', 'models');
const assets = {
  diffusion: {
    url: 'https://huggingface.co/leejet/Qwen-Image-2.1-GGUF/resolve/main/qwen_image_2.1-Q4_K.gguf',
    file: path.join(root, 'diffusion', 'qwen_image_2.1-Q4_K.gguf'),
    bytes: 4_197_494_816,
    sha256: '29f9c83c249ff0292fb2943fceddfa2319b446601866c82a4f8be062abea72c2',
  },
  text: {
    url: 'https://huggingface.co/Qwen/Qwen3-VL-8B-Instruct-GGUF/resolve/main/Qwen3VL-8B-Instruct-Q4_K_M.gguf',
    file: path.join(root, 'text_encoder', 'Qwen3VL-8B-Instruct-Q4_K_M.gguf'),
    bytes: 5_027_784_800,
    sha256: '67d1659bfe71b89d50b45a4ad1a9e5b997e5bb16ce5da66a6a6167abd569e9e2',
  },
  vision: {
    url: 'https://huggingface.co/Qwen/Qwen3-VL-8B-Instruct-GGUF/resolve/main/mmproj-Qwen3VL-8B-Instruct-F16.gguf',
    file: path.join(root, 'text_encoder', 'mmproj-Qwen3VL-8B-Instruct-F16.gguf'),
    bytes: 1_159_029_824,
    sha256: 'ca524100ebf825c9a870db1c580d03879e0da0ab2541697e2458e64891cf9d38',
  },
  vae: {
    url: 'https://huggingface.co/Comfy-Org/Qwen-Image-2.1/resolve/main/vae/qwen_image_2.1_vae_bf16.safetensors',
    file: path.join(root, 'vae', 'qwen_image_2.1_vae_bf16.safetensors'),
    bytes: 675_509_688,
    sha256: 'bb21f7473051e1ac368515dd3f2e15cd44d7a11748ee8823e1ddca3e4876b7c9',
  },
  cuda: {
    url: 'https://github.com/leejet/stable-diffusion.cpp/releases/download/master-920-2f88688/sd-master-2f88688-bin-win-cuda12-x64.zip',
    file: path.join(root, '..', 'downloads', 'sd-master-2f88688-bin-win-cuda12-x64.zip'),
    bytes: 333_462_536,
    sha256: '479133a03d5c861ce77e70354dbbe75dd6e8d9955d1d1c7b6b1456b4571e3039',
    prefixPart: true,
  },
  cudart: {
    url: 'https://github.com/leejet/stable-diffusion.cpp/releases/download/master-920-2f88688/cudart-sd-bin-win-cu12-x64.zip',
    file: path.join(root, '..', 'downloads', 'cudart-sd-bin-win-cu12-x64.zip'),
    bytes: 563_452_046,
    sha256: 'fe20366827d357c00797eebb58244dddab7fd9a348d70090c3871004c320f38d',
    prefixPart: true,
  },
};

const name = process.argv[2];
if (!Object.hasOwn(assets, name)) {
  console.error('Usage: node qwen-image-service/download-range.mjs diffusion|text|vision|vae|cuda|cudart');
  process.exit(2);
}

const asset = assets[name];
const chunkBytes = 256 * 1024;
const concurrency = Number(process.env.QWEN_DOWNLOAD_CONCURRENCY ?? 128);
if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 512) {
  throw new Error('QWEN_DOWNLOAD_CONCURRENCY must be an integer from 1 to 512');
}
const partPath = `${asset.file}.range.part`;
const progressPath = `${partPath}.segments`;
const chunkCount = Math.ceil(asset.bytes / chunkBytes);

async function sha256(file) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

async function getExistingSize(file) {
  try { return (await stat(file)).size; } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

async function fetchChunk(index) {
  const start = index * chunkBytes;
  const end = Math.min(asset.bytes - 1, start + chunkBytes - 1);
  const sources = asset.url.startsWith('https://huggingface.co/')
    ? [asset.url, asset.url.replace('https://huggingface.co/', 'https://hf-mirror.com/')]
    : [asset.url];
  for (let attempt = 1; attempt <= 8; attempt++) {
    try {
      const response = await fetch(sources[(attempt - 1) % sources.length], {
        headers: { Range: `bytes=${start}-${end}` },
        signal: AbortSignal.timeout(90_000),
      });
      const expectedRange = `bytes ${start}-${end}/${asset.bytes}`;
      if (response.status !== 206 || response.headers.get('content-range') !== expectedRange) {
        throw new Error(`HTTP ${response.status}; content-range=${response.headers.get('content-range')}`);
      }
      const bytes = Buffer.from(await response.arrayBuffer());
      if (bytes.length !== end - start + 1) throw new Error(`Expected ${end - start + 1} bytes, got ${bytes.length}`);
      return { start, bytes };
    } catch (error) {
      if (attempt === 8) throw new Error(`Chunk ${index} failed after 8 attempts: ${error.message}`);
      await new Promise((resolve) => setTimeout(resolve, attempt * 2_000));
    }
  }
}

async function main() {
  await mkdir(path.dirname(asset.file), { recursive: true });
  const existingFinal = await getExistingSize(asset.file);
  if (existingFinal !== null) {
    if (existingFinal === asset.bytes && await sha256(asset.file) === asset.sha256) {
      console.log(`${name}: verified existing file`);
      return;
    }
    throw new Error(`Existing final file has wrong size or hash: ${asset.file}`);
  }

  let oldSize = await getExistingSize(partPath);
  let seededPrefix = false;
  if (oldSize === null && asset.prefixPart) {
    const prefixPath = `${asset.file}.part`;
    const prefixBytes = await getExistingSize(prefixPath);
    if (prefixBytes !== null) {
      if (prefixBytes > asset.bytes) throw new Error(`Oversized partial file: ${prefixPath}`);
      await copyFile(prefixPath, partPath);
      oldSize = prefixBytes;
      const prefixChunks = Math.floor(prefixBytes / chunkBytes);
      await writeFile(progressPath, Array.from({ length: prefixChunks }, (_, index) => `${index}\n`).join(''));
      seededPrefix = true;
      console.log(`${name}: copied ${prefixBytes} bytes of existing partial download`);
    }
  }
  const completed = new Set();
  if (oldSize === asset.bytes || seededPrefix) {
    try {
      const lines = (await readFile(progressPath, 'utf8')).split(/\r?\n/);
      for (const line of lines) {
        const index = Number(line);
        if (line && Number.isInteger(index) && index >= 0 && index < chunkCount) completed.add(index);
      }
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }

  const file = await open(partPath, oldSize === null ? 'w+' : 'r+');
  try {
    if (oldSize !== asset.bytes) {
      await file.truncate(asset.bytes);
      if (!seededPrefix) {
        completed.clear();
        await writeFile(progressPath, '');
      }
    }
    const pending = Array.from({ length: chunkCount }, (_, index) => index).filter((index) => !completed.has(index));
    let cursor = 0;
    let firstError = null;
    let failedChunks = 0;
    let newlyDownloaded = 0;
    const started = Date.now();
    console.log(`${name}: ${completed.size}/${chunkCount} chunks already present; ${concurrency} parallel downloads`);
    const ticker = setInterval(() => {
      const seconds = (Date.now() - started) / 1000;
      const mib = newlyDownloaded / 1024 / 1024;
      console.log(`${name}: ${completed.size}/${chunkCount} chunks; ${mib.toFixed(0)} MiB new; ${(mib / seconds).toFixed(2)} MiB/s`);
    }, 15_000);
    try {
      await Promise.all(Array.from({ length: Math.min(concurrency, pending.length) }, async () => {
        while (cursor < pending.length) {
          const index = pending[cursor++];
          try {
            const { start, bytes } = await fetchChunk(index);
            let written = 0;
            while (written < bytes.length) {
              const result = await file.write(bytes, written, bytes.length - written, start + written);
              if (result.bytesWritten <= 0) throw new Error('File write made no progress');
              written += result.bytesWritten;
            }
            await appendFile(progressPath, `${index}\n`);
            completed.add(index);
            newlyDownloaded += bytes.length;
          } catch (error) {
            firstError ??= error;
            failedChunks++;
            console.error(error.message);
          }
        }
      }));
    } finally {
      clearInterval(ticker);
    }
    if (firstError) throw new Error(`${failedChunks} chunk(s) still missing; first error: ${firstError.message}. Run the same command again to resume.`);
    await file.sync();
  } finally {
    await file.close();
  }

  const actual = await sha256(partPath);
  if (actual !== asset.sha256) throw new Error(`SHA-256 mismatch for ${name}: ${actual}`);
  await rename(partPath, asset.file);
  console.log(`${name}: verified ${asset.bytes} bytes at ${asset.file}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
