import { useRef, useState } from "react";
import { createClient } from "@supabase/supabase-js";

// Use the shared booth queue, independent of any saved local kiosk credentials.
const key = import.meta.env.BOOTH_PRINT_ANON_KEY;
const db = key ? createClient(import.meta.env.BOOTH_PRINT_SERVER,key,{
  auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}
}) : null;

export function BoothPrint({url}:{url:string}) {
  const dialog=useRef<HTMLDialogElement>(null);
  const [copies,setCopies]=useState(1);
  const [status,setStatus]=useState("checking");
  const job=useRef("");
  const locked=useRef(false);
  if (!db) return null;
  const client = db;

  async function check(){
    if(locked.current)return;
    locked.current=true;
    setStatus("checking");
    try {
      if(!job.current){
        const {error}=await client.from("print_jobs").select("id",{head:true})
          .limit(1).abortSignal(AbortSignal.timeout(10000));
        setStatus(error?"offline":"ready");
        return;
      }
      for(let i=0;i<60;i++){
        const {data,error}=await client.from("print_jobs").select("status")
          .eq("file_path",job.current).abortSignal(AbortSignal.timeout(10000)).maybeSingle();
        if(error||!data){setStatus("unknown");return}
        const state=data.status;
        if(state==="done"||state==="failed"){
          setStatus(state);
          // Best effort. Some event projects restrict deletion to the printer.
          void client.storage.from("photos").remove([job.current]).catch(()=>{});
          return;
        }
        setStatus(state==="pending"?"waiting":"printing");
        await new Promise(resolve=>setTimeout(resolve,1500));
      }
      setStatus("slow");
    }catch{setStatus(job.current?"unknown":"offline")}
    finally{locked.current=false}
  }

  async function print(){
    if(job.current||locked.current)return;
    locked.current=true;
    setStatus("uploading");
    try{
      const blob=await (await fetch(url)).blob();
      const path="booth-v1/"+crypto.randomUUID()+".png";
      const upload=await client.storage.from("photos").upload(path,blob,{
        contentType:"image/png",upsert:false,cacheControl:"0"
      });
      if(upload.error){setStatus("uploadFailed");return}
      // Set before POST so a lost response can never trigger a duplicate insert.
      job.current=path;
      setStatus("waiting");
      const {error}=await client.from("print_jobs").insert({
        file_path:path,copies,status:"pending"
      }).abortSignal(AbortSignal.timeout(20000));
      if(error){setStatus("unknown");return}
    }catch{setStatus(job.current?"unknown":"uploadFailed");return}
    finally{locked.current=false}
    await check();
  }
  const labels:Record<string,string>={
    checking:"인쇄 서버를 확인하고 있어요.",
    ready:"인쇄를 누르면 완성 사진을 공개 저장소로 전송해요. 링크가 있는 사람은 사진을 볼 수 있어요.",
    offline:"인쇄 서버에 연결할 수 없어요. 인터넷 연결을 확인해 주세요.",
    uploading:"완성 사진을 전송하고 있어요.",
    uploadFailed:"사진을 전송하지 못했어요. 인쇄는 접수되지 않았어요.",
    waiting:"프린터 노트북의 접수를 기다리고 있어요.",
    printing:"프린터로 보내고 있어요.",done:"Printer-app에서 작업 처리를 마쳤어요.",
    failed:"인쇄에 실패했어요. 프린터 노트북의 장치 설정을 확인해 주세요.",
    slow:"아직 처리 중이에요. Printer-app 실행 여부를 확인해 주세요.",
    unknown:"접수 여부를 확인해 주세요. 중복 인쇄를 막기 위해 다시 보내지 않아요."
  };
  return <><button className="secondary" onClick={()=>{dialog.current?.showModal();void check()}}>인쇄하기</button>
    <dialog className="print-dialog" ref={dialog} aria-label="현장 인쇄">
      <h2>현장 인쇄</h2><p role="status">{labels[status]}</p>
      {status==="ready"&&<>
        <label>인쇄 매수 <select value={copies} onChange={e=>setCopies(Number(e.target.value))}>
          {[1,2,3,4].map(n=><option value={n} key={n}>{n}장</option>)}
        </select></label>
        <button className="primary" onClick={()=>void print()}>{copies+"장 인쇄"}</button>
      </>}
      {["unknown","offline","uploadFailed","slow"].includes(status)&&<button className="primary" onClick={()=>void check()}>다시 확인</button>}
      <button className="secondary" onClick={()=>dialog.current?.close()}>닫기</button>
    </dialog></>
}
