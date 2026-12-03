[CmdletBinding()]
param(
    [switch]$IncludeBuildCaches,
    [switch]$IncludeInstallers
)

$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent $PSScriptRoot
$keepCache = @('runtime', 'python', 'uv')

$freedBytes = [int64]0
function Remove-SafeTarget {
    param([string]$TargetPath)
    if (-not (Test-Path -LiteralPath $TargetPath)) { return }
    $size = 0L
    if (Test-Path -LiteralPath $TargetPath -PathType Container) {
        $size = (Get-ChildItem -LiteralPath $TargetPath -Recurse -File -Force -ErrorAction SilentlyContinue | Measure-Object Length -Sum).Sum
    } else {
        $size = (Get-Item -LiteralPath $TargetPath -Force).Length
    }
    Remove-Item -LiteralPath $TargetPath -Recurse -Force -ErrorAction SilentlyContinue
    if (-not (Test-Path -LiteralPath $TargetPath)) {
        $script:freedBytes += $size
        Write-Host ("Removed: " + $TargetPath.Replace($root + '\', '') + " (" + [math]::Round($size / 1MB, 1) + " MB)")
    }
}

# 1. Remove orphaned preview/smoke/pytest scratch entries under .cache/
$cacheRoot = Join-Path $root '.cache'
if (Test-Path -LiteralPath $cacheRoot) {
    Get-ChildItem -LiteralPath $cacheRoot -Force | Where-Object { $keepCache -notcontains $_.Name } | ForEach-Object {
        Remove-SafeTarget $_.FullName
    }
    foreach ($temp in @('runtime\mysql-test-data', 'runtime\node24', 'runtime\expo58.tgz')) {
        Remove-SafeTarget (Join-Path $cacheRoot $temp)
    }
    Get-ChildItem -LiteralPath (Join-Path $cacheRoot 'runtime\android') -Filter 'native-gradle-*-attempt.log' -ErrorAction SilentlyContinue | ForEach-Object {
        Remove-SafeTarget $_.FullName
    }
}

# 2. Optional deeper build caches (.next, .expo, Android native build artifacts)
if ($IncludeBuildCaches) {
    foreach ($buildDir in @(
        'apps\admin-web\.next',
        'apps\mobile\.expo',
        'apps\mobile\android\.gradle',
        'apps\mobile\android\app\build',
        'apps\mobile\android\app\.cxx',
        'apps\mobile\modules\medicine-capture\android\build'
    )) {
        Remove-SafeTarget (Join-Path $root $buildDir)
    }
}

# 3. Optional already-extracted installer archives in .cache/runtime
if ($IncludeInstallers) {
    foreach ($zip in @(
        '.cache\runtime\mysql.zip',
        '.cache\runtime\redis-8.12.0.zip',
        '.cache\runtime\mailpit-1.34.0.zip',
        '.cache\runtime\node-v24.22.3-win-x64.zip',
        '.cache\runtime\age.zip',
        '.cache\runtime\android\temurin-jdk21.zip',
        '.cache\runtime\android\temurin-jre21.zip',
        '.cache\runtime\android\commandlinetools.zip'
    )) {
        Remove-SafeTarget (Join-Path $root $zip)
    }
}

Write-Host ("Total freed: " + [math]::Round($freedBytes / 1MB, 1) + " MB")
