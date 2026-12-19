$ErrorActionPreference = 'Stop'
$ProjectRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
Set-Location $ProjectRoot

if (-not (Get-Command py -ErrorAction SilentlyContinue)) {
    throw 'Python launcher (py) was not found. Install Python 3.10+ first.'
}

py -m pip install -r developer/requirements-e2e.txt
py -m playwright install msedge
py developer/scripts/e2e-extension.py --browser edge
