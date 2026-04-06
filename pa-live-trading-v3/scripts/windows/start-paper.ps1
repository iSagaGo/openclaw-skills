[CmdletBinding()]
param()

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

. (Join-Path $PSScriptRoot 'paper-service-common.ps1')

function Exit-StartResult {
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

function Test-PaperStartSuccessState {
  param($RuntimeStatus)

  if ($null -eq $RuntimeStatus) {
    return $false
  }

  if ($RuntimeStatus.status -eq 'running-healthy') {
    return $true
  }

  if ($RuntimeStatus.status -eq 'running-awaiting-first-heartbeat') {
    return [bool]$RuntimeStatus.startupReady
  }

  return $false
}

function Get-PaperStartupFailureMessage {
  param($RuntimeStatus)

  if ($null -eq $RuntimeStatus) {
    return $null
  }

  if ($RuntimeStatus.status -eq 'running-stale' -and [bool]$RuntimeStatus.startupCheckFailed) {
    if ($RuntimeStatus.lastCheckError) {
      return "Paper start failed: startup-trigger check failed. $($RuntimeStatus.lastCheckError)"
    }

    return 'Paper start failed: startup-trigger check failed.'
  }

  return $null
}

function Wait-PaperStartTerminalStatus {
  param(
    [string]$ProjectRoot,
    [int]$TimeoutSec
  )

  $deadline = (Get-Date).AddSeconds($TimeoutSec)
  $latestStatus = $null

  while ((Get-Date) -lt $deadline) {
    Start-Sleep -Seconds 2
    $latestStatus = Get-PaperRuntimeStatusObject -ProjectRoot $ProjectRoot
    if (
      (Test-PaperStartSuccessState -RuntimeStatus $latestStatus) `
      -or $latestStatus.status -in @('running-degraded-web-down', 'core-down-web-up', 'running-stale')
    ) {
      break
    }
  }

  if ($null -eq $latestStatus) {
    $latestStatus = Get-PaperRuntimeStatusObject -ProjectRoot $ProjectRoot
  }

  return $latestStatus
}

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
$autoRecoverOnStart = $true
if ($null -ne $config.PSObject.Properties['autoRecoverOnStart']) {
  $autoRecoverOnStart = [bool]$config.autoRecoverOnStart
}

if (Test-PaperStartSuccessState -RuntimeStatus $status) {
  $message = "Paper service is already running ($($status.status)); no restart needed."
  Write-PaperServiceLog -LogPath $paths.ServiceLog -Message $message
  Exit-StartResult -Message $message -Code 0
}

if ($status.status -eq 'running-awaiting-first-heartbeat' -and -not [bool]$status.startupReady) {
  Write-PaperServiceLog -LogPath $paths.ServiceLog -Message 'startup already in progress; waiting for startup-check readiness'
  $status = Wait-PaperStartTerminalStatus -ProjectRoot $projectRoot -TimeoutSec ([int]$config.startupTimeoutSec)

  if (Test-PaperStartSuccessState -RuntimeStatus $status) {
    $message = "Paper service is already running ($($status.status)); startup check is now in progress."
    Write-PaperServiceLog -LogPath $paths.ServiceLog -Message $message
    Exit-StartResult -Message $message -Code 0
  }

  if ($status.status -eq 'running-degraded-web-down') {
    Write-PaperServiceLog -LogPath $paths.ServiceLog -Message 'startup wait ended degraded: web unavailable'
    Exit-StartResult -Message 'Paper core started, but the web console is unavailable (degraded).' -Code 0 -Warning
  }

  if ($status.status -eq 'core-down-web-up') {
    Write-PaperServiceLog -LogPath $paths.ServiceLog -Message 'startup wait failed: core down but web up'
    Exit-StartResult -Message 'Paper start failed: strategy core abnormal; web shell only.' -Code 1 -Warning
  }

  $startupFailureMessage = Get-PaperStartupFailureMessage -RuntimeStatus $status
  if ($startupFailureMessage) {
    Write-PaperServiceLog -LogPath $paths.ServiceLog -Message 'startup wait failed: startup-trigger check finished with failure'
    Exit-StartResult -Message $startupFailureMessage -Code 1 -Warning
  }

  $message = 'Paper service did not start the startup-trigger check within the expected time window.'
  Write-PaperServiceLog -LogPath $paths.ServiceLog -Message $message
  Exit-StartResult -Message $message -Code 1 -Warning
}

if ($status.status -in @('running-degraded-web-down', 'core-down-web-up', 'running-stale')) {
  if (-not $autoRecoverOnStart) {
    $message = "Paper service is unhealthy ($($status.status)) and auto recovery is disabled."
    Write-PaperServiceLog -LogPath $paths.ServiceLog -Message $message
    Exit-StartResult -Message $message -Code 1 -Warning
  }

  if ($status.webPortOccupied -and -not $status.webPortOwned) {
    $message = "Web port $($config.webPort) is occupied by a non-project process; paper start aborted."
    Write-PaperServiceLog -LogPath $paths.ServiceLog -Message 'auto-recovery blocked: foreign web port conflict'
    Exit-StartResult -Message $message -Code 1 -Warning
  }

  Write-PaperServiceLog -LogPath $paths.ServiceLog -Message ("auto-recovery requested for status={0}" -f $status.status)
  & (Join-Path $PSScriptRoot 'stop-paper.ps1')
  $stopExitCode = $LASTEXITCODE
  if ($stopExitCode -ne 0) {
    Write-PaperServiceLog -LogPath $paths.ServiceLog -Message ("auto-recovery failed during stop (exit={0})" -f $stopExitCode)
    Exit-StartResult -Message 'Paper auto-recovery failed during stop phase.' -Code $stopExitCode -Warning
  }

  Start-Sleep -Seconds 1
  $status = Get-PaperRuntimeStatusObject -ProjectRoot $projectRoot
  if ($status.status -ne 'not-running') {
    Write-PaperServiceLog -LogPath $paths.ServiceLog -Message ("auto-recovery failed: residual status={0}" -f $status.status)
    Exit-StartResult -Message ("Paper auto-recovery did not reach not-running (current={0})." -f $status.status) -Code 1 -Warning
  }

  Write-PaperServiceLog -LogPath $paths.ServiceLog -Message 'auto-recovery stop complete'
}

if ($status.status -ne 'not-running') {
  $message = "Paper service is already running but unhealthy ($($status.status)). Please run status-paper.bat or stop-paper.bat first."
  Write-PaperServiceLog -LogPath $paths.ServiceLog -Message $message
  Exit-StartResult -Message $message -Code 1 -Warning
}

$preflightOutput = & $node $paths.PreflightScript 2>&1
$preflightText = ($preflightOutput | Out-String).Trim()
if ($LASTEXITCODE -ne 0) {
  Write-PaperServiceLog -LogPath $paths.ServiceLog -Message "preflight failed: $preflightText"
  Exit-StartResult -Message $preflightText -Code 1 -Warning
}
$preflight = $preflightText | ConvertFrom-Json
Write-PaperServiceLog -LogPath $paths.ServiceLog -Message ("preflight passed for {0} strategies" -f $preflight.strategyChecks.Count)

$instanceTag = [guid]::NewGuid().ToString('N')

if (Test-Path -LiteralPath $paths.HeartbeatFile) {
  Remove-Item -LiteralPath $paths.HeartbeatFile -Force -ErrorAction SilentlyContinue
  Write-PaperServiceLog -LogPath $paths.ServiceLog -Message 'cleared stale heartbeat before start'
}

if (Test-PaperPortListening -Port ([int]$config.webPort)) {
  $stoppedWebPids = @(Stop-PaperRole -RecordPath $paths.WebRecord -ProjectRoot $projectRoot -ScriptMarkers @('run-paper-web.ps1', 'paper-console.js') -LogPath $paths.ServiceLog -Port ([int]$config.webPort) -ListenHost ([string]$config.webHost))
  if ($stoppedWebPids.Count -gt 0) {
    Write-PaperServiceLog -LogPath $paths.ServiceLog -Message ("stale paper web process detected on port {0}; stopped pids={1}" -f $config.webPort, ($stoppedWebPids -join ','))
    Start-Sleep -Seconds 1
  }
}

if (Test-PaperPortListening -Port ([int]$config.webPort)) {
  $message = "Web port $($config.webPort) is occupied by a non-project process; paper start aborted."
  Write-PaperServiceLog -LogPath $paths.ServiceLog -Message $message
  Exit-StartResult -Message $message -Code 1 -Warning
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

$finalStatus = Wait-PaperStartTerminalStatus -ProjectRoot $projectRoot -TimeoutSec ([int]$config.startupTimeoutSec)

switch ($finalStatus.status) {
  'running-healthy' {
    Write-PaperServiceLog -LogPath $paths.ServiceLog -Message 'startup healthy'
    Write-Host ("Paper service started (healthy, mode={0})" -f $config.launchMode)
    Write-Host "Web console: http://$($config.webHost):$($config.webPort)"
    exit 0
  }
  'running-awaiting-first-heartbeat' {
    if ([bool]$finalStatus.startupReady) {
      Write-PaperServiceLog -LogPath $paths.ServiceLog -Message 'startup awaiting first heartbeat after startup-check evidence'
      Write-Host ("Paper service started; startup check began, waiting for first heartbeat (mode={0})." -f $config.launchMode)
      Write-Host "Web console: http://$($config.webHost):$($config.webPort)"
      exit 0
    }

    Write-PaperServiceLog -LogPath $paths.ServiceLog -Message 'startup failed: no startup-check evidence before awaiting state'
    Exit-StartResult -Message 'Paper start failed: startup-trigger check did not begin before timeout.' -Code 1 -Warning
  }
  'running-degraded-web-down' {
    Write-PaperServiceLog -LogPath $paths.ServiceLog -Message 'startup degraded: web unavailable'
    Exit-StartResult -Message 'Paper core started, but the web console is unavailable (degraded).' -Code 0 -Warning
  }
  'core-down-web-up' {
    Write-PaperServiceLog -LogPath $paths.ServiceLog -Message 'startup failed: core down but web up'
    Exit-StartResult -Message 'Paper start failed: strategy core abnormal; web shell only.' -Code 1 -Warning
  }
  'running-stale' {
    $startupFailureMessage = Get-PaperStartupFailureMessage -RuntimeStatus $finalStatus
    if ($startupFailureMessage) {
      Write-PaperServiceLog -LogPath $paths.ServiceLog -Message 'startup failed: startup-trigger check completed with failure'
      Exit-StartResult -Message $startupFailureMessage -Code 1 -Warning
    }

    Write-PaperServiceLog -LogPath $paths.ServiceLog -Message 'startup failed: runtime became stale'
    Exit-StartResult -Message 'Paper start failed: service became stale during startup.' -Code 1 -Warning
  }
  default {
    Write-PaperServiceLog -LogPath $paths.ServiceLog -Message ("startup failed with status {0}" -f $finalStatus.status)
    Exit-StartResult -Message ("Paper start failed; final status: {0}" -f $finalStatus.status) -Code 1 -Warning
  }
}
