<#
.SYNOPSIS
  Compiles Liberty's pure-Go Windows desktop binaries (CGO_ENABLED=0) and runs the full Go test suite.
.DESCRIPTION
  Produces in desktop/bin/:
    - liberty-guard.exe  (offline-proof Windows Lockdown guard service + named pipe)
    - liberty-shell.exe  (CLI + daemon + mcp-relay + native Quick Capture)
    - liberty-tray.exe   (windowless -H=windowsgui tray + Alt+Space global hotkey host)
    - liberty-hook.exe   (<=50ms fail-open coding-agent lifecycle forwarder)
#>
[CmdletBinding()]
param(
  [switch]$SkipTests
)

$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path -Parent $PSScriptRoot
$desktopDir = Join-Path $repoRoot 'desktop'
$binDir = Join-Path $desktopDir 'bin'

function Resolve-GoExe {
  $candidates = @(
    (Get-Command go -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source),
    (Join-Path $env:LOCALAPPDATA 'Programs\go\bin\go.exe'),
    'C:\Program Files\Go\bin\go.exe',
    (Join-Path $env:USERPROFILE 'go\bin\go.exe'),
    (Join-Path $env:USERPROFILE 'scoop\shims\go.exe')
  ) | Where-Object { $_ -and (Test-Path $_) }
  $found = $candidates | Select-Object -First 1
  if (-not $found) {
    throw "Go toolchain not found. Install Go 1.24+ (winget install GoLang.Go) and retry."
  }
  return $found
}

$goExe = Resolve-GoExe
$env:CGO_ENABLED = '0'
$env:GOOS = 'windows'
$env:GOARCH = 'amd64'

Write-Host "[liberty-desktop] using $goExe" -ForegroundColor Cyan
& $goExe version

Push-Location $desktopDir
try {
  if (-not $SkipTests) {
    Write-Host "[liberty-desktop] running go test ./..." -ForegroundColor Cyan
    & $goExe test ./...
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
  }

  New-Item -ItemType Directory -Force -Path $binDir | Out-Null

  $builds = @(
    @{ Name = 'liberty-guard.exe'; Pkg = './cmd/liberty-guard'; Flags = @('-ldflags', '-s -w') },
    @{ Name = 'liberty-shell.exe'; Pkg = './cmd/liberty-shell'; Flags = @('-ldflags', '-s -w') },
    @{ Name = 'liberty-tray.exe';  Pkg = './cmd/liberty-shell'; Flags = @('-ldflags', '-H=windowsgui -s -w') },
    @{ Name = 'liberty-hook.exe';  Pkg = './cmd/liberty-hook';  Flags = @('-ldflags', '-s -w') }
  )

  foreach ($b in $builds) {
    $out = Join-Path $binDir $b.Name
    Write-Host "[liberty-desktop] building $($b.Name) ..." -ForegroundColor Cyan
    & $goExe build @($b.Flags) -o $out $b.Pkg
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    $sizeKB = [Math]::Round((Get-Item $out).Length / 1KB, 1)
    Write-Host "  -> $out (${sizeKB} KB)" -ForegroundColor Green
  }
} finally {
  Pop-Location
}
