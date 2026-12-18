param([switch]$NoBrowser)
$ErrorActionPreference = 'Stop'
$applicationRoot = Split-Path -Parent $PSScriptRoot
$bundledNode = Join-Path $PSScriptRoot 'runtime\node.exe'
$nodePath = if (Test-Path -LiteralPath $bundledNode) { $bundledNode } else { (Get-Command node -ErrorAction Stop).Source }
$address = 'http://127.0.0.1:8787'
if (-not (Test-Path -LiteralPath (Join-Path $applicationRoot 'dist-kiosk\index.html'))) { throw '웹앱 빌드가 없습니다. 개발 PC에서 npm run build:local 을 실행해주세요.' }
$alreadyRunning = $false
try {
  $health = Invoke-RestMethod -Uri ($address + '/api/health') -TimeoutSec 2
  $alreadyRunning = ($health.mode -eq 'local')
} catch { }
if (-not $alreadyRunning) {
  $logFolder = Join-Path $PSScriptRoot 'data\logs'
  New-Item -ItemType Directory -Path $logFolder -Force | Out-Null
  $serverScript = Join-Path $PSScriptRoot 'server.mjs'
  $serverProcess = Start-Process -FilePath $nodePath -ArgumentList @(('"' + $serverScript + '"')) -WorkingDirectory $applicationRoot -WindowStyle Hidden -RedirectStandardOutput (Join-Path $logFolder 'server.log') -RedirectStandardError (Join-Path $logFolder 'server-error.log') -PassThru
  [IO.File]::WriteAllText((Join-Path $PSScriptRoot 'data\server.pid'),[string]$serverProcess.Id)
  for ($attempt=0; $attempt -lt 30; $attempt++) {
    Start-Sleep -Milliseconds 200
    try { $health = Invoke-RestMethod -Uri ($address + '/api/health') -TimeoutSec 1; if ($health.mode -eq 'local') { $alreadyRunning = $true; break } } catch { }
  }
  if (-not $alreadyRunning) { throw "로컬 프로그램이 시작되지 않았습니다. 로그 확인: $logFolder" }
}
if ($NoBrowser) { Write-Output $address; return }
$browsers = @(
  (Join-Path ${env:ProgramFiles} 'Google\Chrome\Application\chrome.exe'),
  (Join-Path ${env:ProgramFiles(x86)} 'Microsoft\Edge\Application\msedge.exe'),
  (Join-Path ${env:ProgramFiles} 'Microsoft\Edge\Application\msedge.exe')
)
$browser = $browsers | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
if ($browser) { Start-Process -FilePath $browser -ArgumentList @(('--app=' + $address),'--no-first-run') }
else { Start-Process $address }
