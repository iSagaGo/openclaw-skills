[CmdletBinding()]
param()

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

. (Join-Path $PSScriptRoot 'paper-service-common.ps1')

$projectRoot = Get-PaperProjectRoot
$paths = Get-PaperPaths -ProjectRoot $projectRoot
Ensure-PaperDataDir -Paths $paths
$config = Get-PaperServiceConfig -ProjectRoot $projectRoot
$node = Get-PaperNodePath
$psExe = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'

if (@('console', 'hidden') -notcontains $config.launchMode) {
  throw "Invalid launchMode: $($config.launchMode)"
}

Write-PaperServiceLog -LogPath $paths.ServiceLog -Message 'start requested'

$status = Get-PaperRuntimeStatusObject -ProjectRoot $projectRoot
if ($status.status -ne 'not-running') {
  $message = "Paper service is already running or degraded: $($status.status). Please run status-paper.bat or stop-paper.bat first."
  Write-PaperServiceLog -LogPath $paths.ServiceLog -Message $message
  Write-Error $message
  exit 1
}

$preflightOutput = & $node $paths.PreflightScript 2>&1
$preflightText = ($preflightOutput | Out-String).Trim()
if ($LASTEXITCODE -ne 0) {
  Write-PaperServiceLog -LogPath $paths.ServiceLog -Message "preflight failed: $preflightText"
  Write-Error $preflightText
  exit 1
}
$preflight = $preflightText | ConvertFrom-Json
Write-PaperServiceLog -LogPath $paths.ServiceLog -Message ("preflight passed for {0} strategies" -f $preflight.strategyChecks.Count)

$instanceTag = [guid]::NewGuid().ToString('N')
$webStarted = $false

if (Test-PaperPortListening -Port ([int]$config.webPort)) {
  $portProcess = Get-PaperPortProcess -Port ([int]$config.webPort) -Host ([string]$config.webHost)
  if ($null -ne $portProcess -and (Test-PaperCommandLineHasMarker -CommandLine ([string]$portProcess.CommandLine) -ProjectRoot $projectRoot -Marker 'paper-console.js')) {
    Write-PaperServiceLog -LogPath $paths.ServiceLog -Message ("stale paper web process detected on port {0}, pid={1}; stopping before restart" -f $config.webPort, $portProcess.ProcessId)
    Stop-Process -Id ([int]$portProcess.ProcessId) -Force -ErrorAction SilentlyContinue
    if (Test-Path -LiteralPath $paths.WebRecord) {
      Remove-Item -LiteralPath $paths.WebRecord -Force -ErrorAction SilentlyContinue
    }
    Start-Sleep -Seconds 1
  }
}

if (Test-PaperPortListening -Port ([int]$config.webPort)) {
  $portMessage = "Web port $($config.webPort) is already occupied; starting core in degraded mode."
  Write-PaperServiceLog -LogPath $paths.ServiceLog -Message $portMessage
  Write-Warning $portMessage
} else {
  $webArgs = @(
    '-NoLogo',
    '-NoProfile',
    '-ExecutionPolicy', 'Bypass',
    '-File', (Join-Path $PSScriptRoot 'run-paper-web.ps1'),
    '-ProjectRoot', $projectRoot,
    '-InstanceTag', $instanceTag,
    '-Mode', 'simulation',
    '-LogPath', $paths.WebLog
  )
  $webProcess = Start-Process -FilePath $psExe -ArgumentList $webArgs -WindowStyle Hidden -PassThru
  Write-JsonFile -Path $paths.WebRecord -Value ([pscustomobject]@{
    pid = $webProcess.Id
    createdAt = (Get-Date).ToString('o')
    mode = 'simulation'
    cwd = $projectRoot
    script = 'run-paper-web.ps1'
    instanceTag = $instanceTag
    role = 'web'
  })
  $webStarted = $true
  Write-PaperServiceLog -LogPath $paths.ServiceLog -Message ("web process started pid={0}" -f $webProcess.Id)
}

$coreArgs = @(
  '-NoLogo',
  '-NoProfile',
  '-ExecutionPolicy', 'Bypass',
  '-File', (Join-Path $PSScriptRoot 'run-paper-core.ps1'),
  '-ProjectRoot', $projectRoot,
  '-InstanceTag', $instanceTag,
  '-Mode', 'simulation',
  '-LogPath', $paths.CoreLog
)

if ($config.launchMode -eq 'hidden') {
  $coreProcess = Start-Process -FilePath $psExe -ArgumentList $coreArgs -WindowStyle Hidden -PassThru
} else {
  $coreProcess = Start-Process -FilePath $psExe -ArgumentList $coreArgs -PassThru
}

Write-JsonFile -Path $paths.CoreRecord -Value ([pscustomobject]@{
  pid = $coreProcess.Id
  createdAt = (Get-Date).ToString('o')
  mode = 'simulation'
  cwd = $projectRoot
  script = 'run-paper-core.ps1'
  instanceTag = $instanceTag
  role = 'core'
  launchMode = $config.launchMode
})
Write-PaperServiceLog -LogPath $paths.ServiceLog -Message ("core process started pid={0} mode={1}" -f $coreProcess.Id, $config.launchMode)

$deadline = (Get-Date).AddSeconds([int]$config.startupTimeoutSec)
$finalStatus = $null
while ((Get-Date) -lt $deadline) {
  Start-Sleep -Seconds 2
  $finalStatus = Get-PaperRuntimeStatusObject -ProjectRoot $projectRoot
  if ($finalStatus.status -in @('running-healthy', 'running-awaiting-first-heartbeat', 'running-degraded-web-down', 'core-down-web-up')) {
    break
  }
}

if ($null -eq $finalStatus) {
  $finalStatus = Get-PaperRuntimeStatusObject -ProjectRoot $projectRoot
}

switch ($finalStatus.status) {
  'running-healthy' {
    Write-PaperServiceLog -LogPath $paths.ServiceLog -Message 'startup healthy'
    Write-Host "Paper service started (healthy)"
    Write-Host "Web console: http://$($config.webHost):$($config.webPort)"
    exit 0
  }
  'running-awaiting-first-heartbeat' {
    Write-PaperServiceLog -LogPath $paths.ServiceLog -Message 'startup awaiting first heartbeat'
    Write-Host "Paper service started; waiting for first heartbeat."
    Write-Host "Web console: http://$($config.webHost):$($config.webPort)"
    exit 0
  }
  'running-degraded-web-down' {
    Write-PaperServiceLog -LogPath $paths.ServiceLog -Message 'startup degraded: web unavailable'
    Write-Warning 'Paper core started, but the web console is unavailable (degraded).'
    exit 0
  }
  'core-down-web-up' {
    Write-PaperServiceLog -LogPath $paths.ServiceLog -Message 'startup failed: core down but web up'
    Write-Error 'Paper start failed: strategy core abnormal; web shell only.'
    exit 1
  }
  default {
    Write-PaperServiceLog -LogPath $paths.ServiceLog -Message ("startup failed with status {0}" -f $finalStatus.status)
    Write-Error ("Paper start failed; final status: {0}" -f $finalStatus.status)
    exit 1
  }
}
