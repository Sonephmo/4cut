// Explicit QA entry point only. Production server.mjs has no fake-camera option.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LocalAi } from '../ai.mjs';
import { createKioskServer } from '../server.mjs';
const here=path.dirname(fileURLToPath(import.meta.url));
const fixture=path.join(here,'fixture.jpg');
const camera={
  status:()=>({connected:true,model:'QA TEST CAMERA · 실제 장비 아님'}),
  connect:async()=>({connected:true,model:'QA TEST CAMERA'}),
  async capture(directory){ await fs.copyFile(fixture,path.join(directory,'original.JPG')); return {file:'original.JPG'}; },
  async liveview(file){ await fs.copyFile(fixture,file); },
  close(){},
};
const dataDir=path.join(here,'..','test-output','browser');
const booth=await createKioskServer({
  previewPage: path.join(here, 'layouts.html'),
  studioUrl: process.env.SELF_PREVIEW_STUDIO_URL,
  dataDir, camera, skipPrint:true, ai: new LocalAi(dataDir, { adapter: null }),
  printImage:async()=>{},listPrinters:async()=>[{name:'QA TEST PRINTER',isDefault:false}],
});
booth.server.listen(8790,'127.0.0.1',()=>console.log('QA ONLY http://127.0.0.1:8790 · 촬영 및 실제 인쇄 없음'));
