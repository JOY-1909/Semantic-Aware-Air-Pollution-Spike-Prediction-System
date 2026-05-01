#requires -version 5.1
<#
.SYNOPSIS
    One-shot dev launcher for the Air Quality ML app.

.DESCRIPTION
    Run this whenever your network changes. It:
      1. Detects the laptop's current LAN IPv4.
      2. Patches FALLBACK_IP in constants/API.ts (atomic; only if changed).
      3. If a phone is connected via adb, pushes the new Metro URL via a
         deep-link intent so the dev client reconnects automatically.
      4. Starts Metro in `--dev-client --host lan` mode.

.PARAMETER NoMetro
    Skip starting Metro (just patch the IP and push to phone).
#>

param(
    [switch]$NoMetro
)

$ErrorActionPreference = 'Stop'

# Force the console to UTF-8 so any output is clean
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch {}

function Write-Step($msg, $color = 'Cyan') {
    Write-Host "  [*] $msg" -ForegroundColor $color
}
function Write-Ok($msg) {
    Write-Host "  [OK] $msg" -ForegroundColor Green
}
function Write-Warn($msg) {
    Write-Host "  [!] $msg" -ForegroundColor Yellow
}
function Write-Fail($msg) {
    Write-Host "  [X] $msg" -ForegroundColor Red
}

# ----- Locate project root --------------------------------------------------
$projectRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
Set-Location $projectRoot

$apiFile = Join-Path $projectRoot "constants\API.ts"
if (-not (Test-Path $apiFile)) {
    Write-Fail "Could not find constants/API.ts at $apiFile"
    exit 1
}

# ----- Detect current LAN IPv4 ----------------------------------------------
$ip = $null
try {
    $candidates = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
        Where-Object {
            $_.IPAddress -notmatch '^127\.' -and
            $_.IPAddress -notmatch '^169\.254' -and
            $_.PrefixOrigin -in 'Dhcp', 'Manual'
        } |
        Sort-Object -Property InterfaceMetric

    $wifi = $candidates | Where-Object { $_.InterfaceAlias -match 'Wi-?Fi|Wireless' }
    if ($wifi) { $ip = ($wifi | Select-Object -First 1).IPAddress }
    elseif ($candidates) { $ip = ($candidates | Select-Object -First 1).IPAddress }
} catch {
    Write-Fail "Failed to enumerate network adapters: $_"
    exit 1
}

if (-not $ip) {
    Write-Fail "No usable LAN IPv4 found. Are you connected to a network?"
    exit 1
}

Write-Host ""
Write-Host "  Laptop LAN IP:  $ip" -ForegroundColor Cyan
Write-Host ""

# ----- Patch FALLBACK_IP in API.ts ------------------------------------------
$content = Get-Content $apiFile -Raw -Encoding UTF8
$pattern = 'const\s+FALLBACK_IP\s*=\s*"[\d\.]+"'
$replacement = ('const FALLBACK_IP = "{0}"' -f $ip)

$existingMatch = [regex]::Match($content, 'const\s+FALLBACK_IP\s*=\s*"([\d\.]+)"')
if (-not $existingMatch.Success) {
    Write-Fail "Could not find FALLBACK_IP pattern in API.ts"
    exit 1
}

$currentIp = $existingMatch.Groups[1].Value
if ($currentIp -eq $ip) {
    Write-Ok "constants/API.ts already on $ip"
} else {
    $newContent = [regex]::Replace($content, $pattern, $replacement)
    [System.IO.File]::WriteAllText($apiFile, $newContent, (New-Object System.Text.UTF8Encoding $false))
    Write-Ok ("Updated constants/API.ts: {0} -> {1}" -f $currentIp, $ip)
}

# ----- If phone connected via adb, push new Metro URL -----------------------
# NOTE: do NOT use `2>&1` on native commands here. PowerShell 5.1 wraps adb's
# normal "daemon not running; starting now" stderr line into an ErrorRecord,
# which with $ErrorActionPreference = 'Stop' aborts the whole step. We let
# PowerShell handle adb's stderr natively (it just streams to console) and
# parse only stdout.
$prevEAP = $ErrorActionPreference
$ErrorActionPreference = 'Continue'

$adb = Join-Path $env:LOCALAPPDATA "Android\Sdk\platform-tools\adb.exe"
if (Test-Path $adb) {
    # Warm-up: the very first adb invocation after a reboot starts the daemon
    # and prints a startup line on stderr. Do that quietly first, then query.
    & $adb start-server | Out-Null
    Start-Sleep -Milliseconds 800

    $adbOutput = & $adb devices
    $deviceLines = @($adbOutput | Where-Object { $_ -match '\sdevice$' })
    if ($deviceLines.Count -eq 0) {
        # One more try after the daemon's had a moment
        Start-Sleep -Milliseconds 1200
        $adbOutput = & $adb devices
        $deviceLines = @($adbOutput | Where-Object { $_ -match '\sdevice$' })
    }

    if ($deviceLines.Count -gt 0) {
        $deviceIds = $deviceLines | ForEach-Object { ($_ -split '\s+')[0] }
        Write-Ok ("Found adb device(s): {0}" -f ($deviceIds -join ', '))
        $url = ('weatherapp://expo-development-client/?url=http%3A%2F%2F{0}%3A8081' -f $ip)
        & $adb shell am start -a android.intent.action.VIEW -d $url | Out-Null
        Write-Ok ("Pushed new Metro URL to phone: http://{0}:8081" -f $ip)
    } else {
        Write-Warn "No phone detected via USB."
        Write-Warn "If the phone IS plugged in, unlock it and accept any 'Allow USB debugging' dialog,"
        Write-Warn "then re-run 'npm run dev'."
    }
} else {
    Write-Warn ("adb not found at {0} (skipping auto-push)" -f $adb)
}

$ErrorActionPreference = $prevEAP

Write-Host ""

# ----- Start Metro ----------------------------------------------------------
if ($NoMetro) {
    Write-Warn "-NoMetro flag set; not starting Metro."
    Write-Step "To start manually: npx expo start --dev-client --host lan"
    exit 0
}

Write-Step ("Starting Metro on http://{0}:8081 ..." -f $ip)
Write-Host ""

# Hand control over to expo (so Ctrl+C works as expected)
& npx expo start --dev-client --host lan
