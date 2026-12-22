// Optional companion to the existing printer. Never claims or prints jobs.
import 'dotenv/config'
import { createClient } from '@supabase/supabase-js'
import { setTimeout as sleep } from 'node:timers/promises'

const url = process.env.SUPABASE_URL
if (new URL(url).hostname !== 'iqazxifybeihtqbjxvkd.supabase.co') throw Error('Wrong print project')
const client = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession:false, autoRefreshToken:false }
})
const pathPattern = /^booth-v1\/[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}\.png$/
const since = new Date().toISOString()
const cleaned = new Set()
console.log('Watching new booth-v1 print jobs. Keep Printer-app running separately. Ctrl+C to stop.')
async function cleanup() {
  let cursor = null
  for (;;) {
    let query = client.from('print_jobs').select('id,file_path')
      .gte('created_at',since).like('file_path','booth-v1/%').in('status',['done','failed'])
      .order('id').limit(250)
    if(cursor) query=query.gt('id',cursor)
    const {data,error} = await query
    if(error) throw error
    const paths = data.map(row=>row.file_path).filter(path=>pathPattern.test(path)&&!cleaned.has(path))
    if(paths.length){
      const result = await client.storage.from('photos').remove(paths)
      if(result.error) throw result.error
      for(const path of paths) cleaned.add(path)
      console.log('Temporary photos removed:', result.data.length)
    }
    if(data.length<250) return
    cursor=data.at(-1).id
  }
}
while(true){
  try { await cleanup() }
  catch { console.warn('Cleanup unavailable. Retrying in 15 seconds.') }
  await sleep(15000)
}
