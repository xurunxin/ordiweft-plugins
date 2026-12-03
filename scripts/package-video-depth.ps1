param(
    [Parameter(Mandatory)][string]$OutDir,
    [ValidateSet('linux','windows')][string]$TargetOS = 'linux',
    [string]$Models = 'small,base,large,da2-small,da2-base,da2-large',
    [string]$WorkerHost = '127.0.0.1',
    [ValidateRange(1,65535)][int]$Port = 28743
)

$ErrorActionPreference = 'Stop'
$out = [IO.Path]::GetFullPath($OutDir)
if (Test-Path -LiteralPath $out) { throw 'Output directory already exists' }
$root = Split-Path -Parent $PSScriptRoot
$source = Join-Path $root 'examples/plugin-video-depth'
$originalOS,$originalArch,$originalCGO = $env:GOOS,$env:GOARCH,$env:CGO_ENABLED
Push-Location -LiteralPath $source
try {
    $env:GOOS = $null
    $env:GOARCH = $null
    $manifest = go run . -models $Models -worker-host $WorkerHost -port $Port manifest
    if ($LASTEXITCODE -ne 0) { throw 'Could not create plugin manifest' }
    $manifest = $manifest | ConvertFrom-Json -AsHashtable

    $pluginDir = Join-Path $out 'video-depth'
    $workerDir = Join-Path $out 'gpu-worker'
    New-Item -ItemType Directory -Path $pluginDir,$workerDir | Out-Null
    $provider = if ($TargetOS -eq 'windows') { 'provider.exe' } else { 'provider' }
    $binary = Join-Path $pluginDir $provider
    $env:GOOS = $TargetOS
    $env:GOARCH = 'amd64'
    $env:CGO_ENABLED = '0'
    go build -trimpath -o $binary .
    if ($LASTEXITCODE -ne 0) { throw 'Plugin build failed' }

    [ordered]@{
        manifest = $manifest
        command = @($provider,'-worker-host',$WorkerHost,'-port',[string]$Port,'-models',$Models)
        sha256 = (Get-FileHash -LiteralPath $binary).Hash.ToLowerInvariant()
    } | ConvertTo-Json -Depth 32 | Set-Content -LiteralPath (Join-Path $pluginDir 'plugin.json') -Encoding utf8NoBOM

    foreach ($file in 'worker.py','models.json','resolutions.json','requirements.txt','check_alignment.py','download_weights.py','Dockerfile') {
        Copy-Item -LiteralPath (Join-Path $source $file) -Destination $workerDir
    }
    $readme = Join-Path $out 'README.md'
    Copy-Item -LiteralPath (Join-Path $source 'README.md') -Destination $readme
    $zip = Join-Path $out "video-depth-$($manifest.version)-$TargetOS-amd64.zip"
    Compress-Archive -LiteralPath $pluginDir,$workerDir,$readme -DestinationPath $zip
    $archiveHash = (Get-FileHash -LiteralPath $zip).Hash.ToLowerInvariant()
    "$archiveHash  $([IO.Path]::GetFileName($zip))" | Set-Content -LiteralPath "$zip.sha256" -Encoding ascii
    Get-Item -LiteralPath $zip
} finally {
    $env:GOOS,$env:GOARCH,$env:CGO_ENABLED = $originalOS,$originalArch,$originalCGO
    Pop-Location
}
