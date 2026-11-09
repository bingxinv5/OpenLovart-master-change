import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createMagicApiLocalImageJob, getMagicApiLocalImageJob } from './magicapi-image-jobs';

let directory: string;
function clearProcessJobs() {
    const globals = globalThis as unknown as Record<symbol, Map<string, unknown>>;
    globals[Symbol.for('openlovart.magicapi.image.jobs')]?.clear();
}

describe('durable GeekNow jobs', () => {
    beforeEach(async () => {
        directory = await fs.mkdtemp(path.join(os.tmpdir(), 'openlovart-geeknow-jobs-'));
        vi.stubEnv('MAGICAPI_IMAGE_JOBS_DIR', directory);
        clearProcessJobs();
    });
    afterEach(async () => {
        clearProcessJobs();
        vi.unstubAllEnvs();
        await fs.rm(directory, { recursive: true, force: true });
    });

    it('restores a completed result after the in-memory task registry is lost', async () => {
        const submit = vi.fn(async () => ({ data: { data: [{ url: 'https://example.com/original.png' }] } }));
        const taskId = await createMagicApiLocalImageJob(submit);
        await vi.waitFor(async () => expect((await getMagicApiLocalImageJob(taskId))?.status).toBe('completed'));
        clearProcessJobs();
        expect(await getMagicApiLocalImageJob(taskId)).toMatchObject({ status: 'completed', data: { data: [{ url: 'https://example.com/original.png' }] } });
        expect(submit).toHaveBeenCalledTimes(1);
    });

    it('reports an interrupted synchronous submission as unknown without submitting it again', async () => {
        const submit = vi.fn(() => new Promise<never>(() => {}));
        const taskId = await createMagicApiLocalImageJob(submit);
        clearProcessJobs();
        expect(await getMagicApiLocalImageJob(taskId)).toMatchObject({ status: 'failed', error: expect.stringContaining('停止自动重新提交') });
        expect(submit).toHaveBeenCalledTimes(1);
        expect(await getMagicApiLocalImageJob('magicapi-local:../../outside')).toBeNull();
    });
});
