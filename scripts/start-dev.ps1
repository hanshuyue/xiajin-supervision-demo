param([switch]$Lan)
$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$viteEntry = Join-Path $projectRoot 'node_modules/vite/bin/vite.js'
$projectUrl = 'http://127.0.0.1:5186/'
$bindAddress = if ($Lan) { '0.0.0.0' } else { '127.0.0.1' }
function Show-ProjectUrls {
    Write-Host "Local: ${projectUrl}#/cockpit"
    if ($Lan) {
        Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' -and $_.AddressState -eq 'Preferred' } | ForEach-Object { Write-Host "LAN ($($_.InterfaceAlias)): http://$($_.IPAddress):5186/#/cockpit" }
    }
}

function Test-ProjectResponse {
    try {
        $response = Invoke-WebRequest -Uri $projectUrl -UseBasicParsing -TimeoutSec 3 -Proxy $null
        return $response.StatusCode -eq 200 -and $response.Content.Contains('/@vite/client') -and $response.Content.Contains('/src/main.ts')
    } catch { return $false }
}

if (Test-ProjectResponse) {
    $listeners = @(Get-NetTCPConnection -LocalPort 5186 -State Listen -ErrorAction SilentlyContinue)
    if (-not $Lan -or ($listeners | Where-Object { $_.LocalAddress -in @('0.0.0.0', '::') })) {
        Show-ProjectUrls
        exit 0
    }
    # Restart only a verified Vite process belonging to this project.
    foreach ($listener in $listeners) {
        $previewProcess = Get-CimInstance Win32_Process -Filter "ProcessId = $($listener.OwningProcess)"
        if (-not $previewProcess -or $previewProcess.CommandLine -notlike "*$projectRoot*" -or $previewProcess.CommandLine -notlike '*vite*') { throw 'Cannot restart an unrelated process on port 5186.' }
        Stop-Process -Id $listener.OwningProcess -ErrorAction Stop
    }
}
if (Get-NetTCPConnection -LocalPort 5186 -State Listen -ErrorAction SilentlyContinue) {
    throw 'Port 5186 is occupied by another service. No process was stopped.'
}
if (-not (Test-Path -LiteralPath $viteEntry)) {
    throw 'Dependencies missing. Run npm install first.'
}
$logDirectory = Join-Path $projectRoot 'output'
New-Item -ItemType Directory -Path $logDirectory -Force | Out-Null
$outputLog = Join-Path $logDirectory 'dev-server.log'
$errorLog = Join-Path $logDirectory 'dev-server-error.log'
$nodeExecutable = (Get-Command node.exe -ErrorAction Stop).Source
$serverProcess = Start-Process -FilePath $nodeExecutable -ArgumentList @("`"$viteEntry`"", '--host', $bindAddress) -WorkingDirectory $projectRoot -WindowStyle Hidden -RedirectStandardOutput $outputLog -RedirectStandardError $errorLog -PassThru
for ($attempt = 0; $attempt -lt 20; $attempt++) {
    if (Test-ProjectResponse) {
        Write-Host "Project started: ${projectUrl}#/cockpit (PID $($serverProcess.Id))"
        Show-ProjectUrls
        Write-Host "Logs: $outputLog"
        exit 0
    }
    $serverProcess.Refresh()
    if ($serverProcess.HasExited) {
        throw "Startup failed. Check $errorLog and $outputLog"
    }
    Start-Sleep -Milliseconds 500
}
throw "Startup response timed out. Check $errorLog and $outputLog"
