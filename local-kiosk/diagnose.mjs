import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SonyCamera } from './camera.mjs';
const here=path.dirname(fileURLToPath(import.meta.url));
const camera=new SonyCamera(path.join(here,'runtime','sony-bridge.exe'));
console.log('해솔네컷 로컬 장비 검사 · 촬영 및 인쇄 명령은 보내지 않습니다.');
console.log(`Node ${process.version} / ${process.platform} / ${process.arch}`);
for(const name of ['sony-bridge.exe','Cr_Core.dll','CrAdapter/Cr_PTP_USB.dll']) {
  try { const file=path.join(here,'runtime',name); await fs.access(file); console.log(`OK ${name}`); }
  catch { console.log(`MISSING ${name}`); process.exitCode=1; }
}
try { console.log('카메라 연결:',await camera.connect()); }
catch(error) { console.error('카메라 연결 실패:',error.message); console.error('카메라 PC Remote 모드, Sony 드라이버, 다른 카메라 앱 점유 여부와 Windows 앱 제어 정책을 확인하세요.'); process.exitCode=1; }
finally { await camera.close(); }
