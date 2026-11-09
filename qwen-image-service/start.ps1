param(
    [ValidateRange(1024, 65535)]
    [int]$Port = 18234,
    [ValidateSet('vulkan', 'cuda')]
    [string]$Backend = 'vulkan',
    [switch]$EnableVision,
    [ValidateRange(1, 8)]
    [int]$VramReserveGiB = 1,
    [switch]$StreamLayers
)

$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$evalRoot = Join-Path $projectRoot '.runtime\qwen21-eval'
$runtimeRoot = Join-Path $evalRoot "runtime-$Backend"
$server = Get-ChildItem -LiteralPath $runtimeRoot -Filter 'sd-server.exe' -Recurse -File -ErrorAction SilentlyContinue |
    Select-Object -First 1 -ExpandProperty FullName

$diffusion = Join-Path $evalRoot 'models\diffusion\qwen_image_2.1-Q4_K.gguf'
$textEncoder = Join-Path $evalRoot 'models\text_encoder\Qwen3VL-8B-Instruct-Q4_K_M.gguf'
$vision = Join-Path $evalRoot 'models\text_encoder\mmproj-Qwen3VL-8B-Instruct-F16.gguf'
$vae = Join-Path $evalRoot 'models\vae\qwen_image_2.1_vae_bf16.safetensors'

foreach ($item in @(
    @{ Name = 'sd-server.exe'; Path = $server },
    @{ Name = 'diffusion GGUF'; Path = $diffusion },
    @{ Name = 'Qwen3-VL GGUF'; Path = $textEncoder },
    @{ Name = 'Qwen Image 2.1 VAE'; Path = $vae }
)) {
    if (-not $item.Path -or -not (Test-Path -LiteralPath $item.Path -PathType Leaf)) {
        throw "Missing $($item.Name): $($item.Path)"
    }
}
if ($EnableVision -and -not (Test-Path -LiteralPath $vision -PathType Leaf)) {
    throw "Missing Qwen3-VL vision projection: $vision"
}

$device = if ($Backend -eq 'vulkan') { 'Vulkan0' } else { 'CUDA0' }
$serverArgs = @(
    '--diffusion-model', $diffusion,
    '--llm', $textEncoder,
    '--vae', $vae,
    '--backend', $device,
    '--max-vram', "-$VramReserveGiB",
    '--offload-to-cpu',
    '--fa',
    '--vae-tiling',
    '--cfg-scale', '6.0',
    '--sampling-method', 'euler',
    '--listen-ip', '127.0.0.1',
    '--listen-port', "$Port",
    '--log-level', 'info'
)
if ($EnableVision) { $serverArgs += @('--llm_vision', $vision) }
if ($StreamLayers) { $serverArgs += '--stream-layers' }

Write-Host "Starting Qwen-Image-2.1 Q4 service at http://127.0.0.1:$Port"
Write-Host "Backend: $Backend"
Write-Host "Vision: $EnableVision"
Write-Host "VRAM reserve: $VramReserveGiB GiB; stream layers: $StreamLayers"
& $server @serverArgs
exit $LASTEXITCODE
