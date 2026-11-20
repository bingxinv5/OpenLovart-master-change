import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const baseUrl = process.argv.find((arg) => arg.startsWith('--base-url='))?.slice('--base-url='.length)
  || process.env.CANVAS_QA_BASE_URL
  || 'http://127.0.0.1:3000/canvas';
const fixtureImage = {
  name: 'prompt-reference.png',
  mimeType: 'image/png',
  buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6sQgAAAAASUVORK5CYII=', 'base64'),
};

async function openGenerator(page, kind) {
  await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
  await page.getByTitle('添加与生成').click();
  await page.getByRole('button', { name: kind === 'image' ? /图像生成器/ : /视频生成器/ }).click();
  return page.getByRole('textbox', { name: kind === 'image' ? '描述你想要生成的图片' : '描述你想要生成的视频' });
}

async function readPrompt(editor) {
  return editor.evaluate((root) => {
    const parts = [];
    const walk = (node) => {
      if (node.nodeType === Node.TEXT_NODE) {
        parts.push((node.textContent || '').replace(/\u200b/g, ''));
      } else if (node.nodeType === Node.ELEMENT_NODE) {
        const token = node.getAttribute('data-prompt-mention-token');
        if (token) parts.push(token);
        else if (node.tagName === 'BR') parts.push('\n');
        else node.childNodes.forEach(walk);
      }
    };
    root.childNodes.forEach(walk);
    return root.innerHTML === '<br>' ? '' : parts.join('');
  });
}

async function typeMultilinePrompt(editor, text) {
  const [firstLine, ...otherLines] = text.split('\n');
  await editor.fill(firstLine);
  for (const line of otherLines) {
    await editor.press('Enter');
    if (line) await editor.type(line);
  }
}

const browser = await chromium.launch({ headless: true });
const checks = [
  ['image editor history and empty state', async (page) => {
    const editor = await openGenerator(page, 'image');
    await editor.fill('甲');
    await editor.press('Enter');
    assert.equal(await readPrompt(editor), '甲\n');
    await editor.press('ControlOrMeta+Z');
    assert.equal(await readPrompt(editor), '甲');
    await editor.press('ControlOrMeta+Shift+Z');
    assert.equal(await readPrompt(editor), '甲\n');
    await editor.press('ControlOrMeta+A');
    await editor.press('Backspace');
    assert.equal(await readPrompt(editor), '');
    assert.equal(await page.getByTestId('image-generator-panel').getByRole('button', { name: '生成', exact: true }).isDisabled(), true);
    await editor.press('ControlOrMeta+Z');
    assert.equal(await readPrompt(editor), '甲\n');
    await editor.press('ControlOrMeta+Shift+Z');
    assert.equal(await readPrompt(editor), '');
  }],
  ['HTML clipboard paste keeps paragraphs', async (page) => {
    const editor = await openGenerator(page, 'image');
    const nodeId = await page.locator('[data-element-id]').last().getAttribute('data-element-id');
    assert.ok(nodeId);
    await editor.fill('起');
    await page.evaluate(async () => navigator.clipboard.write([
      new ClipboardItem({ 'text/html': new Blob(['<p>甲</p><p>乙</p>'], { type: 'text/html' }) }),
    ]));
    await editor.press('End');
    await editor.press('ControlOrMeta+V');
    assert.equal(await readPrompt(editor), '起甲\n乙');
    await page.mouse.click(14, 100);
    await editor.waitFor({ state: 'hidden' });
    await page.locator(`[data-element-id="${nodeId}"]`).click();
    assert.equal(await readPrompt(page.getByRole('textbox', { name: '描述你想要生成的图片' })), '起甲\n乙');
  }],
  ['image mention popup keyboard and undo', async (page) => {
    const editor = await openGenerator(page, 'image');
    await editor.fill('@不存在');
    await editor.press('End');
    assert.equal(await page.getByText(/可引用的参考(?:图|素材)/).count(), 1);
    await editor.press('Escape');
    await page.waitForTimeout(80);
    assert.equal(await page.getByText(/可引用的参考(?:图|素材)/).count(), 0);
    await editor.press('Enter');
    assert.equal(await readPrompt(editor), '@不存在\n');
    await page.getByTestId('image-generator-panel').locator('input[type=file]').setInputFiles(fixtureImage);
    await editor.fill('描述 @');
    await editor.press('End');
    await editor.press('Enter');
    assert.equal(await readPrompt(editor), '描述 @图1 ');
    await editor.press('ControlOrMeta+Z');
    assert.equal(await readPrompt(editor), '描述 @');
  }],
  ['left boundary keeps drag selection', async (page) => {
    const editor = await openGenerator(page, 'image');
    await editor.fill('生成一只紫色树');
    await page.waitForTimeout(120);
    const box = await editor.boundingBox();
    assert.ok(box);
    await page.mouse.move(box.x + box.width * 0.7, box.y + 12);
    await page.mouse.down();
    await page.mouse.move(box.x - 90, box.y + 12, { steps: 1 });
    assert.ok((await page.evaluate(() => window.getSelection()?.toString() || '')).length > 0);
    await page.mouse.up();
    const selected = await page.evaluate(() => window.getSelection()?.toString() || '');
    assert.ok(selected.length > 0, 'dragging past the left edge should retain the selection');
    await editor.press('ControlOrMeta+C');
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), selected);
  }],
  ['selection direction stays stable outside the editor', async (page) => {
    const editor = await openGenerator(page, 'image');
    await typeMultilinePrompt(editor, 'test\ntest\nTEST');
    await page.waitForTimeout(120);
    const box = await editor.boundingBox();
    assert.ok(box);
    await page.mouse.move(box.x + 70, box.y + 12);
    await page.mouse.down();
    await page.mouse.move(box.x - 30, box.y + 12, { steps: 1 });
    const prefix = await page.evaluate(() => window.getSelection()?.toString());
    assert.equal(prefix, 'test');
    await page.mouse.move(box.x + 25, box.y + box.height + 30, { steps: 1 });
    assert.equal(await page.evaluate(() => window.getSelection()?.toString()), prefix);
    await page.mouse.up();
    await page.waitForTimeout(30);
    assert.equal(await page.evaluate(() => window.getSelection()?.toString()), prefix);
  }],
  ['moving from below to the left selects the prefix', async (page) => {
    const editor = await openGenerator(page, 'image');
    await typeMultilinePrompt(editor, 'test\ntest\nTEST');
    await page.waitForTimeout(120);
    const box = await editor.boundingBox();
    assert.ok(box);
    await page.mouse.move(box.x + 70, box.y + 12);
    await page.mouse.down();
    await page.mouse.move(box.x + 70, box.y + box.height + 30, { steps: 1 });
    assert.ok((await page.evaluate(() => window.getSelection()?.toString() || '')).includes('TEST'));
    await page.mouse.move(box.x - 30, box.y + box.height + 30, { steps: 1 });
    assert.equal(await page.evaluate(() => window.getSelection()?.toString()), 'test');
    await page.mouse.up();
    await page.waitForTimeout(30);
    assert.equal(await page.evaluate(() => window.getSelection()?.toString()), 'test');
  }],
  ['selection stays in editor after dragging beyond top edge', async (page) => {
    const editor = await openGenerator(page, 'image');
    await typeMultilinePrompt(editor, '生成一只\n老鼠\n\ndsaf sadf asd f');
    await page.waitForTimeout(120);
    const box = await editor.boundingBox();
    assert.ok(box);
    await page.mouse.move(box.x + 120, box.y + box.height - 12);
    await page.mouse.down();
    await page.mouse.move(box.x + 120, box.y - 55, { steps: 1 });
    assert.ok((await page.evaluate(() => window.getSelection()?.toString() || '')).length > 0);
    await page.mouse.up();
    const state = await editor.evaluate((root) => {
      const selection = window.getSelection();
      return {
        text: selection?.toString(),
        anchorInside: root.contains(selection?.anchorNode),
        focusInside: root.contains(selection?.focusNode),
        active: document.activeElement === root,
      };
    });
    assert.ok(state.text?.length > 0 && state.anchorInside && state.focusInside && state.active);
  }],
  ['multiline selection does not jump while grazing the left edge', async (page) => {
    const editor = await openGenerator(page, 'image');
    await typeMultilinePrompt(editor, '生成一只\n老鼠\n\ndsaf sadf asd f');
    const box = await editor.boundingBox();
    assert.ok(box);
    await page.mouse.move(box.x + 110, box.y + 12);
    await page.mouse.down();
    for (const [x, y] of [
      [box.x - 20, box.y + 12],
      [box.x - 20, box.y + 30],
      [box.x - 20, box.y + 40],
      [box.x + 5, box.y + 40],
      [box.x - 5, box.y + 40],
    ]) {
      await page.mouse.move(x, y, { steps: 1 });
      await page.evaluate(() => new Promise(requestAnimationFrame));
      assert.equal(await page.evaluate(() => window.getSelection()?.toString()), '生成一只');
    }
    await page.mouse.up();
    await page.waitForTimeout(30);
    await page.mouse.move(box.x + 25, box.y + 40);
    assert.equal(await page.evaluate(() => window.getSelection()?.toString()), '生成一只');
  }],
  ['mention copy keeps the token', async (page) => {
    const editor = await openGenerator(page, 'image');
    await page.getByTestId('image-generator-panel').locator('input[type=file]').setInputFiles(fixtureImage);
    await editor.fill('前 @图1 后');
    await editor.press('ControlOrMeta+A');
    await editor.press('ControlOrMeta+C');
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), '前 @图1 后');
  }],
  ['history recall refreshes mention thumbnail', async (page) => {
    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await page.evaluate((image) => localStorage.setItem('lovart_image_generation_history', JSON.stringify([{
      id: 'qa-prompt-history-image',
      prompt: '@图1',
      model: 'gemini-3-pro-image-preview',
      aspectRatio: '21:9',
      imageSize: '2K',
      quality: 'auto',
      generateCount: 1,
      referenceImages: [`data:image/png;base64,${image}`],
      createdAt: Date.now(),
    }])), 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+yF9kAAAAASUVORK5CYII=');
    const editor = await openGenerator(page, 'image');
    const panel = page.getByTestId('image-generator-panel');
    await panel.locator('input[type=file]').setInputFiles(fixtureImage);
    await editor.fill('@图1');
    const thumbnail = editor.locator('[data-prompt-mention-token="@图1"] img');
    const before = await thumbnail.getAttribute('src');
    await panel.getByTitle('资源库').click();
    await panel.getByRole('button', { name: /^历史/ }).click();
    await panel.getByRole('button', { name: '回填' }).click();
    await page.waitForTimeout(100);
    const after = await thumbnail.getAttribute('src');
    assert.ok(before && after && before !== after);
  }],
  ['video prompt survives immediate close', async (page) => {
    const editor = await openGenerator(page, 'video');
    const nodeId = await page.locator('[data-element-id]').last().getAttribute('data-element-id');
    assert.ok(nodeId);
    await editor.fill('快速保存的视频描述');
    await page.mouse.click(14, 100);
    await editor.waitFor({ state: 'hidden' });
    await page.locator(`[data-element-id="${nodeId}"]`).click();
    const reopened = page.getByRole('textbox', { name: '描述你想要生成的视频' });
    await reopened.waitFor({ state: 'visible' });
    assert.equal(await readPrompt(reopened), '快速保存的视频描述');
  }],
  ['video mention popup keyboard', async (page) => {
    const editor = await openGenerator(page, 'video');
    await editor.fill('@不存在');
    await editor.press('End');
    assert.equal(await page.getByText(/可引用的参考(?:图|素材)/).count(), 1);
    await editor.press('Escape');
    await page.waitForTimeout(80);
    assert.equal(await page.getByText(/可引用的参考(?:图|素材)/).count(), 0);
    await editor.press('Enter');
    assert.equal(await readPrompt(editor), '@不存在\n');
  }],
];

let failed = 0;
try {
  for (const [name, run] of checks) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, permissions: ['clipboard-read', 'clipboard-write'] });
    try {
      await run(await context.newPage());
      console.log(`PASS ${name}`);
    } catch (error) {
      failed += 1;
      console.error(`FAIL ${name}: ${error.message}`);
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
}
if (failed) process.exitCode = 1;
