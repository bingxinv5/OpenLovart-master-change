param(
    [string]$BaseUrl = 'http://127.0.0.1:18234',
    [ValidateRange(256, 2048)]
    [int]$Width = 512,
    [ValidateRange(256, 2048)]
    [int]$Height = 512,
    [ValidateRange(1, 100)]
    [int]$Steps = 20,
    [ValidateRange(1, 30)]
    [double]$CfgScale = 6.0,
    [int]$Seed = 42,
    [string]$Prompt = 'A red fox sitting under a pine tree at dusk, cinematic illustration',
    [string]$ReferenceImage,
    [ValidateRange(60, 7200)]
    [int]$TimeoutSeconds = 1800
)

$ErrorActionPreference = 'Stop'
if ($Width % 32 -ne 0 -or $Height % 32 -ne 0) {
    throw 'Width and Height must be divisible by 32.'
}

$projectRoot = Split-Path -Parent $PSScriptRoot
$evalRoot = Join-Path $projectRoot '.runtime\qwen21-eval'
$outputRoot = Join-Path $evalRoot 'output'
New-Item -ItemType Directory -Force -Path $outputRoot | Out-Null
$base = $BaseUrl.TrimEnd('/')

function Get-GpuSample {
    $line = (& nvidia-smi --query-gpu=memory.used,memory.free,utilization.gpu --format=csv,noheader,nounits | Select-Object -First 1)
    if (-not $line) { throw 'nvidia-smi failed.' }
    $values = $line -split '\s*,\s*'
    if ($values.Count -ne 3) { throw "Unexpected nvidia-smi sample: $line" }
    return [pscustomobject]@{
        UsedMiB = [int]$values[0]
        FreeMiB = [int]$values[1]
        UtilizationPercent = [int]$values[2]
    }
}

$request = @{
    prompt = $Prompt
    width = $Width
    height = $Height
    seed = $Seed
    batch_count = 1
    output_format = 'png'
    sample_params = @{
        sample_steps = $Steps
        sample_method = 'euler'
        guidance = @{ txt_cfg = $CfgScale }
    }
}
$referencePath = $null
if ($ReferenceImage) {
    $referencePath = (Resolve-Path -LiteralPath $ReferenceImage -ErrorAction Stop).Path
    $referenceBytes = [System.IO.File]::ReadAllBytes($referencePath)
    $request.ref_images = @([Convert]::ToBase64String($referenceBytes))
}
$body = $request | ConvertTo-Json -Depth 6 -Compress

$baseline = Get-GpuSample
$peakUsedMiB = $baseline.UsedMiB
$peakUtilization = $baseline.UtilizationPercent
$peakWorkingSetMiB = 0
$watch = [System.Diagnostics.Stopwatch]::StartNew()
$submission = Invoke-RestMethod -Uri "$base/sdcpp/v1/img_gen" -Method Post -ContentType 'application/json' -Body $body -TimeoutSec 30
if (-not $submission.id) { throw 'The service did not return a job id.' }
Write-Host "Submitted: $($submission.id) ($Width x $Height, $Steps steps)"

do {
    Start-Sleep -Seconds 1
    $gpu = Get-GpuSample
    $peakUsedMiB = [math]::Max($peakUsedMiB, $gpu.UsedMiB)
    $peakUtilization = [math]::Max($peakUtilization, $gpu.UtilizationPercent)
    $serviceProcess = Get-Process -Name 'sd-server' -ErrorAction SilentlyContinue |
        Where-Object { $_.Path -and $_.Path.StartsWith($evalRoot, [StringComparison]::OrdinalIgnoreCase) } |
        Select-Object -First 1
    if ($serviceProcess) {
        $peakWorkingSetMiB = [math]::Max($peakWorkingSetMiB, [math]::Round($serviceProcess.WorkingSet64 / 1MB, 1))
    }
    $job = Invoke-RestMethod -Uri "$base/sdcpp/v1/jobs/$($submission.id)" -TimeoutSec 20
    if ($watch.Elapsed.TotalSeconds -gt $TimeoutSeconds) {
        throw "Timed out after $TimeoutSeconds seconds; job $($submission.id) is $($job.status)."
    }
} while ($job.status -notin @('completed', 'failed', 'cancelled'))

$watch.Stop()
$mode = if ($referencePath) { 'edit' } else { 'text2img' }
$stem = "qwen21-q4-$mode-$($Width)x$($Height)-s$Steps-cfg$CfgScale-seed$Seed"
$imagePath = Join-Path $outputRoot "$stem.png"
$reportPath = Join-Path $outputRoot "$stem.json"
$report = [ordered]@{
    model = 'Qwen-Image-2.1'
    quantization = 'diffusion Q4_K; Qwen3-VL-8B Q4_K_M; VAE BF16'
    jobId = $submission.id
    status = $job.status
    width = $Width
    height = $Height
    steps = $Steps
    cfgScale = $CfgScale
    sampler = 'euler'
    seed = $Seed
    prompt = $Prompt
    mode = $mode
    referenceImagePath = $referencePath
    referenceImageSha256 = if ($referencePath) { (Get-FileHash -LiteralPath $referencePath -Algorithm SHA256).Hash.ToLowerInvariant() } else { $null }
    wallSeconds = [math]::Round($watch.Elapsed.TotalSeconds, 1)
    gpuSampleIntervalSeconds = 1
    gpuBaselineUsedMiB = $baseline.UsedMiB
    gpuPeakUsedMiB = $peakUsedMiB
    gpuPeakIncreaseMiB = $peakUsedMiB - $baseline.UsedMiB
    gpuPeakUtilizationPercent = $peakUtilization
    processPeakWorkingSetMiB = $peakWorkingSetMiB
}
if ($job.status -ne 'completed') {
    $report.error = $job.error
    $report | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $reportPath -Encoding UTF8
    throw "Job $($submission.id) ended as $($job.status): $($job.error | ConvertTo-Json -Compress)"
}

$images = @($job.result.images)
if ($images.Count -ne 1 -or -not $images[0].b64_json) {
    throw "Expected one PNG, got $($images.Count) image(s)."
}
$bytes = [Convert]::FromBase64String($images[0].b64_json)
$pngHeader = [byte[]](137, 80, 78, 71, 13, 10, 26, 10)
if ($bytes.Length -lt 24 -or -not [System.Linq.Enumerable]::SequenceEqual([byte[]]$bytes[0..7], $pngHeader)) {
    throw 'The result is not a PNG file.'
}
$actualWidth = [System.Net.IPAddress]::NetworkToHostOrder([BitConverter]::ToInt32($bytes, 16))
$actualHeight = [System.Net.IPAddress]::NetworkToHostOrder([BitConverter]::ToInt32($bytes, 20))
if ($actualWidth -ne $Width -or $actualHeight -ne $Height) {
    throw "Unexpected PNG dimensions: $actualWidth x $actualHeight."
}

[System.IO.File]::WriteAllBytes($imagePath, $bytes)
$report.pngBytes = $bytes.Length
$report.pngSha256 = (Get-FileHash -LiteralPath $imagePath -Algorithm SHA256).Hash.ToLowerInvariant()
$report.imagePath = $imagePath
$report | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $reportPath -Encoding UTF8
$report | ConvertTo-Json -Depth 5
