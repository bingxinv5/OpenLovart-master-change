# Qwen-Image-2.1 Q4 local evaluation

This directory runs an independent `stable-diffusion.cpp` image service on the local Windows machine. It does not require ComfyUI. The service binds to `127.0.0.1:18234` by default because port 1234 is reserved on this machine.

The direct launcher and probe here remain available for isolated Qwen evaluation. For the canvas, use the generic [local image service](../local-image-service/README.md). It owns port `18234` and starts the native Qwen engine on `18235`, so stop this direct launcher before starting it. The canvas defaults to one 512 × 512 image and offers 1K or 2K as optional sizes. The generic service profile loads vision weights for reference-image editing. The 2K text-to-image measurement below used the native engine without vision weights.

For local canvas development, run `npm run dev -- --webpack` in another terminal, then select **本机生图模型** under **设置中心 → AI 生图模型 API**. The browser generator creates one image per request. Earlier Qwen-only integration verified that a 512 × 512 canvas image appeared and persisted after reopening the project. Its warm standalone request took 16.5 seconds. These are baseline measurements from the previous direct bridge; see the generic service README for the current route and scheduling behavior.

## Runtime and weights

The evaluation uses `stable-diffusion.cpp` release `master-920-2f88688` (2026-09-25). For this NVIDIA machine, extract both `sd-master-2f88688-bin-win-cuda12-x64.zip` and `cudart-sd-bin-win-cu12-x64.zip` into `.runtime/qwen21-eval/runtime-cuda/`. The Vulkan fallback goes in `.runtime/qwen21-eval/runtime-vulkan/`. The launcher enables CPU weight offload and reserves 1 GiB of currently free VRAM (`--max-vram -1`).

| Component | Path under `.runtime/qwen21-eval/models/` | SHA-256 |
| --- | --- | --- |
| Qwen-Image-2.1 Q4_K diffusion | `diffusion/qwen_image_2.1-Q4_K.gguf` | `29f9c83c249ff0292fb2943fceddfa2319b446601866c82a4f8be062abea72c2` |
| Qwen3-VL-8B Q4_K_M encoder | `text_encoder/Qwen3VL-8B-Instruct-Q4_K_M.gguf` | `67d1659bfe71b89d50b45a4ad1a9e5b997e5bb16ce5da66a6a6167abd569e9e2` |
| Qwen3-VL-8B F16 vision projection (editing) | `text_encoder/mmproj-Qwen3VL-8B-Instruct-F16.gguf` | `ca524100ebf825c9a870db1c580d03879e0da0ab2541697e2458e64891cf9d38` |
| Qwen-Image-2.1 VAE | `vae/qwen_image_2.1_vae_bf16.safetensors` | `bb21f7473051e1ac368515dd3f2e15cd44d7a11748ee8823e1ddca3e4876b7c9` |

Sources: [runtime release](https://github.com/leejet/stable-diffusion.cpp/releases/tag/master-920-2f88688), [diffusion GGUF](https://huggingface.co/leejet/Qwen-Image-2.1-GGUF), [text encoder GGUF](https://huggingface.co/Qwen/Qwen3-VL-8B-Instruct-GGUF), [VAE](https://huggingface.co/Comfy-Org/Qwen-Image-2.1). Model files and generated images stay in the ignored `.runtime/` directory.

To fetch the three weights with the Hugging Face CLI in a dedicated environment:

```powershell
py -3.13 -m venv .runtime\qwen21-eval\venv
& .runtime\qwen21-eval\venv\Scripts\python.exe -m pip install 'huggingface_hub[hf_xet]'
& .runtime\qwen21-eval\venv\Scripts\hf.exe download leejet/Qwen-Image-2.1-GGUF qwen_image_2.1-Q4_K.gguf --local-dir .runtime\qwen21-eval\models\diffusion
& .runtime\qwen21-eval\venv\Scripts\hf.exe download Qwen/Qwen3-VL-8B-Instruct-GGUF Qwen3VL-8B-Instruct-Q4_K_M.gguf --local-dir .runtime\qwen21-eval\models\text_encoder
& .runtime\qwen21-eval\venv\Scripts\hf.exe download Qwen/Qwen3-VL-8B-Instruct-GGUF mmproj-Qwen3VL-8B-Instruct-F16.gguf --local-dir .runtime\qwen21-eval\models\text_encoder
& .runtime\qwen21-eval\venv\Scripts\hf.exe download Comfy-Org/Qwen-Image-2.1 vae/qwen_image_2.1_vae_bf16.safetensors --local-dir .runtime\qwen21-eval\models
```

Verify each downloaded file against the SHA-256 table before running it.

If a normal Hugging Face download stalls, the bundled range downloader supports resume and verifies the final SHA-256:

```powershell
node .\qwen-image-service\download-range.mjs diffusion
node .\qwen-image-service\download-range.mjs text
node .\qwen-image-service\download-range.mjs vision
node .\qwen-image-service\download-range.mjs vae
```

It also accepts `cuda` and `cudart` for the two release archives. The downloader writes a final file only after its SHA-256 matches.

## Run

In one PowerShell terminal:

```powershell
.\qwen-image-service\start.ps1 -Backend cuda
```

In a second terminal:

```powershell
.\qwen-image-service\probe.ps1 -Width 512 -Height 512 -Steps 20 -CfgScale 6
```

For a direct 2K text-to-image test, restart without `-EnableVision` and use:

```powershell
.\qwen-image-service\probe.ps1 -Width 2048 -Height 2048 -Steps 20 -CfgScale 6 -TimeoutSeconds 3600
```

The probe submits one asynchronous job to `POST /sdcpp/v1/img_gen`, polls `GET /sdcpp/v1/jobs/{id}`, validates its PNG, and records elapsed time, GPU memory and process memory. GPU memory includes other desktop apps; the JSON records the baseline and the sampled peak separately. It writes the PNG and JSON report under `.runtime/qwen21-eval/output/`. Stop the server with Ctrl+C in its terminal.

For image editing, start the service with vision weights and pass a reference image to the same probe:

```powershell
.\qwen-image-service\start.ps1 -Backend cuda -EnableVision
.\qwen-image-service\probe.ps1 -ReferenceImage .runtime\qwen21-eval\output\qwen21-q4-512x512-s20-cfg6-seed42.png -Prompt "Change the fox's red fur to snowy white. Keep the same fox pose, pine tree, dusk sky, composition, and cinematic illustration style." -Seed 43
```

The edit sends `ref_images` to the native asynchronous API. The service must be restarted with `-EnableVision` before an edit request. For memory-constrained runs, the launcher also accepts `-VramReserveGiB 2` and `-StreamLayers`.

The [Qwen Research License](https://github.com/QwenLM/Qwen-Image-2.1/blob/main/LICENSE) allows noncommercial research and evaluation; commercial production use requires a separate license.

## 2026-09-27 machine result

On this RTX 3080 (12,288 MiB VRAM), the CUDA service successfully generated one 512 × 512 PNG with 20 Euler steps, CFG 6 and seed 42. The HTTP job took **18.8 s**; `stable-diffusion.cpp` logged **18.44 s** inside `generate_image`. With GPU memory sampled every second, total memory use was **4,804 MiB** before job submission and **9,598 MiB** at the sampled peak, leaving **2,690 MiB** at that peak. The server process peaked at **9,477 MiB** working set. Other desktop apps were active, so these GPU numbers are whole-device values. After stopping the test service, whole-device GPU use returned to **3,552 MiB**, close to the **3,556 MiB** preflight reading. The image and machine-readable measurements are in `.runtime/qwen21-eval/output/`.

The canvas now uses the independent generic local service and its single-job queue. Commercial use also requires the separate Qwen license linked above.

The 512 × 512 edit completed in **22.9 s** (20 Euler steps, CFG 6, seed 43). The red fox became white while its pose and the pine-tree scene remained recognizable. Whole-device GPU use was **3,758 MiB** before submission and **10,324 MiB** at the sampled peak. The saved edited PNG and JSON report use the `qwen21-q4-edit-512x512-s20-cfg6-seed43` stem.

The direct 2048 × 2048 text-to-image job also completed, with 20 Euler steps, CFG 6 and seed 42. The HTTP job took **556.5 s** (9 min 16.5 s); `stable-diffusion.cpp` logged **554.70 s** in `generate_image`, including **53.88 s** of tiled VAE decoding. Whole-device GPU use was **3,763 MiB** before submission and **11,549 MiB** at the 1-second sampled peak. Only about 0.5–0.6 GiB of free VRAM was observed during sampling. The process peaked at **9,636 MiB** working set. The PNG is a valid 2048 × 2048 illustration of a fox under a pine tree; visually, it is quite dark. The saved PNG and JSON report use the `qwen21-q4-text2img-2048x2048-s20-cfg6-seed42` stem.

This establishes single-job technical feasibility at 2K on the 12 GiB card, but its roughly nine-minute latency and narrow VRAM margin make it a background queue candidate rather than an interactive preview. Concurrent jobs, other 2K aspect ratios, repeated-run stability, and commercial production remain unverified.
