<#
.SYNOPSIS
  Liberty OS Windows daily-driver CLI: build, start, stop, status, open, capture, and coding-agent hooks.
.EXAMPLE
  .\scripts\liberty.ps1 build
  .\scripts\liberty.ps1 start
  .\scripts\liberty.ps1 start -Enforce
  .\scripts\liberty.ps1 install-hooks
  .\scripts\liberty.ps1 status
  .\scripts\liberty.ps1 stop
#>
[CmdletBinding()]
param(
  [Parameter(Position = 0)]
  [ValidateSet('build', 'start', 'stop', 'status', 'open', 'capture', 'install-hooks', 'uninstall-hooks', 'install-shortcut')]
  [string]$Command = 'status',

  [Parameter(Position = 1, ValueFromRemainingArguments = $true)]
  [string[]]$Rest,

  [string]$Server = 'http://127.0.0.1:4180',
  [switch]$Enforce,
  [switch]$NoWindow,
  [switch]$DryRun,
  [string]$Hotkey = 'alt+space'
)

$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path -Parent $PSScriptRoot
$binDir = Join-Path $repoRoot 'desktop\bin'
$guardExe = Join-Path $binDir 'liberty-guard.exe'
$shellExe = Join-Path $binDir 'liberty-shell.exe'
$trayExe = Join-Path $binDir 'liberty-tray.exe'
$hookExe = Join-Path $binDir 'liberty-hook.exe'
$stateDir = Join-Path $env:LOCALAPPDATA 'Liberty'
$pidFile = Join-Path $stateDir 'runtime-pids.json'
$logDir = Join-Path $stateDir 'logs'

function Ensure-Built {
  if (-not (Test-Path $guardExe) -or -not (Test-Path $trayExe) -or -not (Test-Path $hookExe)) {
    & (Join-Path $PSScriptRoot 'build-desktop.ps1') -SkipTests
  }
}

function Save-Pids([hashtable]$Pids) {
  New-Item -ItemType Directory -Force -Path $stateDir | Out-Null
  $Pids | ConvertTo-Json | Set-Content -Path $pidFile -Encoding utf8
}

function Read-Pids {
  if (-not (Test-Path $pidFile)) { return @{} }
  try {
    $raw = Get-Content -Path $pidFile -Raw | ConvertFrom-Json
    $map = @{}
    foreach ($p in $raw.PSObject.Properties) { $map[$p.Name] = [int]$p.Value }
    return $map
  } catch {
    return @{}
  }
}

function Test-ServerAlive {
  try {
    $res = Invoke-RestMethod -Uri "$Server/api/v1/health" -TimeoutSec 2
    return ($res.ok -eq $true)
  } catch {
    return $false
  }
}

function Stop-LibertyProcesses {
  $pids = Read-Pids
  foreach ($entry in $pids.GetEnumerator()) {
    $proc = Get-Process -Id $entry.Value -ErrorAction SilentlyContinue
    if ($proc) {
      Write-Host "[liberty] stopping $($entry.Key) (PID $($entry.Value))" -ForegroundColor Yellow
      Stop-Process -Id $entry.Value -Force -ErrorAction SilentlyContinue
    }
  }
  foreach ($name in @('liberty-tray', 'liberty-guard', 'liberty-shell')) {
    Get-Process -Name $name -ErrorAction SilentlyContinue | ForEach-Object {
      Write-Host "[liberty] stopping $($_.ProcessName) (PID $($_.Id))" -ForegroundColor Yellow
      Stop-Process -Id $_.Id -Force -ErrorAction SilentlyContinue
    }
  }
  if (Test-Path $pidFile) { Remove-Item $pidFile -Force -ErrorAction SilentlyContinue }
}

function Install-AgentHooks([switch]$PreviewOnly) {
  Ensure-Built
  $claudeDir = Join-Path $env:USERPROFILE '.claude'
  $claudePath = Join-Path $claudeDir 'settings.json'

  $hookEvents = @(
    @{ Event = 'UserPromptSubmit'; Arg = 'UserPromptSubmit' },
    @{ Event = 'PreToolUse';       Arg = 'PreToolUse' },
    @{ Event = 'Notification';     Arg = 'Notification' },
    @{ Event = 'Stop';             Arg = 'Stop' },
    @{ Event = 'SubagentStop';     Arg = 'SubagentStop' }
  )

  $doc = [ordered]@{}
  if (Test-Path $claudePath) {
    $parsed = Get-Content -Path $claudePath -Raw | ConvertFrom-Json -AsHashtable
    if ($parsed) { $doc = $parsed }
  }
  if (-not $doc.Contains('hooks') -or -not ($doc['hooks'] -is [System.Collections.IDictionary])) {
    $doc['hooks'] = [ordered]@{}
  }

  foreach ($h in $hookEvents) {
    $cmdLine = "`"$hookExe`" claude $($h.Arg)"
    $existing = @()
    if ($doc['hooks'].Contains($h.Event) -and $doc['hooks'][$h.Event]) {
      $existing = @($doc['hooks'][$h.Event])
    }
    $already = $false
    foreach ($group in $existing) {
      if ($group -is [System.Collections.IDictionary] -and $group.Contains('hooks')) {
        foreach ($item in @($group['hooks'])) {
          if ($item -is [System.Collections.IDictionary] -and "$($item['command'])" -like '*liberty-hook*') {
            $item['command'] = $cmdLine
            $already = $true
          }
        }
      }
    }
    if (-not $already) {
      $existing += @{
        hooks = @(
          @{
            type    = 'command'
            command = $cmdLine
          }
        )
      }
    }
    $doc['hooks'][$h.Event] = $existing
  }

  $json = $doc | ConvertTo-Json -Depth 12
  if ($PreviewOnly) {
    Write-Host "[liberty] dry-run preview for ${claudePath}:" -ForegroundColor Cyan
    Write-Host $json
    return
  }

  New-Item -ItemType Directory -Force -Path $claudeDir | Out-Null
  if (Test-Path $claudePath) {
    $backup = "$claudePath.liberty-backup.$(Get-Date -Format 'yyyyMMdd-HHmmss')"
    Copy-Item -Path $claudePath -Destination $backup -Force
    Write-Host "[liberty] backed up existing Claude settings -> $backup" -ForegroundColor DarkGray
  }
  Set-Content -Path $claudePath -Value $json -Encoding utf8
  Write-Host "[liberty] installed Claude Code hooks -> $claudePath" -ForegroundColor Green
  Write-Host "[liberty] Antigravity / Codex hook command:" -ForegroundColor Cyan
  Write-Host "  Antigravity: `"$hookExe`" antigravity PreToolUse | Stop"
  Write-Host "  Codex:       `"$hookExe`" codex notify"
}

function Uninstall-AgentHooks {
  $claudePath = Join-Path $env:USERPROFILE '.claude\settings.json'
  if (-not (Test-Path $claudePath)) {
    Write-Host "[liberty] no Claude settings file found at $claudePath" -ForegroundColor Yellow
    return
  }
  $doc = Get-Content -Path $claudePath -Raw | ConvertFrom-Json -AsHashtable
  if ($doc -and $doc.Contains('hooks') -and ($doc['hooks'] -is [System.Collections.IDictionary])) {
    foreach ($evName in @($doc['hooks'].Keys)) {
      $kept = @()
      foreach ($group in @($doc['hooks'][$evName])) {
        if ($group -is [System.Collections.IDictionary] -and $group.Contains('hooks')) {
          $filtered = @($group['hooks'] | Where-Object { -not ($_ -is [System.Collections.IDictionary] -and "$($_['command'])" -like '*liberty-hook*') })
          if ($filtered.Count -gt 0) {
            $group['hooks'] = $filtered
            $kept += $group
          }
        } else {
          $kept += $group
        }
      }
      if ($kept.Count -gt 0) { $doc['hooks'][$evName] = $kept } else { $doc['hooks'].Remove($evName) }
    }
    $doc | ConvertTo-Json -Depth 12 | Set-Content -Path $claudePath -Encoding utf8
    Write-Host "[liberty] removed Liberty hooks from $claudePath" -ForegroundColor Green
  }
}

function Install-StartMenuShortcut {
  Ensure-Built
  $programsDir = [Environment]::GetFolderPath('Programs')
  $shortcutPath = Join-Path $programsDir 'Liberty OS.lnk'
  $wsh = New-Object -ComObject WScript.Shell
  $sc = $wsh.CreateShortcut($shortcutPath)
  $sc.TargetPath = 'pwsh.exe'
  $sc.Arguments = "-NoProfile -WindowStyle Hidden -File `"$PSCommandPath`" start"
  $sc.WorkingDirectory = $repoRoot
  $sc.Description = 'Launch Liberty Personal OS (Server + Guard + System Tray)'
  $sc.Save()
  Write-Host "[liberty] Start Menu shortcut created -> $shortcutPath" -ForegroundColor Green
}

switch ($Command) {
  'build' {
    Push-Location $repoRoot
    try {
      Write-Host "[liberty] building @liberty/web ..." -ForegroundColor Cyan
      pnpm build:web
      if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    } finally {
      Pop-Location
    }
    & (Join-Path $PSScriptRoot 'build-desktop.ps1')
  }

  'start' {
    Ensure-Built
    New-Item -ItemType Directory -Force -Path $logDir | Out-Null
    $pids = @{}

    # 1. Start Liberty Server (serves built @liberty/web PWA + API on :4180)
    if (-not (Test-ServerAlive)) {
      $webDist = Join-Path $repoRoot 'apps\web\dist\index.html'
      if (-not (Test-Path $webDist)) {
        Write-Host "[liberty] building @liberty/web first..." -ForegroundColor Cyan
        Push-Location $repoRoot
        try { pnpm build:web } finally { Pop-Location }
      }
      $serverLog = Join-Path $logDir 'server.log'
      $serverErr = Join-Path $logDir 'server.err.log'
      $envLockMode = if ($Enforce) { 'relay' } else { 'simulate' }
      Write-Host "[liberty] starting Liberty server ($Server, lockdown=$envLockMode) ..." -ForegroundColor Cyan
      $srvProc = Start-Process -FilePath 'pwsh' `
        -ArgumentList @('-NoProfile', '-Command', "`$env:LIBERTY_LOCKDOWN='$envLockMode'; Set-Location '$repoRoot'; pnpm --filter @liberty/server start") `
        -WorkingDirectory $repoRoot `
        -WindowStyle Hidden `
        -RedirectStandardOutput $serverLog `
        -RedirectStandardError $serverErr `
        -PassThru
      $pids['server'] = $srvProc.Id

      $deadline = (Get-Date).AddSeconds(45)
      while ((Get-Date) -lt $deadline) {
        if (Test-ServerAlive) { break }
        Start-Sleep -Milliseconds 500
      }
      if (-not (Test-ServerAlive)) {
        Write-Warning "Server did not respond on $Server within 45s. Check $serverLog and $serverErr."
      }
    } else {
      Write-Host "[liberty] server already running on $Server" -ForegroundColor Green
    }

    # 2. Start liberty-guard (named pipe enforcement service)
    $guardRunning = Get-Process -Name 'liberty-guard' -ErrorAction SilentlyContinue
    if (-not $guardRunning) {
      $guardArgs = @('serve')
      if ($Enforce) { $guardArgs += '--enforce' }
      Write-Host "[liberty] starting liberty-guard ($($guardArgs -join ' ')) ..." -ForegroundColor Cyan
      $gProc = Start-Process -FilePath $guardExe `
        -ArgumentList $guardArgs `
        -WindowStyle Hidden `
        -RedirectStandardError (Join-Path $logDir 'guard.log') `
        -PassThru
      $pids['guard'] = $gProc.Id
    } else {
      $pids['guard'] = $guardRunning[0].Id
    }

    # 3. Start liberty-tray (system tray + Alt+Space global hotkey + hook spool bridge)
    $trayRunning = Get-Process -Name 'liberty-tray' -ErrorAction SilentlyContinue
    if (-not $trayRunning) {
      Write-Host "[liberty] starting liberty-tray (hotkey=$Hotkey) ..." -ForegroundColor Cyan
      $tProc = Start-Process -FilePath $trayExe `
        -ArgumentList @('run', '--tray', '--server', $Server, '--hotkey', $Hotkey) `
        -PassThru
      $pids['tray'] = $tProc.Id
    } else {
      $pids['tray'] = $trayRunning[0].Id
    }

    Save-Pids $pids

    if (-not $NoWindow) {
      Start-Sleep -Milliseconds 300
      & $shellExe open --server $Server
    }
    Write-Host "[liberty] ready. Tray active, global hotkey=$Hotkey." -ForegroundColor Green
  }

  'stop' {
    Stop-LibertyProcesses
    Write-Host "[liberty] stopped." -ForegroundColor Green
  }

  'status' {
    $alive = Test-ServerAlive
    $g = Get-Process -Name 'liberty-guard' -ErrorAction SilentlyContinue
    $t = Get-Process -Name 'liberty-tray' -ErrorAction SilentlyContinue
    Write-Host "Server ($Server): $(if ($alive) { 'ONLINE' } else { 'OFFLINE' })" -ForegroundColor $(if ($alive) { 'Green' } else { 'Yellow' })
    Write-Host "Guard service:    $(if ($g) { "RUNNING (PID $($g[0].Id))" } else { 'STOPPED' })"
    Write-Host "System tray:      $(if ($t) { "RUNNING (PID $($t[0].Id))" } else { 'STOPPED' })"
    if ($alive -and (Test-Path $shellExe)) {
      & $shellExe status --server $Server
    }
  }

  'open' {
    Ensure-Built
    $room = if ($Rest -and $Rest.Count -gt 0) { $Rest[0] } else { '' }
    if ($room) {
      & $shellExe open --server $Server --room $room
    } else {
      & $shellExe open --server $Server
    }
  }

  'capture' {
    Ensure-Built
    if ($Rest -and $Rest.Count -gt 0) {
      & $shellExe capture --server $Server @Rest
    } else {
      & $shellExe capture --server $Server
    }
  }

  'install-hooks' {
    Install-AgentHooks -PreviewOnly:$DryRun
  }

  'uninstall-hooks' {
    Uninstall-AgentHooks
  }

  'install-shortcut' {
    Install-StartMenuShortcut
  }
}
