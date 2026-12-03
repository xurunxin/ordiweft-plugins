param([Parameter(Mandatory)][ValidatePattern('^[\w.-]+$')][string]$Distribution)
$ErrorActionPreference = 'Stop'
$taskName = "IndexTTS-WSL-$Distribution"
$directory = [IO.Path]::GetFullPath((Join-Path $env:LOCALAPPDATA $taskName))
$launcher = Join-Path $directory 'start-indextts-wsl.ps1'
$source = Join-Path $PSScriptRoot 'start-indextts-wsl.ps1'
$existing = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
if ($existing -and $existing.Description -ne 'Keep the isolated IndexTTS Docker WSL daemon alive') {
    throw "Task $taskName already exists and is not owned by this deployment"
}
if ((Test-Path -LiteralPath $launcher) -and -not $existing) {
    if ((Get-FileHash -LiteralPath $launcher).Hash -ne (Get-FileHash -LiteralPath $source).Hash) {
        throw "An unowned launcher already exists at $launcher"
    }
}
New-Item -ItemType Directory -Path $directory -Force | Out-Null
Copy-Item -LiteralPath $source -Destination $launcher -Force
$pwsh = Join-Path $PSHOME 'pwsh.exe'
$arguments = '-NoProfile -NonInteractive -WindowStyle Hidden -File "{0}" -Distribution "{1}"' -f $launcher, $Distribution
$action = New-ScheduledTaskAction -Execute $pwsh -Argument $arguments
$identity = [Security.Principal.WindowsIdentity]::GetCurrent().Name
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $identity
$principal = New-ScheduledTaskPrincipal -UserId $identity -LogonType Interactive -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet -Hidden -StartWhenAvailable -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Description 'Keep the isolated IndexTTS Docker WSL daemon alive' -Force | Out-Null
Start-ScheduledTask -TaskName $taskName
Write-Output "Installed $taskName; WSL starts at user logon, Docker restarts its own containers."
