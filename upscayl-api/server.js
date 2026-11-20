const express = require('express');
const multer = require('multer');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const { v4: uuidv4 } = require('uuid');

const app = express();
const PORT = Number(process.env.PORT) || 3001;
const HOST = process.env.HOST || '127.0.0.1';
const ALLOWED_ORIGIN = process.env.ALLOWED_ORIGIN || 'http://localhost:3000';
const PUBLIC_BASE_URL = (process.env.PUBLIC_BASE_URL || `http://${HOST}:${PORT}`).replace(/\/+$/, '');

const UPSCAYL_BIN = path.join(__dirname, 'bin', 'upscayl-bin.exe');
const MODELS_PATH = path.join(__dirname, 'models');
const UPLOAD_DIR = path.join(__dirname, 'uploads');
const OUTPUT_DIR = path.join(__dirname, 'outputs');

[UPLOAD_DIR, OUTPUT_DIR].forEach(dir => {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
});

app.use(cors({
  origin(origin, callback) {
    if (!origin || origin === ALLOWED_ORIGIN) return callback(null, true);
    return callback(new Error('Origin is not allowed'));
  }
}));
app.use(express.json({ limit: '50mb' }));
app.use('/outputs', express.static(OUTPUT_DIR));

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOAD_DIR),
  filename: (req, file, cb) => cb(null, uuidv4() + path.extname(file.originalname))
});
const upload = multer({ storage, limits: { fileSize: 50 * 1024 * 1024 } });

const MODELS = ['upscayl-standard-4x','upscayl-lite-4x','high-fidelity-4x','remacri-4x','ultramix-balanced-4x','ultrasharp-4x','digital-art-4x'];
const tasks = new Map();

function outputOptions(body) {
  const format = String(body.format || 'png').toLowerCase().replace(/^jpeg$/, 'jpg');
  const scale = Number(body.scale ?? 4);
  const compression = Number(body.compression ?? 0);
  const model = body.model || 'upscayl-standard-4x';
  if (!['jpg', 'png', 'webp'].includes(format) || ![2, 3, 4].includes(scale)
      || !Number.isInteger(compression) || compression < 0 || compression > 100
      || typeof model !== 'string' || !/^[a-z0-9][a-z0-9._-]*$/i.test(model)) {
    throw Object.assign(new Error('Invalid upscale options'), { status: 400 });
  }
  return { model, scale, compression, format };
}

async function removeTemporaryFile(file) {
  try { await fs.promises.unlink(file); }
  catch (error) { if (error.code !== 'ENOENT') console.warn('[Upscayl] Cleanup failed:', error.message); }
}

function upscale(input, output, opts) {
  return new Promise((resolve, reject) => {
    const args = ['-i', input, '-o', output, '-m', MODELS_PATH, '-n', opts.model, '-s', String(opts.scale), '-f', opts.format, '-c', String(opts.compression)];
    const proc = spawn(UPSCAYL_BIN, args, { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
    let detail = '';
    proc.stderr.on('data', chunk => { detail = (detail + chunk).slice(-8192); });
    proc.on('error', reject);
    proc.on('close', code => {
      if (code === 0 && fs.existsSync(output)) resolve();
      else reject(new Error(detail.trim() || 'Upscayl failed'));
    });
  });
}

async function processUpload(input, output, options) {
  try {
    await upscale(input, output, options);
  } catch (error) {
    await removeTemporaryFile(output);
    throw error;
  } finally {
    await removeTemporaryFile(input);
  }
}

app.get('/api/health', (req, res) => res.json({ status: 'ok', models: MODELS }));
app.get('/api/models', (req, res) => res.json({ status: 'success', data: MODELS.map(id => ({ id, scale: 4 })) }));

// Multer has already written the upload when validation starts.
async function validateUpload(req, res, next) {
  if (!req.file) return res.status(400).json({ error: 'No image' });
  try {
    res.locals.options = outputOptions(req.body);
    next();
  } catch (error) {
    await removeTemporaryFile(req.file.path);
    res.status(400).json({ error: error.message });
  }
}

app.post('/api/upscale', upload.single('image'), validateUpload, async (req, res) => {
  const options = res.locals.options;
  const outName = path.parse(req.file.filename).name + '_up.' + options.format;
  try {
    await processUpload(req.file.path, path.join(OUTPUT_DIR, outName), options);
    res.json({ status: 'success', data: { fileName: outName, downloadUrl: '/outputs/' + outName, fullUrl: PUBLIC_BASE_URL + '/outputs/' + outName } });
  } catch (error) { res.status(500).json({ error: error.message }); }
});

app.post('/api/upscale/base64', async (req, res) => {
  let inPath;
  let outPath;
  try {
    const { image } = req.body;
    if (typeof image !== 'string' || !image) return res.status(400).json({ error: 'No image' });
    const options = outputOptions(req.body);
    const dataUrl = image.startsWith('data:') ? /^data:image\/(\w+);base64,([\s\S]+)$/i.exec(image) : null;
    if (image.startsWith('data:') && !dataUrl) return res.status(400).json({ error: 'Invalid base64' });
    const encoded = (dataUrl ? dataUrl[2] : image).replace(/\s/g, '');
    if (!/^[a-zA-Z0-9+/]+={0,2}$/.test(encoded) || encoded.length % 4 === 1) return res.status(400).json({ error: 'Invalid base64' });
    const input = Buffer.from(encoded, 'base64');
    if (!input.length) return res.status(400).json({ error: 'Invalid base64' });
    const id = uuidv4();
    inPath = path.join(UPLOAD_DIR, id + '.' + (dataUrl?.[1].toLowerCase().replace(/^jpeg$/, 'jpg') || 'png'));
    outPath = path.join(OUTPUT_DIR, id + '_up.' + options.format);
    await fs.promises.writeFile(inPath, input);
    await upscale(inPath, outPath, options);
    const out = await fs.promises.readFile(outPath);
    const mime = options.format === 'jpg' ? 'jpeg' : options.format;
    res.json({ status: 'success', data: { image: 'data:image/' + mime + ';base64,' + out.toString('base64'), size: out.length } });
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  } finally {
    await Promise.all([inPath, outPath].filter(Boolean).map(removeTemporaryFile));
  }
});

app.post('/api/upscale/async', upload.single('image'), validateUpload, (req, res) => {
  const options = res.locals.options;
  const taskId = uuidv4();
  const outName = taskId + '_up.' + options.format;
  const task = { id: taskId, status: 'processing', progress: 0 };
  tasks.set(taskId, task);
  res.json({ status: 'success', data: { taskId } });
  processUpload(req.file.path, path.join(OUTPUT_DIR, outName), options)
    .then(() => Object.assign(task, { status: 'completed', progress: 100, downloadUrl: '/outputs/' + outName }))
    .catch(error => Object.assign(task, { status: 'failed', error: error.message }));
});

app.get('/api/task/:id', (req, res) => {
  const t = tasks.get(req.params.id);
  if (!t) return res.status(404).json({ error: 'Not found' });
  res.json({ status: 'success', data: t });
});

app.listen(PORT, HOST, () => console.log('Upscayl API running on ' + PUBLIC_BASE_URL));
