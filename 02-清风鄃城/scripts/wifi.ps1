param([switch]$Stop,[switch]$Build)
$ErrorActionPreference='Stop'
$root=Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $root
$scriptFile=Join-Path $PSScriptRoot 'serve-wifi.mjs'
$servers=Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -and $_.CommandLine.Contains($scriptFile) }
if ($Stop) {
  foreach ($server in $servers) { Stop-Process -Id $server.ProcessId }
  exit 0
}
$ip=Get-NetIPAddress -InterfaceAlias WLAN -AddressFamily IPv4 -AddressState Preferred | Where-Object { $_.IPAddress -match '^(192\.168\.|10\.|172\.(1[6-9]|2[0-9]|3[01])\.)' } | Select-Object -First 1 -ExpandProperty IPAddress
if (!$ip) {throw 'Connect WLAN to a private IPv4 network first.'}
if ($Build -or !(Test-Path 'dist-lan/index.html')) {
  & node.exe node_modules/vite/bin/vite.js build --mode lan
  if ($LASTEXITCODE) {throw 'Build failed'}
}
if (!($servers | Where-Object { $_.CommandLine.EndsWith(" $ip") })) {
  New-Item -ItemType Directory -Path output -Force | Out-Null
  Start-Process -FilePath (Get-Command node.exe).Source -WorkingDirectory $root -WindowStyle Hidden -ArgumentList @('"' + $scriptFile + '" ' + $ip) -RedirectStandardOutput 'output/wifi.log' -RedirectStandardError 'output/wifi-error.log'
  Start-Sleep -Seconds 1
}
$url="http://"+$ip+":5191/"
$test=& curl.exe --noproxy '*' -fsS --max-time 5 $url
if ($LASTEXITCODE -or !($test -match 'assets/index-')) {throw 'Start failed. Check output/wifi-error.log'}
Write-Host "LAN: ${url}#/cockpit"
