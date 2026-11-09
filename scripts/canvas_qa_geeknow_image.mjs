import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import sharp from 'sharp';

const baseUrl = process.argv.find(arg => arg.startsWith('--base-url='))?.slice('--base-url='.length)
  || process.env.CANVAS_QA_BASE_URL || 'http://127.0.0.1:3000/canvas';
const output = new URL('../output/playwright/', import.meta.url);
await mkdir(output, { recursive: true });
const gif = await sharp(Buffer.concat([Buffer.alloc(32 * 32 * 3), Buffer.alloc(32 * 32 * 3, 255)]), {
  raw: { width: 32, height: 64, channels: 3, pageHeight: 32 },
}).gif({ delay: [300, 300], loop: 0 }).toBuffer();
const png = await sharp({ create: { width: 32, height: 32, channels: 4, background: '#ff6600' } }).png().toBuffer();
const gifUrl = `data:image/gif;base64,${gif.toString('base64')}`;
const pngUrl = `data:image/png;base64,${png.toString('base64')}`;
const browser = await chromium.launch({ headless: true }).catch(() => chromium.launch({ headless: true, channel: 'chrome' }));
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const checks = [];
let captured;
let warning;
let submissions = 0;
const settingsButton = () => page.getByRole('button').filter({ has: page.locator('svg.lucide-settings-2') }).last();
const preview = () => page.locator('[data-image-content-kind="imgref"]').first();
const record = label => { checks.push(label); console.log(`PASS: ${label}`); };

// Only intercepted local fixtures are generated. This QA never submits a paid request.
await page.route('**/api/generate-image', async route => {
  captured = route.request().postDataJSON();
  submissions++;
  await route.fulfill({ json: { taskId: `magicapi-local:qa-geeknow26-${submissions}`, status: 'pending' } });
});
await page.route('**/api/image-status?*', route => route.fulfill({ json: {
  status: 'completed', imageData: warning ? pngUrl : gifUrl, images: [warning ? pngUrl : gifUrl], warning,
  media: [{ mimeType: warning ? 'image/png' : 'image/gif', width: 32, height: 32, frameCount: warning ? 1 : 2, durationMs: warning ? undefined : 600, animated: !warning }],
} }));

try {
  await page.goto(baseUrl, { waitUntil: 'networkidle', timeout: 60_000 });
  await page.getByRole('button', { name: '添加与生成', exact: true }).click();
  await page.getByRole('button', { name: /图像生成器/ }).click();
  await page.getByRole('button', { name: /^(gemini|nano-banana|gpt-image|qwen-image)/ }).last().click();
  await page.getByRole('button', { name: 'gpt-image-2.6-flare', exact: true }).click();
  await settingsButton().click();
  await page.getByRole('button', { name: '16:9', exact: true }).click();
  await page.getByRole('button', { name: /^2K/ }).click();
  await page.getByRole('button', { name: 'GIF 动图', exact: true }).click();
  await page.getByRole('spinbutton', { name: 'GIF 帧数', exact: true }).fill('12');
  await page.getByRole('spinbutton', { name: 'GIF 每帧时长', exact: true }).fill('120');
  await page.getByRole('button', { name: '最高', exact: true }).click();
  await page.getByRole('button', { name: 'PNG 图片', exact: true }).click();
  assert.equal(await page.getByRole('button', { name: /^2K/ }).getAttribute('aria-pressed'), 'true');
  assert.match(await settingsButton().innerText(), /1920x1080/);
  await page.getByRole('button', { name: 'GIF 动图', exact: true }).click();
  await page.screenshot({ path: new URL('geeknow26-settings.png', output).pathname.replace(/^\/(\w:)/, '$1') });
  await settingsButton().click();
  await page.locator('input[type=file][accept="image/*"]').last().setInputFiles({ name: 'reference.png', mimeType: 'image/png', buffer: png });
  record('PNG dimensions survive switching output formats');

  async function generate(model) {
    captured = undefined;
    await page.getByRole('textbox', { name: '描述你想要生成的图片' }).fill('QA 根据参考图连续循环挥手');
    await page.getByRole('button', { name: '生成', exact: true }).last().click();
    await page.waitForFunction(() => !document.body.innerText.includes('加载画布中'));
    await page.getByRole('button', { name: '生成', exact: true }).last().waitFor();
    await page.waitForTimeout(100);
    await page.waitForFunction(() => Array.from(document.querySelectorAll('button')).some(button => button.textContent.trim() === '生成' && !button.disabled), { timeout: 20_000 });
    assert.equal(captured?.model, model);
    assert.equal(captured?.outputFormat, 'gif');
    assert.equal(captured?.frameCount, 12);
    assert.equal(captured?.frameDurationMs, 120);
    assert.equal(captured?.quality, 'max');
    assert.equal(captured?.referenceImages.length, 1);
    await preview().locator('img').first().waitFor();
  }

  await generate('gpt-image-2.6-flare');
  record('Flare submits reference images and every GIF parameter');
  await page.getByRole('button', { name: 'gpt-image-2.6-flare', exact: true }).click();
  await page.getByRole('button', { name: 'gpt-image-2.6-sunburst', exact: true }).click();
  await generate('gpt-image-2.6-sunburst');
  record('Sunburst submits reference images and every GIF parameter');

  await page.waitForURL(/id=/, { timeout: 15_000 });
  await page.getByText('已保存', { exact: true }).waitFor();
  await page.waitForTimeout(1200);
  await page.reload({ waitUntil: 'networkidle' });
  await preview().click();
  await settingsButton().click();
  assert.equal(await page.getByRole('spinbutton', { name: 'GIF 帧数', exact: true }).inputValue(), '12');
  assert.equal(await page.getByRole('spinbutton', { name: 'GIF 每帧时长', exact: true }).inputValue(), '120');
  await settingsButton().click();
  record('Format, quality and animation settings survive reload');

  const firstFrame = await preview().locator('img').first().screenshot();
  let changed = false;
  for (let attempt = 0; attempt < 5 && !changed; attempt++) {
    await page.waitForTimeout(160);
    changed = !firstFrame.equals(await preview().locator('img').first().screenshot());
  }
  assert.ok(changed, 'GIF preview must animate after reload');
  assert.equal(await preview().getAttribute('data-image-active-source'), 'image-store-original');
  record('Stored GIF plays after reload without a static LOD replacement');

  await page.getByRole('button', { name: '导出媒体', exact: true }).click();
  const waitingDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: '原格式', exact: true }).click();
  const download = await waitingDownload;
  assert.match(download.suggestedFilename(), /\.gif$/);
  const destination = new URL('geeknow26-original.gif', output);
  await download.saveAs(destination.pathname.replace(/^\/(\w:)/, '$1'));
  assert.deepEqual(await readFile(destination), gif);
  assert.equal(await page.getByTestId('canvas-area').evaluate(element => element.scrollTop), 0, 'Focusing the export controls must not scroll the canvas world');
  record('Original GIF export preserves all source bytes');

  warning = '本次未取得包含不同动作帧的有效 GIF，已保留静态结果。';
  await generate('gpt-image-2.6-sunburst');
  await page.getByText(warning, { exact: true }).first().waitFor();
  record('Static fallback is retained with an explicit animation warning');
  await writeFile(new URL('geeknow26-qa.json', output), JSON.stringify({ passed: checks.length, checks, submissions }, null, 2));
} catch (error) {
  await writeFile(new URL('geeknow26-qa-failure.json', output), JSON.stringify({ url:page.url(), text:await page.locator('body').innerText() }, null, 2));
  await page.screenshot({ path:new URL('geeknow26-qa-failure.png', output).pathname.replace(/^\/(\w:)/, '$1') });
  throw error;
} finally {
  await browser.close();
}
