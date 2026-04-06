param(
  [Parameter(Mandatory = $true)][string]$ProjectRoot,
  [Parameter(Mandatory = $true)][string]$InstanceTag,
  [string]$Mode = 'simulation',
  [Parameter(Mandatory = $true)][string]$LogPath
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[Console]::InputEncoding = $utf8NoBom
[Console]::OutputEncoding = $utf8NoBom
$OutputEncoding = $utf8NoBom

function Write-CoreLogLine {
  param(
    [string]$Path,
    [string]$Message
  )

  $utf8 = New-Object System.Text.UTF8Encoding($false)
  $directory = Split-Path -Parent $Path
  if ($directory) {
    New-Item -ItemType Directory -Path $directory -Force | Out-Null
  }

  [System.IO.File]::AppendAllText($Path, "$Message`n", $utf8)
  Write-Host $Message
}

$node = (Get-Command node -ErrorAction Stop).Source
$coreScript = Join-Path $ProjectRoot 'live-trading-core-dual.js'
Set-Location $ProjectRoot
$env:PA_MODE = $Mode
$stamp = (Get-Date).ToString('o')
Write-CoreLogLine -Path $LogPath -Message "[$stamp] [paper-core] starting mode=$Mode instance=$InstanceTag"

& $node $coreScript 2>&1 | ForEach-Object {
  Write-CoreLogLine -Path $LogPath -Message ($_.ToString())
}

$exitCode = $LASTEXITCODE
$endStamp = (Get-Date).ToString('o')
Write-CoreLogLine -Path $LogPath -Message "[$endStamp] [paper-core] exited code=$exitCode instance=$InstanceTag"
exit $exitCode