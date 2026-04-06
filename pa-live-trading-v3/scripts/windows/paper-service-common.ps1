Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[Console]::InputEncoding = $utf8NoBom
[Console]::OutputEncoding = $utf8NoBom
$OutputEncoding = $utf8NoBom

function Get-PaperProjectRoot {
  return (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
}

function Get-PaperConfigPath {
  param(
    [string]$ProjectRoot = (Get-PaperProjectRoot)
  )

  return Join-Path $ProjectRoot 'scripts\windows\paper-service.config.json'
}

function Get-PaperServiceConfig {
  param(
    [string]$ProjectRoot = (Get-PaperProjectRoot)
  )

  $configPath = Get-PaperConfigPath -ProjectRoot $ProjectRoot
  if (-not (Test-Path -LiteralPath $configPath)) {
    throw "Missing service config: $configPath"
  }

  $raw = Get-Content -LiteralPath $configPath -Raw -Encoding UTF8
  $raw = $raw -replace '^\uFEFF', ''
  return ($raw | ConvertFrom-Json)
}

function Get-PaperNodePath {
  return (Get-Command node -ErrorAction Stop).Source
}

function Get-PaperPaths {
  param(
    [string]$ProjectRoot = (Get-PaperProjectRoot)
  )

  $dataDir = Join-Path $ProjectRoot 'data-simulation'
  [pscustomobject]@{
    ProjectRoot         = $ProjectRoot
    DataDir             = $dataDir
    DbPath              = Join-Path (Resolve-Path (Join-Path $ProjectRoot '..\..')).Path 'market-data.sqlite'
    CoreScript          = Join-Path $ProjectRoot 'live-trading-core-dual.js'
    WebScript           = Join-Path $ProjectRoot 'web-console\paper-console.js'
    PreflightScript     = Join-Path $ProjectRoot 'scripts\windows\paper-preflight.js'
    RuntimeStatusScript = Join-Path $ProjectRoot 'scripts\windows\paper-runtime-status.js'
    LogRotationScript  = Join-Path $ProjectRoot 'scripts\windows\paper-log-rotation.js'
    CoreRecord          = Join-Path $dataDir 'paper.process.json'
    WebRecord           = Join-Path $dataDir 'paper-web.process.json'
    HeartbeatFile       = Join-Path $dataDir 'heartbeat.json'
    LiveStateFile       = Join-Path $dataDir 'live-state.json'
    RiskStateFile       = Join-Path $dataDir 'risk-state.json'
    CoreLog             = Join-Path $dataDir 'live-trading.log'
    ServiceLog          = Join-Path $dataDir 'paper-service.log'
    WebLog              = Join-Path $dataDir 'paper-web.log'
  }
}

function Ensure-PaperDataDir {
  param([object]$Paths)

  New-Item -ItemType Directory -Path $Paths.DataDir -Force | Out-Null
}

function Write-PaperServiceLog {
  param(
    [string]$LogPath,
    [string]$Message
  )

  $directory = Split-Path -Parent $LogPath
  if ($directory) {
    New-Item -ItemType Directory -Path $directory -Force | Out-Null
  }

  $stamp = (Get-Date).ToString('o')
  [System.IO.File]::AppendAllText($LogPath, "[$stamp] $Message`r`n", $utf8NoBom)
}

function Read-JsonIfExists {
  param([string]$Path)

  if (-not (Test-Path -LiteralPath $Path)) {
    return $null
  }

  return Get-Content -LiteralPath $Path -Raw -Encoding UTF8 | ConvertFrom-Json
}

function Write-JsonFile {
  param(
    [string]$Path,
    [Parameter(Mandatory = $true)]$Value
  )

  $directory = Split-Path -Parent $Path
  if ($directory) {
    New-Item -ItemType Directory -Path $directory -Force | Out-Null
  }

  $json = $Value | ConvertTo-Json -Depth 8
  [System.IO.File]::WriteAllText($Path, $json, $utf8NoBom)
}

function Get-WindowsProcessSnapshot {
  param([int]$ProcessId)

  try {
    $process = Get-CimInstance Win32_Process -Filter "ProcessId = $ProcessId" -ErrorAction Stop
  } catch {
    return $null
  }

  if ($null -eq $process) {
    return $null
  }

  $creationDate = $null
  if ($process.CreationDate) {
    try {
      $creationDate = [System.Management.ManagementDateTimeConverter]::ToDateTime($process.CreationDate).ToString('o')
    } catch {
      $creationDate = $null
    }
  }

  [pscustomobject]@{
    ProcessId    = [int]$process.ProcessId
    CommandLine  = [string]$process.CommandLine
    CreationDate = $creationDate
  }
}

function Test-PaperCommandLineHasMarker {
  param(
    [string]$CommandLine,
    [string]$ProjectRoot,
    [string]$Marker
  )

  return -not [string]::IsNullOrWhiteSpace($CommandLine) -and $CommandLine.Contains($ProjectRoot) -and $CommandLine.Contains($Marker)
}

function Test-PaperShouldStopPortProcess {
  param(
    [int]$StoppedCount = 0,
    [string]$CommandLine,
    [string]$ProjectRoot,
    [string[]]$ScriptMarkers
  )

  foreach ($marker in $ScriptMarkers) {
    if (Test-PaperCommandLineHasMarker -CommandLine $CommandLine -ProjectRoot $ProjectRoot -Marker $marker) {
      return $true
    }
  }

  return $false
}

function Test-PaperRecordMatches {
  param(
    $Record,
    $Snapshot
  )

  if ($null -eq $Record -or $null -eq $Snapshot) {
    return $false
  }

  $commandLine = [string]$Snapshot.CommandLine
  if ([string]::IsNullOrWhiteSpace($commandLine)) {
    return $false
  }

  $createdOk = $true
  if ($Record.createdAt -and $Snapshot.CreationDate) {
    $delta = [math]::Abs((([datetime]$Snapshot.CreationDate) - ([datetime]$Record.createdAt)).TotalSeconds)
    $createdOk = $delta -le 120
  }

  return $createdOk -and $commandLine.Contains([string]$Record.instanceTag) -and $commandLine.Contains([string]$Record.script)
}

function Get-PaperFallbackProcesses {
  param(
    [string]$ProjectRoot,
    [string[]]$ScriptMarkers
  )

  @(Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object {
    $commandLine = [string]$_.CommandLine
    if ([string]::IsNullOrWhiteSpace($commandLine) -or -not $commandLine.Contains($ProjectRoot)) {
      return $false
    }

    foreach ($marker in $ScriptMarkers) {
      if ($commandLine.Contains($marker)) {
        return $true
      }
    }

    return $false
  })
}

function Get-PaperPortProcess {
  param(
    [int]$Port,
    [string]$ListenHost = '127.0.0.1'
  )

  $netstatLines = @(netstat -ano -p tcp | Select-String 'LISTENING')
  foreach ($line in $netstatLines) {
    $parts = ($line.ToString().Trim() -split '\s+')
    if ($parts.Count -lt 5) {
      continue
    }

    $localAddress = $parts[1]
    $state = $parts[3]
    $pidText = $parts[4]
    if ($localAddress -ne ("${ListenHost}:$Port") -or $state -ne 'LISTENING') {
      continue
    }

    $pid = 0
    if (-not [int]::TryParse($pidText, [ref]$pid)) {
      continue
    }

    return Get-WindowsProcessSnapshot -ProcessId $pid
  }

  return $null
}

function Stop-PaperRole {
  param(
    [string]$RecordPath,
    [string]$ProjectRoot,
    [string[]]$ScriptMarkers,
    [string]$LogPath,
    [int]$Port = 0,
    [string]$ListenHost = '127.0.0.1'
  )

  $stopped = @()
  $record = Read-JsonIfExists -Path $RecordPath
  if ($null -ne $record) {
    $snapshot = Get-WindowsProcessSnapshot -ProcessId ([int]$record.pid)
    if (Test-PaperRecordMatches -Record $record -Snapshot $snapshot) {
      Stop-Process -Id ([int]$record.pid) -Force -ErrorAction SilentlyContinue
      $stopped += [int]$record.pid
      Write-PaperServiceLog -LogPath $LogPath -Message "stopped recorded process $($record.pid) for $($record.script)"
    }
  }

  foreach ($process in (Get-PaperFallbackProcesses -ProjectRoot $ProjectRoot -ScriptMarkers $ScriptMarkers)) {
    if ($stopped -contains [int]$process.ProcessId) {
      continue
    }

    Stop-Process -Id ([int]$process.ProcessId) -Force -ErrorAction SilentlyContinue
    $stopped += [int]$process.ProcessId
    Write-PaperServiceLog -LogPath $LogPath -Message "stopped fallback process $($process.ProcessId) markers=$($ScriptMarkers -join ',')"
  }

  if ($Port -gt 0) {
    $portProcess = Get-PaperPortProcess -Port $Port -ListenHost $ListenHost
    if ($null -ne $portProcess -and -not ($stopped -contains [int]$portProcess.ProcessId)) {
      $shouldStopPortProcess = Test-PaperShouldStopPortProcess `
        -StoppedCount $stopped.Count `
        -CommandLine ([string]$portProcess.CommandLine) `
        -ProjectRoot $ProjectRoot `
        -ScriptMarkers $ScriptMarkers

      if ($shouldStopPortProcess) {
        Stop-Process -Id ([int]$portProcess.ProcessId) -Force -ErrorAction SilentlyContinue
        $stopped += [int]$portProcess.ProcessId
        Write-PaperServiceLog -LogPath $LogPath -Message "stopped port-owned process $($portProcess.ProcessId) on $ListenHost`:$Port markers=$($ScriptMarkers -join ',')"
      }
    }
  }

  if (Test-Path -LiteralPath $RecordPath) {
    Remove-Item -LiteralPath $RecordPath -Force -ErrorAction SilentlyContinue
  }

  return $stopped
}

function Test-PaperPortListening {
  param([int]$Port)

  $matches = @(netstat -ano -p tcp | Select-String -Pattern (":$Port\s") | Select-String 'LISTENING')
  return $matches.Count -gt 0
}

function Get-PaperRuntimeStatusObject {
  param(
    [string]$ProjectRoot = (Get-PaperProjectRoot)
  )

  $paths = Get-PaperPaths -ProjectRoot $ProjectRoot
  $node = Get-PaperNodePath
  $raw = & $node $paths.RuntimeStatusScript 2>$null
  if ($LASTEXITCODE -ne 0 -or [string]::IsNullOrWhiteSpace(($raw | Out-String))) {
    throw 'Unable to read paper runtime status.'
  }

  return (($raw | Out-String) | ConvertFrom-Json)
}
