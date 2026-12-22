// Camera PC only. The remote Printer-app claims pending INSERTs via Realtime.
import 'dotenv/config'
import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import { mkdir, writeFile, readdir, unlink } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { createClient } from '@supabase/supabase-js'

const origin = 'https://haesol-4cut.vercel.app'
const host = '127.0.0.1:18787'
const dry = process.argv.includes('--test') || process.env.SKIP_PRINT === 'true'
const jobs = new Map()
let busy = false
const endpoint = process.env.SUPABASE_URL
const db = dry ? null : createClient(endpoint,process.env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { persistSession:false, autoRefreshToken:false } })
const folder = db && join(homedir(),'.haesol-print',new URL(endpoint).hostname)
const photos = db?.storage.from('photos')

async function available(){
  if(dry) return true
  try {
    const {error}=await db.from('print_jobs').select('id',{head:true}).limit(1).abortSignal(AbortSignal.timeout(6000))
    return !error
  } catch {return false}
}

if(process.argv.includes('--check')){
  if(!db) {console.log('TEST MODE');process.exit(0)}
  const ok=await available() && !(await db.storage.getBucket('photos')).error
  console.log(ok?'print_jobs + photos OK':'Supabase unavailable')
  if(!ok) process.exit(1)
  setTimeout(()=>process.exit(1),15000)
  db.channel('pwa-check-'+randomUUID()).on('postgres_changes',
    {event:'INSERT',schema:'public',table:'print_jobs'},()=>{})
    .subscribe(s=>{console.log(s);if(s==='SUBSCRIBED')process.exit(0)})
} else {
  if(db){
    await mkdir(folder,{recursive:true})
    for(const name of await readdir(folder)){
      const m=/^([a-f0-9-]{36})_([a-f0-9-]{36})_(\d{13})$/.exec(name)
      if(m) track(m[1],m[2],Number(m[3]))
    }
  }
  listen()
}

// The journal contains random identifiers and a timestamp only, never photos.
function track(id,token,time){
  const job={id,time,path:'pwa/'+token+'.png',marker:join(folder,id+'_'+token+'_'+time),status:'waiting'}
  jobs.set(id,job)
  setTimeout(()=>monitor(job),1000)
  return job
}

function finish(job){
  setTimeout(()=>jobs.delete(job.id),3600000).unref()
}

async function monitor(job){
  if(job.sending) return setTimeout(()=>monitor(job),1000)
  try{
    const query=()=>db.from('print_jobs').select('status').eq('id',job.id).eq('file_path',job.path).maybeSingle()
    const {data,error}=await query()
    if(error) throw error
    const age=Date.now()-job.time
    const state=data?.status
    if(state==='pending' && age>120000){
      // Cancel only our unclaimed job. A worker may have claimed it concurrently.
      const {error}=await db.from('print_jobs').update({status:'failed',error_message:'PWA pickup timeout'})
        .eq('id',job.id).eq('file_path',job.path).eq('status','pending')
      if(error) throw error
      return setTimeout(()=>monitor(job),1000)
    }
    if(state==='done'||state==='failed'||(!state&&age>120000)||(state==='printing'&&age>900000)){
      job.status=state==='done'?'done':state==='printing'?'unknown':'failed'
      const removed=await photos.remove([job.path])
      if(removed.error) throw removed.error
      await unlink(job.marker).catch(e=>{if(e.code!=='ENOENT')throw e})
      console.log('임시 사진 정리 완료',job.id)
      finish(job)
      return
    }
    if(state) job.status=state==='printing'?'printing':'waiting'
    setTimeout(()=>monitor(job),1500)
  }catch{
    console.warn('상태 조회 또는 사진 정리 재시도',job.id)
    setTimeout(()=>monitor(job),10000)
  }
}

async function submit(id,copies,png){
  if(dry){
    const job={id,status:'test'}
    jobs.set(id,job)
    finish(job)
    return job
  }
  const job=track(id,randomUUID(),Date.now())
  job.sending=true
  try{
    await writeFile(job.marker,'',{flag:'wx'})
    const upload=await photos.upload(job.path,png,{contentType:'image/png',upsert:false,cacheControl:'0'})
    if(upload.error) throw upload.error
    const {error}=await db.from('print_jobs').insert({id,copies,file_path:job.path,status:'pending'}).abortSignal(AbortSignal.timeout(12000))
    if(error) throw error
  }catch{
    // An interrupted insert may already have reached the other laptop.
    job.status='unknown'
  }finally{job.sending=false}
  return job
}

function listen(){
createServer(async(req,res)=>{
  const reply=(code,status)=>{res.writeHead(code,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify({status}))}
  if(req.headers.origin!==origin || req.headers.host!==host) return reply(403,'blocked')
  res.setHeader('Access-Control-Allow-Origin',origin)
  res.setHeader('Access-Control-Allow-Private-Network','true')
  res.setHeader('Access-Control-Allow-Headers','Content-Type,X-Haesol')
  res.setHeader('Access-Control-Allow-Methods','GET, POST, OPTIONS')
  if(req.method==='OPTIONS') return reply(204,'')
  if(req.headers['x-haesol']!=='1') return reply(403,'blocked')
  if(req.method==='GET' && req.url==='/health') return reply(200,dry?'test':busy?'busy':await available()?'ready':'offline')
  const match=/^\/jobs\/([a-f0-9-]{36})(?:\?copies=([1-4]))?$/.exec(req.url)
  if(!match) return reply(404,'unknown')
  const [,id,count]=match
  if(jobs.has(id)) return reply(200,jobs.get(id).status)
  if(req.method!=='POST'||!count||req.headers['content-type']!=='image/png') return reply(400,'unknown')
  if(busy) return reply(409,'busy')
  busy=true
  try {
    if(!await available()){busy=false;return reply(503,'offline')}
    const chunks=[]
    let size=0
    for await(const chunk of req){
      size+=chunk.length
      if(size>32*1024*1024) throw Error()
      chunks.push(chunk)
    }
    const png=Buffer.concat(chunks)
    if(png.subarray(0,8).toString('hex')!=='89504e470d0a1a0a'||png.readUInt32BE(16)*png.readUInt32BE(20)>24000000) throw Error()
    const job=await submit(id,Number(count),png)
    reply(202,job.status)
  } catch {
    reply(400,'failed')
  } finally { busy=false }
}).listen(18787,'127.0.0.1',()=>console.log(dry?'PWA TEST · 인쇄 및 DB 기록 꺼짐':'PWA → Supabase → Printer-app'))
}
