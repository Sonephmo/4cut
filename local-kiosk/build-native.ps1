$ErrorActionPreference = 'Stop'
$kioskRoot = $PSScriptRoot
$compiler = Join-Path $kioskRoot 'vendor\zig\zig-x86_64-windows-0.14.1\zig.exe'
$sdkRoot = Join-Path $kioskRoot 'vendor\simple-cli'
$runtime = Join-Path $kioskRoot 'runtime'
if (-not (Test-Path -LiteralPath $compiler)) { throw '휴대용 Zig 컴파일러가 없습니다. local-kiosk/vendor/zig 폴더를 확인하세요.' }
if (-not (Test-Path -LiteralPath (Join-Path $sdkRoot 'app\CRSDK\CameraRemote_SDK.h'))) { throw '소니 SDK가 없습니다. vendor/simple-cli 폴더를 확인하세요.' }
New-Item -ItemType Directory -Path $runtime -Force | Out-Null
$env:ZIG_LOCAL_CACHE_DIR = Join-Path $kioskRoot 'vendor\zig-cache'
$env:ZIG_GLOBAL_CACHE_DIR = Join-Path $kioskRoot 'vendor\zig-cache-global'
& $compiler dlltool -m i386:x86-64 -d (Join-Path $kioskRoot 'native\kernel32.def') -l (Join-Path $runtime 'kernel32.lib')
if ($LASTEXITCODE -ne 0) { throw 'kernel32 import library 생성 실패' }
& $compiler cc -target x86_64-windows-msvc -nostdlib -nostdinc -c (Join-Path $kioskRoot 'native\sony-bridge.cpp') -o (Join-Path $runtime 'sony-bridge.obj') '-std=c++17' '-O2' '-fno-exceptions' '-fno-rtti' '-fno-stack-protector' '-fno-builtin' '-DUNICODE' '-D_UNICODE' '-DWIN32' '-I' (Join-Path $kioskRoot 'native\include') '-I' (Join-Path $sdkRoot 'app\CRSDK')
if ($LASTEXITCODE -ne 0) { throw 'Sony bridge 컴파일 실패' }
& $compiler cc -target x86_64-windows-msvc -nostdlib -c (Join-Path $kioskRoot 'native\chkstk.S') -o (Join-Path $runtime 'chkstk.obj')
if ($LASTEXITCODE -ne 0) { throw 'Stack probe 컴파일 실패' }
& $compiler lld-link '/entry:mainCRTStartup' '/subsystem:console' '/nodefaultlib' '/machine:x64' (Join-Path $runtime 'sony-bridge.obj') (Join-Path $runtime 'chkstk.obj') (Join-Path $runtime 'kernel32.lib') (Join-Path $sdkRoot 'external\crsdk\Cr_Core.lib') ('/out:' + (Join-Path $runtime 'sony-bridge.exe'))
if ($LASTEXITCODE -ne 0) { throw 'Sony bridge 링크 실패' }
Copy-Item -Path (Join-Path $sdkRoot 'external\crsdk\*') -Destination $runtime -Recurse -Force
Write-Output 'Sony α7 IV bridge 빌드 완료'
