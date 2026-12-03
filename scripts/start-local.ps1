[CmdletBinding(DefaultParameterSetName = 'Start')]
param(
    [Parameter(Mandatory = $true, ParameterSetName = 'Stop')]
    [switch]$Stop,
    [Parameter(Mandatory = $true, ParameterSetName = 'Admin')]
    [string]$AdminEmail
)

$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$erpPython = Join-Path $repo '.venv/Scripts/python.exe'
$erpRequirements = Join-Path $repo 'backend/requirements.txt'
if (-not $env:UV_CACHE_DIR) {
    $env:UV_CACHE_DIR = Join-Path $repo '.cache/uv'
}

if (-not (Test-Path -LiteralPath $erpPython -PathType Leaf)) {
    if ($Stop -or $AdminEmail) {
        throw 'Run start-local.ps1 once to prepare the local ERP environment.'
    }

    $uv = Get-Command uv -ErrorAction SilentlyContinue
    if ($uv) {
        & $uv.Source venv --python 3.12 (Join-Path $repo '.venv')
    } else {
        & py -3.12 -m venv (Join-Path $repo '.venv')
    }
    if ($LASTEXITCODE -ne 0) {
        throw 'Install Python 3.12 or uv, then rerun the launcher.'
    }
}

# Install runtime dependencies when the requirements change.
if (-not ($Stop -or $AdminEmail)) {
    $stamp = Join-Path $repo '.venv/erp-runtime.sha256'
    $requirementsHash = (Get-FileHash -LiteralPath $erpRequirements -Algorithm SHA256).Hash
    if (-not (Test-Path -LiteralPath $stamp) -or (Get-Content -LiteralPath $stamp -Raw).Trim() -ne $requirementsHash) {
        $uv = Get-Command uv -ErrorAction SilentlyContinue
        if ($uv) {
            & $uv.Source pip install --python $erpPython -r $erpRequirements
        } else {
            & $erpPython -m pip install -r $erpRequirements
        }
        if ($LASTEXITCODE -ne 0) {
            throw 'Python dependencies could not be installed.'
        }
        Set-Content -LiteralPath $stamp -Value $requirementsHash -Encoding Ascii
    }
}

$launcher = Join-Path $PSScriptRoot 'local_erp.py'
if ($Stop) {
    & $erpPython $launcher stop
} elseif ($AdminEmail) {
    & $erpPython $launcher assign-admin $AdminEmail
} else {
    & $erpPython $launcher start
}
exit $LASTEXITCODE
