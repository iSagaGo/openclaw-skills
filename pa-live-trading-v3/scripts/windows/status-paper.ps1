[CmdletBinding()]
param()

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

. (Join-Path $PSScriptRoot 'paper-service-common.ps1')

$projectRoot = Get-PaperProjectRoot
$paths = Get-PaperPaths -ProjectRoot $projectRoot
$config = Get-PaperServiceConfig -ProjectRoot $projectRoot
$status = Get-PaperRuntimeStatusObject -ProjectRoot $projectRoot
Write-PaperServiceLog -LogPath $paths.ServiceLog -Message ("status requested -> {0}" -f $status.status)

Write-Host '================ PA Paper Status ================'
Write-Host ("Status: {0}" -f $status.status)
Write-Host ("Mode: {0}" -f $status.mode)
Write-Host ("Message: {0}" -f $status.message)
Write-Host ("Core alive: {0}" -f $status.coreProcessAlive)
Write-Host ("Web alive: {0}" -f $status.webProcessAlive)
Write-Host ("Heartbeat: {0}" -f ($(if ($status.heartbeatAt) { $status.heartbeatAt } else { 'none' })))
Write-Host ("Core log updated: {0}" -f ($(if ($status.coreLogUpdatedAt) { $status.coreLogUpdatedAt } else { 'none' })))
Write-Host ("Service log: {0}" -f $paths.ServiceLog)
Write-Host ("Core log: {0}" -f $paths.CoreLog)
Write-Host ("Web console: http://{0}:{1}" -f $config.webHost, $config.webPort)
Write-Host '==============================================='

if ($status.status -in @('running-healthy', 'running-awaiting-first-heartbeat')) {
  exit 0
}

exit 1