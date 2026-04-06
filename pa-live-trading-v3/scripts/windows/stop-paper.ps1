[CmdletBinding()]
param()

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

. (Join-Path $PSScriptRoot 'paper-service-common.ps1')

$projectRoot = Get-PaperProjectRoot
$paths = Get-PaperPaths -ProjectRoot $projectRoot
Ensure-PaperDataDir -Paths $paths
Write-PaperServiceLog -LogPath $paths.ServiceLog -Message 'stop requested'

$coreStopped = Stop-PaperRole -RecordPath $paths.CoreRecord -ProjectRoot $projectRoot -ScriptMarkers @('run-paper-core.ps1','live-trading-core-dual.js') -LogPath $paths.ServiceLog
$webStopped = Stop-PaperRole -RecordPath $paths.WebRecord -ProjectRoot $projectRoot -ScriptMarkers @('run-paper-web.ps1','paper-console.js') -LogPath $paths.ServiceLog

Start-Sleep -Seconds 1
$status = Get-PaperRuntimeStatusObject -ProjectRoot $projectRoot
if ($status.status -ne 'not-running') {
  Write-PaperServiceLog -LogPath $paths.ServiceLog -Message ("stop incomplete; status={0}" -f $status.status)
  Write-Error ("Stop detected remaining status: {0}" -f $status.status)
  exit 1
}

Write-PaperServiceLog -LogPath $paths.ServiceLog -Message ("stop complete core={0} web={1}" -f (($coreStopped -join ',')), (($webStopped -join ',')))
Write-Host 'Paper service stopped.'
exit 0
