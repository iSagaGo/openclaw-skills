[CmdletBinding()]
param()

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

& (Join-Path $PSScriptRoot 'stop-paper.ps1')
& (Join-Path $PSScriptRoot 'start-paper.ps1')
exit $LASTEXITCODE
