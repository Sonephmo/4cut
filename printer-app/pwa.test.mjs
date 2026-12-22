// Run with node --test pwa.test.mjs. No network, .env or actual printer.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import vm from 'node:vm'

test('remote queue, status, scoped cleanup and recovery',async()=>{
  const source=await readFile(new URL('./pwa.mjs',import.meta.url),'utf8')
  const files=new Set(), images=new Set(), timers=[]
  let row,fail=false
  const db={
    from(table){assert.equal(table,'print_jobs'); return this},
    insert(job){row=job;return this},
    abortSignal(){return {}},
    select(){return this},eq(){return this},
    maybeSingle(){return {data:row}},
    update({status}){row.status=status;return this}
  }
  const ctx=vm.createContext({db,photos:{
    upload(path){images.add(path);return {}},
    remove([path]){if(fail)return {error:true};images.delete(path);return {}}
  },dry:false,folder:'mock',join:(_,s)=>s,randomUUID:()=> 'random',jobs:new Map(),
  writeFile:path=>files.add(path),unlink:async path=>files.delete(path),
  setTimeout:fn=>{timers.push(fn);return {unref(){}}},AbortSignal,console:{log(){},warn(){}}})
  vm.runInContext(source.slice(source.indexOf('function track('),source.indexOf('function listen(')),ctx)
  const job=await ctx.submit('one',2,Buffer.from('mock'))
  assert.equal(row.status,'pending')
  assert.equal(row.copies,2)
  assert.ok(images.has(row.file_path))
  row.status='printing'
  await ctx.monitor(job)
  assert.equal(job.status,'printing')
  row.status='done'
  fail=true
  await ctx.monitor(job)
  assert.equal(files.size,1)
  fail=false
  const recovered=ctx.track(...[job.id,'random',job.time])
  await ctx.monitor(recovered)
  assert.equal(recovered.status,'done')
  assert.equal(files.size+images.size,0)
  const pending=await ctx.submit('two',1,Buffer.from('mock'))
  pending.time-=121000
  await ctx.monitor(pending)
  assert.equal(row.status,'failed')
  await ctx.monitor(pending)
  assert.equal(files.size+images.size,0)
})
