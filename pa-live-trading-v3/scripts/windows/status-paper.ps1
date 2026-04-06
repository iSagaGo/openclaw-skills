[CmdletBinding()]
param()

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

. (Join-Path $PSScriptRoot 'paper-service-common.ps1')

$projectRoot = Get-PaperProjectRoot
$paths = Get-PaperPaths -ProjectRoot $projectRoot
$config = Get-PaperServiceConfig -ProjectRoot $projectRoot
$status = Get-PaperRuntimeStatusObject -ProjectRoot $projectRoot
$labelsPath = Join-Path $PSScriptRoot 'paper-status-labels.json'
$labels = Get-Content -LiteralPath $labelsPath -Raw -Encoding UTF8 | ConvertFrom-Json

Write-PaperServiceLog -LogPath $paths.ServiceLog -Message ("status requested -> {0}" -f $status.status)

Write-Host $labels.header
Write-Host ("{0}: {1}" -f $labels.status, $status.status)
Write-Host ("{0}: {1}" -f $labels.mode, $status.mode)
Write-Host ("{0}: {1}" -f $labels.message, $status.message)
Write-Host ("{0}: {1}" -f $labels.coreAlive, $status.coreProcessAlive)
Write-Host ("{0}: {1}" -f $labels.webAlive, $status.webProcessAlive)
Write-Host ("{0}: {1}" -f $labels.lastHeartbeat, ($(if ($status.heartbeatAt) { $status.heartbeatAt } else { $labels.emptyValue })))
Write-Host ("{0}: {1}" -f $labels.lastCoreLog, ($(if ($status.coreLogUpdatedAt) { $status.coreLogUpdatedAt } else { $labels.emptyValue })))
Write-Host ("{0}: {1}" -f $labels.lastCheckCompletedAt, ($(if ($status.lastCheckCompletedAt) { $status.lastCheckCompletedAt } else { $labels.emptyValue })))
Write-Host ("{0}: {1}" -f $labels.nextCheckAt, ($(if ($status.nextCheckAt) { $status.nextCheckAt } else { $labels.emptyValue })))
Write-Host ("{0}: {1}" -f $labels.serviceLog, $paths.ServiceLog)
Write-Host ("{0}: {1}" -f $labels.coreLog, $paths.CoreLog)
Write-Host ("{0}: http://{1}:{2}" -f $labels.webConsole, $config.webHost, $config.webPort)
Write-Host $labels.footer

if ($status.status -in @('running-healthy', 'running-awaiting-first-heartbeat')) {
  exit 0
}

exit 1