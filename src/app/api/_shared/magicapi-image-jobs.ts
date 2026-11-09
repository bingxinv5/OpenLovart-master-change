import { promises as fs } from 'node:fs';
import path from 'node:path';

export const MAGICAPI_IMAGE_TASK_PREFIX = 'magicapi:';
export const MAGICAPI_LOCAL_IMAGE_TASK_PREFIX = 'magicapi-local:';

const LOCAL_JOB_TTL_MS = 2 * 60 * 60 * 1000;
const MAGICAPI_IMAGE_JOBS_GLOBAL_KEY = Symbol.for('openlovart.magicapi.image.jobs');
let lastDiskCleanupAt = 0;

export type MagicApiLocalImageJob =
  | {
      status: 'submitting';
      createdAt: number;
      updatedAt: number;
    }
  | {
      status: 'upstream';
      createdAt: number;
      updatedAt: number;
      upstreamTaskId: string;
    }
  | {
      status: 'completed';
      createdAt: number;
      updatedAt: number;
      data: Record<string, unknown>;
      upstreamTaskId?: string;
    }
  | {
      status: 'failed';
      createdAt: number;
      updatedAt: number;
      error: string;
    };

export type MagicApiImageSubmissionResult = {
  data: Record<string, unknown>;
  upstreamTaskId?: string | null;
};

type MagicApiImageJobsGlobal = typeof globalThis & {
  [MAGICAPI_IMAGE_JOBS_GLOBAL_KEY]?: Map<string, MagicApiLocalImageJob>;
};

function getMagicApiImageJobs(): Map<string, MagicApiLocalImageJob> {
  const target = globalThis as MagicApiImageJobsGlobal;
  if (!target[MAGICAPI_IMAGE_JOBS_GLOBAL_KEY]) {
    target[MAGICAPI_IMAGE_JOBS_GLOBAL_KEY] = new Map<string, MagicApiLocalImageJob>();
  }

  return target[MAGICAPI_IMAGE_JOBS_GLOBAL_KEY];
}

export async function createMagicApiLocalImageJob(
  submit: () => Promise<MagicApiImageSubmissionResult>,
): Promise<string> {
  cleanupMagicApiLocalImageJobs();

  const taskId = createLocalTaskId();
  const now = Date.now();
  const job: MagicApiLocalImageJob = {
    status: 'submitting',
    createdAt: now,
    updatedAt: now,
  };
  await saveMagicApiLocalImageJob(taskId, job);

  void runMagicApiImageSubmission(taskId, submit);

  return taskId;
}

export async function getMagicApiLocalImageJob(taskId: string): Promise<MagicApiLocalImageJob | null> {
  cleanupMagicApiLocalImageJobs();
  const cached = getMagicApiImageJobs().get(taskId);
  if (cached) return cached;
  const filename = jobFilename(taskId);
  if (!filename) return null;
  try {
    const job = JSON.parse(await fs.readFile(/* turbopackIgnore: true */ filename, 'utf8')) as MagicApiLocalImageJob;
    if (!job || typeof job.updatedAt !== 'number' || job.updatedAt < Date.now() - LOCAL_JOB_TTL_MS) return null;
    if (job.status === 'submitting') {
      return { ...job, status: 'failed', error: '服务已重启，上次生成结果尚未确认。请在平台查询已有结果，已停止自动重新提交以避免重复扣费。' };
    }
    if (job.status !== 'completed' && job.status !== 'failed' && job.status !== 'upstream') return null;
    getMagicApiImageJobs().set(taskId, job);
    return job;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') console.warn('[MagicAPI] Failed to restore task:', error);
    return null;
  }
}

function jobDirectory(): string {
  const configuredDirectory = process.env.MAGICAPI_IMAGE_JOBS_DIR;
  // Runtime job records are writable data and must never become standalone build inputs.
  if (configuredDirectory) return path.resolve(/* turbopackIgnore: true */ configuredDirectory);
  return path.join(/* turbopackIgnore: true */ process.cwd(), '.runtime', 'magicapi-image-jobs');
}

function jobFilename(taskId: string): string | null {
  const suffix = taskId.slice(MAGICAPI_LOCAL_IMAGE_TASK_PREFIX.length);
  if (!taskId.startsWith(MAGICAPI_LOCAL_IMAGE_TASK_PREFIX) || !/^[a-zA-Z0-9-]{8,100}$/.test(suffix)) return null;
  return path.join(/* turbopackIgnore: true */ jobDirectory(), `${suffix}.json`);
}

function cleanupExpiredJobFiles() {
  const now = Date.now();
  if (now - lastDiskCleanupAt < 10 * 60 * 1000) return;
  lastDiskCleanupAt = now;
  const directory = jobDirectory();
  void (async () => {
    const entries = await fs.readdir(/* turbopackIgnore: true */ directory, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile() || !/^[a-zA-Z0-9-]{8,100}\.json(?:\.[a-zA-Z0-9-]+\.tmp)?$/.test(entry.name)) continue;
      const filename = path.join(/* turbopackIgnore: true */ directory, entry.name);
      try {
        const stat = await fs.stat(/* turbopackIgnore: true */ filename);
        if (stat.mtimeMs < now - LOCAL_JOB_TTL_MS) await fs.unlink(/* turbopackIgnore: true */ filename);
      } catch { /* Another worker may have already removed an expired record. */ }
    }
  })().catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') console.warn('[MagicAPI] Failed to clean up expired task records:', error);
  });
}

export async function saveMagicApiLocalImageJob(taskId: string, job: MagicApiLocalImageJob): Promise<void> {
  const filename = jobFilename(taskId);
  if (!filename) throw new Error('无效的 GeekNow 本地任务号');
  await fs.mkdir(/* turbopackIgnore: true */ path.dirname(filename), { recursive: true });
  const temporary = `${filename}.${crypto.randomUUID()}.tmp`;
  try {
    await fs.writeFile(/* turbopackIgnore: true */ temporary, JSON.stringify(job), 'utf8');
    await fs.rename(/* turbopackIgnore: true */ temporary, filename);
  } finally {
    await fs.unlink(/* turbopackIgnore: true */ temporary).catch(() => undefined);
  }
  getMagicApiImageJobs().set(taskId, job);
}

export function isMagicApiLocalImageTaskId(taskId: string): boolean {
  return taskId.startsWith(MAGICAPI_LOCAL_IMAGE_TASK_PREFIX);
}

export function isMagicApiPlatformImageTaskId(taskId: string): boolean {
  return taskId.startsWith(MAGICAPI_IMAGE_TASK_PREFIX)
    || /^image-[a-z0-9]+$/i.test(taskId)
    || /^gemini-img-[a-z0-9]+$/i.test(taskId);
}

export function stripMagicApiImageTaskPrefix(taskId: string): string {
  return taskId.startsWith(MAGICAPI_IMAGE_TASK_PREFIX)
    ? taskId.slice(MAGICAPI_IMAGE_TASK_PREFIX.length)
    : taskId;
}

function createLocalTaskId(): string {
  const suffix = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return `${MAGICAPI_LOCAL_IMAGE_TASK_PREFIX}${suffix}`;
}

async function runMagicApiImageSubmission(
  taskId: string,
  submit: () => Promise<MagicApiImageSubmissionResult>,
) {
  try {
    const result = await submit();
    const jobs = getMagicApiImageJobs();
    const current = jobs.get(taskId);
    const now = Date.now();
    if (!current) {
      return;
    }

    const upstreamTaskId = typeof result.upstreamTaskId === 'string' && result.upstreamTaskId.trim()
      ? stripMagicApiImageTaskPrefix(result.upstreamTaskId.trim())
      : null;

    if (upstreamTaskId) {
      await saveMagicApiLocalImageJob(taskId, {
        status: 'upstream',
        createdAt: current.createdAt,
        updatedAt: now,
        upstreamTaskId,
      });
      return;
    }

    const completed: MagicApiLocalImageJob = {
      status: 'completed',
      createdAt: current.createdAt,
      updatedAt: now,
      data: result.data,
    };
    try {
      await saveMagicApiLocalImageJob(taskId, completed);
    } catch (writeError) {
      // A completed paid request must remain downloadable even if its durable write fails.
      jobs.set(taskId, completed);
      console.error('[MagicAPI] Result is available in memory but could not be persisted:', writeError);
    }
  } catch (error: unknown) {
    const jobs = getMagicApiImageJobs();
    const current = jobs.get(taskId);
    if (!current) {
      return;
    }

    const failed: MagicApiLocalImageJob = {
      status: 'failed',
      createdAt: current.createdAt,
      updatedAt: Date.now(),
      error: error instanceof Error ? error.message : String(error),
    };
    jobs.set(taskId, failed);
    await saveMagicApiLocalImageJob(taskId, failed).catch((writeError) => console.error('[MagicAPI] Cannot persist task failure:', writeError));
  }
}

function cleanupMagicApiLocalImageJobs() {
  cleanupExpiredJobFiles();
  const jobs = getMagicApiImageJobs();
  const cutoff = Date.now() - LOCAL_JOB_TTL_MS;
  for (const [taskId, job] of jobs) {
    if (job.updatedAt < cutoff) {
      jobs.delete(taskId);
    }
  }
}
