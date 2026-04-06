[CmdletBinding()]
param()

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

. (Join-Path $PSScriptRoot 'paper-service-common.ps1')

function Exit-StopResult {
  param(
    [string]$Message,
    [int]$Code = 1,
    [switch]$Warning
  )

  if ($Warning) {
    Write-Warning $Message
  } else {
    Write-Host $Message
  }

  exit $Code
}

$projectRoot = Get-PaperProjectRoot
$paths = Get-PaperPaths -ProjectRoot $projectRoot
$config = Get-PaperServiceConfig -ProjectRoot $projectRoot
Ensure-PaperDataDir -Paths $paths
Write-PaperServiceLog -LogPath $paths.ServiceLog -Message 'stop requested'

$coreStopped = Stop-PaperRole -RecordPath $paths.CoreRecord -ProjectRoot $projectRoot -ScriptMarkers @('run-paper-core.ps1','live-trading-core-dual.js') -LogPath $paths.ServiceLog
$webStopped = Stop-PaperRole -RecordPath $paths.WebRecord -ProjectRoot $projectRoot -ScriptMarkers @('run-paper-web.ps1','paper-console.js') -LogPath $paths.ServiceLog -Port ([int]$config.webPort) -ListenHost ([string]$config.webHost)

Start-Sleep -Seconds 1
$status = Get-PaperRuntimeStatusObject -ProjectRoot $projectRoot
if ($status.status -ne 'not-running') {
  Write-PaperServiceLog -LogPath $paths.ServiceLog -Message ("stop incomplete; status={0}" -f $status.status)
  Exit-StopResult -Message ("Paper stop incomplete; remaining status: {0}" -f $status.status) -Code 1 -Warning
}

Write-PaperServiceLog -LogPath $paths.ServiceLog -Message ("stop complete core={0} web={1}" -f (($coreStopped -join ',')), (($webStopped -join ',')))
Exit-StopResult -Message 'Paper service stopped.' -Code 0
