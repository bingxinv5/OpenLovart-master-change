# Local image inference service

The canvas uses one local image provider backed by this independent Node service. It does not require ComfyUI. The provider's persisted ID is `qwen-local` for compatibility with existing workbench settings, but its visible name is **本机生图模型** and its model list comes from the registry.

## Run on this machine

The Qwen-Image-2.1 Q4 weights and CUDA `sd-server.exe` live under the ignored `.runtime/qwen21-eval/` directory. Stop the earlier direct `qwen-image-service/start.ps1` process if it is using port `18234`, then start the managed service:

```powershell
.\local-image-service\start.ps1
```

Set `LOCAL_IMAGE_SERVICE_URL=http://127.0.0.1:18234` in the Next.js server environment and start or restart OpenLovart. The older `QWEN_IMAGE_SERVICE_URL` variable remains accepted for existing installations. Only a loopback HTTP URL is allowed; the browser's API settings cannot redirect requests to another endpoint. No API key is needed. The service binds to `127.0.0.1:18234`, while the active model's native engine binds to `127.0.0.1:18235`. Override these ports with `start.ps1 -Port <port> -NativePort <port>` if needed.

The service starts the model on its first job, keeps that process loaded for subsequent jobs, and runs **one job at a time**. When the next queued job targets a different model, it stops the previous engine before loading the new one. Up to eight jobs may wait. Completed jobs remain queryable for one hour; restarting the service loses its in-memory queue and results. The canvas allows up to four hours of polling so a queued 2K job can finish behind other work. This is a single-machine scheduler, not a distributed worker system.

The Qwen profile includes the vision projection for reference-image editing, CPU offload, tiled VAE and a 1 GiB free-VRAM reserve. A vision-enabled 2K job has **not** been validated on this 12 GiB GPU; earlier 2K text-to-image testing used the native engine without vision and took roughly 9 minutes. Use 512 for interactive work. Native engine logs are written to `.runtime/local-image-native.log`.

## Register another model

1. Add its public ID, label, supported size tiers, aspect ratios, alignment, maximum reference-image count and adapter name to [`src/lib/local-image-models.json`](../src/lib/local-image-models.json). Use a ratio already supported by the canvas controls. The local service currently produces one image per job. Rebuild OpenLovart to display the new model in the canvas.
2. Add the matching ID and local engine/weight configuration to [`models.runtime.json`](./models.runtime.json). Runtime paths may be relative to the repository root or absolute.
3. If the new model runs on `stable-diffusion.cpp` with the same request format, use the `sd-cpp` adapter. For another inference engine, implement `start`, `isAlive`, `generate` and `stop` in `adapters/`, then register it in [`server.mjs`](./server.mjs). `generate` returns a PNG data URL. Keep its process bound to loopback.
4. Test text-to-image and, when advertised, reference-image editing at a small size. Measure memory and time on this GPU before enabling larger tiers.

The canvas and API routes read model capabilities from the public registry. Engine-specific payloads and process commands stay behind the service adapter. A newly registered model does not require a new canvas provider or a new generate/status route.

## Local API

- `GET /v1/health`: active model, active job and queue length.
- `GET /v1/models`: public model capabilities.
- `POST /v1/jobs`: `{ "model": "qwen-image-2.1-q4", "prompt": "...", "imageSize": "512", "aspectRatio": "1:1", "referenceImages": [] }` returns a queued job ID.
- `GET /v1/jobs/{id}`: queued, generating, completed or failed; completed jobs include `imageData`.

The service validates model IDs and capabilities itself. The app also validates them before forwarding a request. The native engine port is an internal implementation detail and should not be used by the canvas.
