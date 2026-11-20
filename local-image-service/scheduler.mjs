import { randomUUID } from 'node:crypto';

const RETENTION_MS = 60 * 60 * 1000;

export class LocalImageScheduler {
  constructor({ adapters, runtimeConfigs, nativePort, root, maxQueued = 8 }) {
    this.adapters = adapters;
    this.runtimeConfigs = runtimeConfigs;
    this.nativePort = nativePort;
    this.root = root;
    this.maxQueued = maxQueued;
    this.jobs = new Map();
    this.queue = [];
    this.runtime = null;
    this.pendingRuntime = null;
    this.activeJob = null;
    this.running = false;
    this.stopping = false;
  }

  enqueue(request) {
    if (this.stopping) throw Object.assign(new Error('本机服务正在关闭'), { status: 503 });
    if (this.queue.length >= this.maxQueued) throw Object.assign(new Error('本机任务队列已满'), { status: 429 });
    const job = {
      id: `job_${randomUUID().replaceAll('-', '')}`,
      model: request.model,
      status: 'queued',
      progress: 1,
      createdAt: Date.now(),
      request,
    };
    this.jobs.set(job.id, job);
    this.queue.push(job);
    void this.pump();
    return job;
  }

  get(id) {
    const job = this.jobs.get(id);
    if (!job) return null;
    const publicJob = { ...job };
    delete publicJob.request;
    return publicJob;
  }

  state() {
    return {
      activeModel: this.runtime?.model ?? null,
      activeJob: this.activeJob?.id ?? null,
      queued: this.queue.length,
    };
  }

  async ensureRuntime(model) {
    if (this.runtime?.model === model && this.runtime.adapter.isAlive(this.runtime.handle)) return this.runtime;
    if (this.runtime) {
      await this.runtime.adapter.stop(this.runtime.handle);
      this.runtime = null;
    }
    if (this.stopping) throw new Error('本机服务已关闭');
    const config = this.runtimeConfigs[model];
    if (!config) throw new Error(`本机模型 ${model} 未配置启动参数`);
    const adapter = this.adapters[config.adapter];
    if (!adapter) throw new Error(`未知本机适配器 ${config.adapter}`);
    const handle = await adapter.start({ config, model, port: this.nativePort, root: this.root });
    this.runtime = { model, adapter, handle };
    return this.runtime;
  }

  async pump() {
    if (this.running) return;
    this.running = true;
    try {
      while (!this.stopping && this.queue.length > 0) {
        const job = this.queue.shift();
        this.activeJob = job;
        job.status = 'generating';
        job.progress = 2;
        try {
          this.pendingRuntime = this.ensureRuntime(job.model);
          const runtime = await this.pendingRuntime;
          this.pendingRuntime = null;
          if (this.stopping) throw new Error('本机服务已关闭');
          const imageData = await runtime.adapter.generate(runtime.handle, job.request, (progress) => {
            job.progress = Math.max(2, Math.min(99, Number(progress) || 2));
          });
          if (this.stopping) throw new Error('本机服务已关闭');
          job.imageData = imageData;
          job.status = 'completed';
          job.progress = 100;
        } catch (error) {
          job.status = 'failed';
          job.error = error instanceof Error ? error.message : '本机生图失败';
        } finally {
          this.pendingRuntime = null;
          delete job.request;
          job.finishedAt = Date.now();
          this.activeJob = null;
          this.prune();
        }
      }
    } finally {
      this.running = false;
    }
  }

  prune() {
    const cutoff = Date.now() - RETENTION_MS;
    for (const [id, job] of this.jobs) {
      if (job.finishedAt && job.finishedAt < cutoff) this.jobs.delete(id);
    }
  }

  async shutdown() {
    this.stopping = true;
    for (const job of this.queue) {
      job.status = 'failed';
      job.error = '本机服务已关闭';
      delete job.request;
      job.finishedAt = Date.now();
    }
    this.queue = [];
    // Startup may already have spawned a native process whose handle is still
    // awaiting its health check. Wait for ownership before stopping it.
    await this.pendingRuntime?.catch(() => {});
    if (this.runtime) {
      await this.runtime.adapter.stop(this.runtime.handle);
      this.runtime = null;
    }
  }
}
