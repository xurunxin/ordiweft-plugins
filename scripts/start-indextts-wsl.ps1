param([Parameter(Mandatory)][string]$Distribution)
$ErrorActionPreference = 'Stop'
# Keep this WSL instance alive; systemd-only services do not keep WSL running.
$log = Join-Path $PSScriptRoot 'startup.log'
"$(Get-Date -Format o) starting WSL $Distribution" | Add-Content -LiteralPath $log
& wsl.exe -d $Distribution -u root --exec /bin/sh -c 'systemctl start docker && exec sleep infinity' *>> $log
if ($LASTEXITCODE -ne 0) { throw "IndexTTS WSL keepalive exited: $LASTEXITCODE" }
