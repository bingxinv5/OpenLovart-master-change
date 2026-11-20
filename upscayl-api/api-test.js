// Run against a local Upscayl instance with its native binary and models installed.
const assert = require('node:assert/strict');
const baseUrl = (process.env.UPSCAYL_API_BASE_URL || 'http://127.0.0.1:3001').replace(/\/+$/, '');
const minimalPngBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==';

async function requestJson(endpoint, init) {
  const response = await fetch(baseUrl + endpoint, init);
  const data = await response.json();
  assert.ok(response.ok, data.error || `HTTP ${response.status}`);
  return data;
}

async function testApi() {
  assert.equal((await requestJson('/api/health')).status, 'ok');
  const models = await requestJson('/api/models');
  assert.ok(models.data.some(model => model.id === 'upscayl-lite-4x'));
  const result = await requestJson('/api/upscale/base64', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ image: minimalPngBase64, model: 'upscayl-lite-4x', scale: 4, format: 'png' }),
  });
  assert.equal(result.status, 'success');
  assert.ok(result.data.image.startsWith('data:image/png;base64,'));
  const image = Buffer.from(result.data.image.split(',')[1], 'base64');
  assert.equal(image.length, result.data.size);
  assert.equal(image.readUInt32BE(16), 4);
  assert.equal(image.readUInt32BE(20), 4);
  console.log('Passed health, model listing and native 4x PNG upscale.');
}

testApi().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
