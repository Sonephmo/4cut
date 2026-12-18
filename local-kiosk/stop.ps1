$ErrorActionPreference = 'Stop'
$pidFile = Join-Path $PSScriptRoot 'data\server.pid'
if (-not (Test-Path -LiteralPath $pidFile)) { Write-Output '실행 중인 로컬 프로그램 기록이 없습니다.'; exit 0 }
$serverId = [int]([IO.File]::ReadAllText($pidFile))
$serverScript = Join-Path $PSScriptRoot 'server.mjs'
$serverProcess = Get-CimInstance Win32_Process -Filter "ProcessId=$serverId"
if (-not $serverProcess) { Write-Output '이미 종료되었습니다.'; exit 0 }
if ($serverProcess.Name -ne 'node.exe' -or -not $serverProcess.CommandLine.Contains($serverScript)) { throw '저장된 프로세스가 이 폴더의 해솔네컷 서버와 일치하지 않습니다.' }
$health = Invoke-RestMethod -Uri 'http://127.0.0.1:8787/api/health' -TimeoutSec 3
if ($health.busy.camera -or $health.busy.printing -or $health.busy.ai) { throw '촬영, AI 변환 또는 인쇄 중입니다. 작업 완료 후 종료해주세요.' }
$bootstrap = Invoke-RestMethod -Uri 'http://127.0.0.1:8787/api/bootstrap' -TimeoutSec 3
$headers = @{ 'X-Kiosk-Token' = $bootstrap.token }
$operatorPin = $env:KIOSK_OPERATOR_PIN
if ([string]::IsNullOrWhiteSpace($operatorPin)) {
  $pinFile = Join-Path $PSScriptRoot 'operator-pin.txt'
  if (-not (Test-Path -LiteralPath $pinFile -PathType Leaf)) {
    throw '실행할 때 사용한 operator-pin.txt 또는 KIOSK_OPERATOR_PIN을 확인해주세요.'
  }
  $operatorPin = [IO.File]::ReadAllText($pinFile)
}
$operatorPin = $operatorPin.Trim()
if (-not $operatorPin -or $operatorPin -match '[\r\n]') {
  throw '운영자 PIN은 한 줄로 설정해주세요.'
}
$login = Invoke-RestMethod -Uri 'http://127.0.0.1:8787/api/operator/login' -Method Post -Headers $headers -ContentType 'application/json; charset=utf-8' -Body (@{ pin = $operatorPin } | ConvertTo-Json) -TimeoutSec 3
$headers['X-Operator-Token'] = $login.operatorToken
$null = Invoke-RestMethod -Uri 'http://127.0.0.1:8787/api/operator/shutdown' -Method Post -Headers $headers -ContentType 'application/json' -Body '{}' -TimeoutSec 15
$remaining = Get-Process -Id $serverId -ErrorAction SilentlyContinue
if ($remaining -and -not $remaining.WaitForExit(15000)) { throw '정상 종료를 기다리는 중입니다. 촬영·인쇄 상태를 확인해주세요.' }
Write-Output '해솔네컷 로컬 프로그램을 종료했습니다.'
