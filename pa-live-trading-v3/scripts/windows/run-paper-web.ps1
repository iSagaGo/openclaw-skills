param(
  [Parameter(Mandatory = $true)][string]$ProjectRoot,
  [Parameter(Mandatory = $true)][string]$InstanceTag,
  [string]$Mode = 'simulation',
  [Parameter(Mandatory = $true)][string]$LogPath
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

function Write-WebLogLine {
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
$webScript = Join-Path $ProjectRoot 'web-console\paper-console.js'
Set-Location $ProjectRoot
$env:PA_MODE = $Mode
$stamp = (Get-Date).ToString('o')
Write-WebLogLine -Path $LogPath -Message "[$stamp] [paper-web] starting mode=$Mode instance=$InstanceTag"

& $node $webScript 2>&1 | ForEach-Object {
  Write-WebLogLine -Path $LogPath -Message ($_.ToString())
}

$exitCode = $LASTEXITCODE
$endStamp = (Get-Date).ToString('o')
Write-WebLogLine -Path $LogPath -Message "[$endStamp] [paper-web] exited code=$exitCode instance=$InstanceTag"
exit $exitCode