[CmdletBinding()]
param()

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

. (Join-Path $PSScriptRoot 'paper-service-common.ps1')

$projectRoot = Get-PaperProjectRoot
$paths = Get-PaperPaths -ProjectRoot $projectRoot
$node = Get-PaperNodePath

& (Join-Path $PSScriptRoot 'stop-paper.ps1')
$stopExitCode = $LASTEXITCODE
if ($stopExitCode -ne 0) {
  Write-Warning ("Paper restart aborted because stop failed (exit={0})." -f $stopExitCode)
  exit $stopExitCode
}

$rotationOutput = & $node $paths.LogRotationScript $projectRoot 2>&1
$rotationText = ($rotationOutput | Out-String).Trim()
if ($LASTEXITCODE -ne 0) {
  Write-Warning 'Paper restart aborted because log rotation failed.'
  if ($rotationText) {
    Write-Warning $rotationText
  }
  exit 1
}

if ($rotationText) {
  Write-Host $rotationText
}

& (Join-Path $PSScriptRoot 'start-paper.ps1')
exit $LASTEXITCODE