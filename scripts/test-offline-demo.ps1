# Local, unsigned SDK acceptance. No source checkout, image pull or plugin activation.
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string] $HostCli,
    [Parameter(Mandatory)][ValidatePattern('^[0-9a-fA-F]{64}$')][string] $HostCliSHA256,
    [Parameter(Mandatory)][ValidatePattern('^sha256:[0-9a-f]{64}$')][string] $NodeImage,
    [Parameter(Mandatory)][string] $NewZip
)
$ErrorActionPreference = 'Stop'
$cli = (Resolve-Path -LiteralPath $HostCli).Path
if ((Get-FileHash -LiteralPath $cli -Algorithm SHA256).Hash -ne $HostCliSHA256) { throw 'Unexpected host CLI' }
$target = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($NewZip)
if (Test-Path -LiteralPath $target) { throw 'Select a new output path' }
$source = Join-Path $PSScriptRoot '../plugins/example/offline-image/1.1.0/source'
$test = Join-Path $PSScriptRoot '../tests/offline-demo.test.mjs'
$before = @{}
foreach ($key in 'ORDIWEFT_PLUGIN_CLI','ORDIWEFT_PLUGIN_CLI_SHA256','ORDIWEFT_PLUGIN_SANDBOX_IMAGE') {
    $before[$key] = [Environment]::GetEnvironmentVariable($key, 'Process')
}
try {
    $env:ORDIWEFT_PLUGIN_CLI = $cli
    $env:ORDIWEFT_PLUGIN_CLI_SHA256 = $HostCliSHA256
    $env:ORDIWEFT_PLUGIN_SANDBOX_IMAGE = $NodeImage
    rtk proxy node --test $test
    if ($LASTEXITCODE -ne 0) { throw 'Offline acceptance failed' }
    rtk proxy $cli pack -root $source -out $target
    if ($LASTEXITCODE -ne 0) { throw 'Package creation failed' }
    Get-FileHash -LiteralPath $target -Algorithm SHA256
} finally {
    foreach ($key in $before.Keys) { [Environment]::SetEnvironmentVariable($key, $before[$key], 'Process') }
}
