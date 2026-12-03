[CmdletBinding()]
param(
    [string]$AvdName = 'SmartERP_API36',
    [switch]$UsbPhoneOnly,
    [switch]$SkipBackend,
    [switch]$Standalone,
    [switch]$Rebuild
)

$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$runtimeRoot = Join-Path $repo '.cache\runtime'
$androidRuntime = Join-Path $runtimeRoot 'android'
$nodeDir = Join-Path $runtimeRoot 'node-v24.22.3-win-x64'
$jdkDir = Join-Path $androidRuntime 'java\jdk-21.0.13.1+2'
$sdkDir = Join-Path $androidRuntime 'sdk'
$adb = Join-Path $sdkDir 'platform-tools\adb.exe'
$emulator = Join-Path $sdkDir 'emulator\emulator.exe'
$expoGoApk = Join-Path $androidRuntime 'expo-go-58.0.6.apk'
$mobileDir = Join-Path $repo 'apps\mobile'

if (Test-Path -LiteralPath $nodeDir) {
    $env:Path = "$nodeDir;$env:Path"
}
if (Test-Path -LiteralPath $jdkDir) {
    $env:JAVA_HOME = $jdkDir
    $env:Path = "$jdkDir\bin;$env:Path"
}
$env:ANDROID_HOME = $sdkDir
$env:ANDROID_SDK_ROOT = $sdkDir
$env:ANDROID_USER_HOME = Join-Path $androidRuntime 'user'
$env:ANDROID_AVD_HOME = Join-Path $androidRuntime 'avd'
$gradleHome = Join-Path $androidRuntime 'gradle'
if (Test-Path -LiteralPath $gradleHome) {
    $env:GRADLE_USER_HOME = $gradleHome
}
$env:EXPO_NO_TELEMETRY = '1'
$env:EXPO_OFFLINE = '1'

function Test-BackendReady {
    try {
        $resp = Invoke-WebRequest -Uri 'http://127.0.0.1:8000/health/ready' -UseBasicParsing -TimeoutSec 2
        return $resp.StatusCode -eq 200
    } catch {
        return $false
    }
}

# 1. Start local backend stack (MySQL, Redis, Mailpit, FastAPI, Celery, Admin Web) if not already running
if (-not $SkipBackend -and -not (Test-BackendReady)) {
    Write-Host '[1/4] Starting local ERP backend stack in a new terminal window...'
    $startLocal = Join-Path $PSScriptRoot 'start-local.ps1'
    Start-Process -FilePath 'powershell.exe' -ArgumentList @(
        '-NoProfile', '-ExecutionPolicy', 'RemoteSigned', '-NoExit', '-File', $startLocal
    ) -WorkingDirectory $repo | Out-Null

    $deadline = (Get-Date).AddMinutes(4)
    while (-not (Test-BackendReady)) {
        if ((Get-Date) -gt $deadline) {
            throw 'Backend did not become ready on http://127.0.0.1:8000/health/ready within 4 minutes.'
        }
        Start-Sleep -Seconds 2
    }
}
Write-Host '[1/4] Backend ready at http://127.0.0.1:8000 (OTP Inbox: http://127.0.0.1:8025)'

# 2. Ensure Android emulator or USB phone is attached
function Get-OnlineDevice {
    $lines = & $adb devices | Select-Object -Skip 1
    foreach ($line in $lines) {
        if ($line -match '^([^\s]+)\s+device$') {
            return $Matches[1]
        }
    }
    return $null
}

& $adb start-server | Out-Null
$serial = Get-OnlineDevice
if (-not $serial) {
    if ($UsbPhoneOnly) {
        throw 'No USB Android phone detected in "adb devices". Enable USB debugging and authorize the prompt.'
    }
    if (-not (Test-Path -LiteralPath $emulator)) {
        throw "Emulator binary not found at $emulator"
    }
    Write-Host "[2/4] Booting Android emulator ($AvdName)..."
    Start-Process -FilePath $emulator -ArgumentList @('-avd', $AvdName, '-no-metrics') -WorkingDirectory $repo | Out-Null
    & $adb wait-for-device | Out-Null
    $serial = Get-OnlineDevice
}
if (-not $serial) {
    throw 'Android device connected but did not enter ready state.'
}

$bootDeadline = (Get-Date).AddMinutes(3)
while ($true) {
    $booted = (& $adb -s $serial shell getprop sys.boot_completed 2>$null | Out-String).Trim()
    if ($booted -eq '1') { break }
    if ((Get-Date) -gt $bootDeadline) {
        throw "Device $serial did not finish Android boot in time."
    }
    Start-Sleep -Seconds 2
}
Write-Host "[2/4] Android target ready: $serial"

# 3. Forward API (8000) port over ADB reverse so emulator & physical USB phones work identically
& $adb -s $serial reverse tcp:8000 tcp:8000 | Out-Null

if ($Standalone) {
    $apkPath = Join-Path $mobileDir 'android\app\build\outputs\apk\release\app-release.apk'
    $env:EXPO_PUBLIC_LOCAL_ANDROID = '1'
    $env:EXPO_PUBLIC_API_URL = if ($UsbPhoneOnly) { 'http://127.0.0.1:8000' } else { 'http://10.0.2.2:8000' }

    if (-not $env:EXPO_PUBLIC_RAZORPAY_KEY_ID) {
        foreach ($envCandidate in @((Join-Path $mobileDir '.env.local'), (Join-Path $repo '.env'))) {
            if (Test-Path -LiteralPath $envCandidate) {
                $match = Get-Content -LiteralPath $envCandidate | Where-Object { $_ -match '^\s*(EXPO_PUBLIC_)?RAZORPAY_KEY_ID=(.+)$' } | Select-Object -First 1
                if ($match -match '=(.+)$') {
                    $env:EXPO_PUBLIC_RAZORPAY_KEY_ID = $Matches[1].Trim()
                    break
                }
            }
        }
    }

    if ($Rebuild -or -not (Test-Path -LiteralPath $apkPath)) {
        $targetAbi = (& $adb -s $serial shell getprop ro.product.cpu.abi 2>$null | Out-String).Trim()
        if (-not $targetAbi) {
            $targetAbi = if ($UsbPhoneOnly) { 'arm64-v8a' } else { 'x86_64' }
        }
        Write-Host "[3/4] Building standalone Android Release APK (ABI: $targetAbi, API: $($env:EXPO_PUBLIC_API_URL), no Expo)..."
        $gradleCacheDir = Join-Path $androidRuntime 'gradle'
        New-Item -ItemType Directory -Force -Path $gradleCacheDir | Out-Null

        # Map repo root & android runtime to short drive letters so CMake/Ninja stay well under 260 chars
        function Mount-ShortDrive([string]$TargetDir) {
            foreach ($letter in @('R','M','G','H','I','J','K','L','N','O','P','Q','S','T','U','V','W','X','Y','Z')) {
                if (-not (Test-Path "${letter}:\")) {
                    & subst "${letter}:" $TargetDir 2>$null | Out-Null
                    if ($LASTEXITCODE -eq 0) { return "${letter}:" }
                }
            }
            return $null
        }

        $repoDrive = Mount-ShortDrive $repo
        $runtimeDrive = Mount-ShortDrive $androidRuntime
        $buildAndroidDir = if ($repoDrive) { "$repoDrive\apps\mobile\android" } else { Join-Path $mobileDir 'android' }
        $gradlew = Join-Path $buildAndroidDir 'gradlew.bat'
        $shortGradleHome = if ($runtimeDrive) { "$runtimeDrive\gradle" } else { $gradleCacheDir }
        $prevGradleHome = $env:GRADLE_USER_HOME
        $env:GRADLE_USER_HOME = $shortGradleHome

        # Remove stale .cxx configure caches that contain unshortened OneDrive paths
        foreach ($staleCxx in @(
            (Join-Path $mobileDir 'android\app\.cxx'),
            (Join-Path $mobileDir 'node_modules\react-native-screens\android\.cxx'),
            (Join-Path $mobileDir 'node_modules\react-native-safe-area-context\android\.cxx'),
            (Join-Path $mobileDir 'node_modules\react-native-svg\android\.cxx'),
            (Join-Path $mobileDir 'node_modules\expo-modules-core\android\.cxx')
        )) {
            if (Test-Path -LiteralPath $staleCxx) {
                Remove-Item -Recurse -Force $staleCxx -ErrorAction SilentlyContinue
            }
        }

        Push-Location $buildAndroidDir
        try {
            & $gradlew ':app:assembleRelease' '--no-daemon' '--max-workers=4' "-g" $shortGradleHome "-PreactNativeArchitectures=$targetAbi" '-x' ':app:lintVitalRelease'
            if ($LASTEXITCODE -ne 0) {
                throw "Gradle assembleRelease failed ($LASTEXITCODE)."
            }
        } finally {
            Pop-Location
            $env:GRADLE_USER_HOME = $prevGradleHome
            if ($runtimeDrive) { & subst $runtimeDrive /d 2>$null | Out-Null }
            if ($repoDrive) { & subst $repoDrive /d 2>$null | Out-Null }
        }
    }

    Write-Host "[3/4] Installing standalone APK (in.smartmedical.erp) on $serial..."
    & $adb -s $serial install -r $apkPath
    if ($LASTEXITCODE -ne 0) {
        throw 'Failed to install standalone APK.'
    }

    Write-Host "[4/4] Launching My ERP standalone app on $serial (without Expo)..."
    & $adb -s $serial shell am start -W -n 'in.smartmedical.erp/.MainActivity'
    if ($LASTEXITCODE -ne 0) {
        throw 'Failed to launch in.smartmedical.erp/.MainActivity.'
    }
    Write-Host "Standalone app running on $serial -> API $($env:EXPO_PUBLIC_API_URL) (No Expo required)."
    exit 0
}

# 4. Expo Go mode (Metro bundler on 8081)
& $adb -s $serial reverse tcp:8081 tcp:8081 | Out-Null

$installedExpoGo = (& $adb -s $serial shell pm list packages host.exp.exponent 2>$null | Out-String).Trim()
if (-not $installedExpoGo) {
    if (-not (Test-Path -LiteralPath $expoGoApk)) {
        throw "Expo Go APK missing at $expoGoApk"
    }
    Write-Host '[3/4] Installing Expo Go 58.0.6 on target device...'
    & $adb -s $serial install -r $expoGoApk
    if ($LASTEXITCODE -ne 0) {
        throw 'Failed to install Expo Go APK.'
    }
}
Write-Host '[3/4] ADB port reverse active (8000 & 8081) and Expo Go ready.'

# Launch Expo Metro bundler + open app on Android target
$env:EXPO_PUBLIC_API_URL = 'http://localhost:8000'
Write-Host '[4/4] Starting Expo Metro bundler (press Ctrl+C to stop Metro)...'
Push-Location $mobileDir
try {
    & npm.cmd start -- --android --localhost
    exit $LASTEXITCODE
} finally {
    Pop-Location
}
