$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$packageRoot = Join-Path $projectRoot ('release\haesol-local-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
if (Test-Path -LiteralPath $packageRoot) { throw '패키지 대상 폴더가 이미 있습니다.' }
if (-not (Test-Path -LiteralPath (Join-Path $projectRoot 'dist-kiosk\index.html'))) { throw '먼저 npm run build:local 을 실행하세요.' }
if (-not (Test-Path -LiteralPath (Join-Path $PSScriptRoot 'runtime\sony-bridge.exe'))) { throw '먼저 npm run build:camera 를 실행하세요.' }
New-Item -ItemType Directory -Path (Join-Path $packageRoot 'local-kiosk\runtime') -Force | Out-Null
Copy-Item -LiteralPath (Join-Path $projectRoot 'dist-kiosk') -Destination $packageRoot -Recurse
foreach ($name in @('server.mjs','self-frames.mjs','self-api.mjs','self-naver.mjs','self-photo.mjs','self-ai.mjs','booth-prompts.mjs','PNGJS-LICENSE.txt','camera.mjs','store.mjs','ai.mjs','fal-runtime.bundle.mjs','FAL-CLIENT-LICENSE.txt','config.example.json','windows-print.ps1','launch.ps1','stop.ps1','README.md','test-print.png','diagnose.mjs','SONY-SDK-LICENSE.html')) {
  Copy-Item -LiteralPath (Join-Path $PSScriptRoot $name) -Destination (Join-Path $packageRoot 'local-kiosk')
}
Copy-Item -LiteralPath (Join-Path $projectRoot '해솔네컷-로컬실행.cmd') -Destination $packageRoot
Copy-Item -LiteralPath (Join-Path $projectRoot '해솔네컷-로컬종료.cmd') -Destination $packageRoot
Get-ChildItem -LiteralPath (Join-Path $PSScriptRoot 'docs') -Filter '00*.md' -File | Copy-Item -Destination $packageRoot
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'runtime\sony-bridge.exe') -Destination (Join-Path $packageRoot 'local-kiosk\runtime')
Get-ChildItem -LiteralPath (Join-Path $PSScriptRoot 'runtime') -Filter '*.dll' -File | Copy-Item -Destination (Join-Path $packageRoot 'local-kiosk\runtime')
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'runtime\CrAdapter') -Destination (Join-Path $packageRoot 'local-kiosk\runtime') -Recurse
Copy-Item -LiteralPath (Get-Command node).Source -Destination (Join-Path $packageRoot 'local-kiosk\runtime\node.exe')
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'vendor\sony-driver') -Destination (Join-Path $packageRoot 'local-kiosk\sony-driver') -Recurse
foreach ($name in @('Camera_Remote_SDK_Readme_v2.02.00.pdf','RemoteSampleApp_IM_v2.02.00.pdf')) {
  Copy-Item -LiteralPath (Join-Path $PSScriptRoot ('vendor\sony-sdk\' + $name)) -Destination (Join-Path $packageRoot 'local-kiosk')
}
$manifest = Get-ChildItem -LiteralPath $packageRoot -File -Recurse | ForEach-Object {
  [PSCustomObject]@{ file = $_.FullName.Substring($packageRoot.Length + 1); bytes = $_.Length; sha256 = (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash }
}
$manifest | ConvertTo-Json -Depth 3 | Set-Content -LiteralPath (Join-Path $packageRoot 'manifest.json') -Encoding UTF8
Write-Output $packageRoot
