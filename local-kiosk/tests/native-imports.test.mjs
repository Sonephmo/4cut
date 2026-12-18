import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

function pe(buffer) {
  const header=buffer.readUInt32LE(0x3c);
  assert.equal(buffer.toString('ascii',header,header+4),'PE\0\0');
  const optional=header+24;
  assert.equal(buffer.readUInt16LE(optional),0x20b,'Expected an x64 executable');
  const sections=[];
  const sectionStart=optional+buffer.readUInt16LE(header+20);
  for(let i=0;i<buffer.readUInt16LE(header+6);i++) {
    const s=sectionStart+i*40;
    sections.push({address:buffer.readUInt32LE(s+12),size:Math.max(buffer.readUInt32LE(s+8),buffer.readUInt32LE(s+16)),offset:buffer.readUInt32LE(s+20)});
  }
  const offset=(rva)=>{
    const section=sections.find(s=>rva>=s.address&&rva<s.address+s.size);
    if(!section) throw new Error(`Invalid PE RVA ${rva}`);
    return section.offset+rva-section.address;
  };
  const text=(start)=>buffer.toString('ascii',start,buffer.indexOf(0,start));
  return {
    imports(){
      const result=[];
      let cursor=offset(buffer.readUInt32LE(optional+120));
      while(buffer.readUInt32LE(cursor+12)) {
        const library=text(offset(buffer.readUInt32LE(cursor+12)));
        let thunk=offset(buffer.readUInt32LE(cursor)||buffer.readUInt32LE(cursor+16));
        const names=[];
        for(let address;(address=buffer.readBigUInt64LE(thunk));thunk+=8) {
          if(!(address&0x8000000000000000n)) names.push(text(offset(Number(address))+2));
        }
        result.push({library,names}); cursor+=20;
      }
      return result;
    },
    exports(){
      const directory=offset(buffer.readUInt32LE(optional+112));
      const count=buffer.readUInt32LE(directory+24);
      const table=offset(buffer.readUInt32LE(directory+32));
      const names=new Set();
      for(let i=0;i<count;i++) names.add(text(offset(buffer.readUInt32LE(table+i*4))));
      return names;
    },
  };
}

test('native bridge imports match the bundled Sony SDK and Windows exports', async t=>{
  if(process.platform!=='win32') return t.skip('Windows PE dependency verification');
  const runtime=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..','runtime');
  let binary;
  try { binary=await fs.readFile(path.join(runtime,'sony-bridge.exe')); }
  catch(error) { if(error.code==='ENOENT') return t.skip('Build the camera bridge first'); throw error; }
  const imports=pe(binary).imports();
  assert.ok(imports.some(entry=>entry.library.toLowerCase()==='cr_core.dll'));
  for(const entry of imports) {
    const file=entry.library.toLowerCase()==='cr_core.dll' ? path.join(runtime,'Cr_Core.dll') : path.join(process.env.SystemRoot,'System32',entry.library);
    const exports=pe(await fs.readFile(file)).exports();
    for(const name of entry.names) assert.ok(exports.has(name),`${entry.library} does not export ${name}`);
  }
});
