import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LocalImageScheduler } from './scheduler.mjs';

async function until(predicate) {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (predicate()) return;
    await new Promise((done) => setTimeout(done, 5));
  }
  throw new Error('scheduler did not reach the expected state');
}

test('serializes jobs and keeps only one model process resident', async () => {
  const events = [];
  let releaseFirst;
  const firstDone = new Promise((resolve) => { releaseFirst = resolve; });
  let simultaneous = 0;
  let peakSimultaneous = 0;
  const adapter = {
    async start({ model }) {
      events.push(`start:${model}`);
      return { model, alive: true };
    },
    isAlive(handle) { return handle.alive; },
    async stop(handle) {
      events.push(`stop:${handle.model}`);
      handle.alive = false;
    },
    async generate(handle, request) {
      simultaneous++;
      peakSimultaneous = Math.max(peakSimultaneous, simultaneous);
      events.push(`generate:${handle.model}:${request.prompt}`);
      if (request.prompt === 'first') await firstDone;
      simultaneous--;
      return 'data:image/png;base64,iVBORw0KGgo';
    },
  };
  const scheduler = new LocalImageScheduler({
    adapters: { fake: adapter },
    runtimeConfigs: { a: { adapter: 'fake' }, b: { adapter: 'fake' } },
    nativePort: 10000,
    root: '.',
  });
  const first = scheduler.enqueue({ model: 'a', prompt: 'first' });
  const second = scheduler.enqueue({ model: 'a', prompt: 'second' });
  const third = scheduler.enqueue({ model: 'b', prompt: 'third' });
  await until(() => events.includes('generate:a:first'));
  assert.equal(scheduler.state().queued, 2);
  assert.equal(scheduler.get(second.id).status, 'queued');
  releaseFirst();
  await until(() => scheduler.get(third.id).status === 'completed');
  assert.equal(peakSimultaneous, 1);
  assert.deepEqual(events, [
    'start:a', 'generate:a:first', 'generate:a:second',
    'stop:a', 'start:b', 'generate:b:third',
  ]);
  assert.equal(scheduler.state().activeModel, 'b');
  assert.equal(scheduler.get(first.id).request, undefined);
  assert.match(scheduler.get(third.id).imageData, /^data:image\/png/);
  await scheduler.shutdown();
  assert.equal(scheduler.state().activeModel, null);
});

test('stops a model that is still starting during shutdown', async () => {
  let finishStartup;
  const events = [];
  const adapter = {
    start: () => new Promise(resolve => { finishStartup = resolve; }),
    stop: async () => { events.push('stop'); },
    generate: async () => { events.push('generate'); },
  };
  const scheduler = new LocalImageScheduler({ adapters: { fake: adapter }, runtimeConfigs: { a: { adapter: 'fake' } } });
  const active = scheduler.enqueue({ model: 'a' });
  const queued = scheduler.enqueue({ model: 'a' });
  const stopped = scheduler.shutdown();
  finishStartup({});
  await stopped;
  assert.deepEqual(events, ['stop']);
  assert.equal(scheduler.get(active.id).status, 'failed');
  assert.equal(scheduler.get(queued.id).status, 'failed');
  assert.equal(scheduler.state().activeModel, null);
});

test('fails a missing model configuration and continues the queue', async () => {
  const scheduler = new LocalImageScheduler({
    adapters: { fake: {
      async start() { return { alive: true }; },
      isAlive(handle) { return handle.alive; },
      async stop(handle) { handle.alive = false; },
      async generate() { return 'data:image/png;base64,iVBORw0KGgo'; },
    } },
    runtimeConfigs: { available: { adapter: 'fake' } },
    nativePort: 10000,
    root: '.',
  });
  const missing = scheduler.enqueue({ model: 'missing', prompt: 'one' });
  const available = scheduler.enqueue({ model: 'available', prompt: 'two' });
  await until(() => scheduler.get(available.id).status === 'completed');
  assert.equal(scheduler.get(missing.id).status, 'failed');
  assert.match(scheduler.get(missing.id).error, /未配置/);
  await scheduler.shutdown();
});
