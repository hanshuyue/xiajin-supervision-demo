$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$crawlerRoot = Join-Path $projectRoot '.tools/MediaCrawler'
Get-Command git, uv -ErrorAction Stop | Out-Null
if (-not (Test-Path -LiteralPath (Join-Path $crawlerRoot 'main.py'))) {
    New-Item -ItemType Directory -Path (Split-Path -Parent $crawlerRoot) -Force | Out-Null
    git clone --depth 1 https://github.com/NanmiCoder/MediaCrawler.git $crawlerRoot
    if ($LASTEXITCODE -ne 0) {
        throw 'MediaCrawler download failed. Check the Git proxy/network, or extract the official source archive into .tools/MediaCrawler and run this script again.'
    }
}
Write-Host 'MediaCrawler is separately licensed for non-commercial learning/research.'
Write-Host "License: $crawlerRoot/LICENSE. Obtain suitable written authorization before customer delivery."
Push-Location $crawlerRoot
try {
    uv sync --python 3.11
    if ($LASTEXITCODE -ne 0) { throw 'Python environment installation failed.' }
    $env:PLAYWRIGHT_BROWSERS_PATH = Join-Path $projectRoot '.tools/playwright-browsers'
    uv run playwright install chromium
    if ($LASTEXITCODE -ne 0) { throw 'Chromium installation failed.' }
    if (Test-Path -LiteralPath '.git') { git rev-parse HEAD }
    Write-Host 'Collector ready. Restart the app dev server, then open opinion/collection.'
} finally { Pop-Location }
