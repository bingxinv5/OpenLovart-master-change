param(
    [ValidateRange(1024, 65535)] [int]$Port = 18234,
    [ValidateRange(1024, 65535)] [int]$NativePort = 18235
)

$ErrorActionPreference = 'Stop'
if ($Port -eq $NativePort) { throw 'Service and native ports must differ.' }
$env:LOCAL_IMAGE_PORT = [string]$Port
$env:LOCAL_IMAGE_NATIVE_PORT = [string]$NativePort
$server = Join-Path $PSScriptRoot 'server.mjs'
Write-Host "Local image service: http://127.0.0.1:$Port"
Write-Host "Native model port: $NativePort"
& node $server
exit $LASTEXITCODE
