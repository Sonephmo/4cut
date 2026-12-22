import { useRef, useState } from "react";

async function bridge(path:string, body?:Blob) {
  const response = await fetch("http://127.0.0.1:18787/"+path,{
    method:body?"POST":"GET", headers:{"X-Haesol":"1"}, body,
    signal:AbortSignal.timeout(23000)
  });
  return (await response.json()).status as string;
}

export function BoothPrint({url}:{url:string}) {
  const dialog=useRef<HTMLDialogElement>(null);
  const [copies,setCopies]=useState(1);
  const [status,setStatus]=useState("checking");
  const job=useRef("");
  const locked=useRef(false);
  async function check(){
    if(locked.current)return;
    locked.current=true;
    setStatus("checking");
    try {
      if(!job.current){
        setStatus(await bridge("health"));
        return;
      }
      for(let i=0;i<60;i++){
        const state=await bridge("jobs/"+job.current);
        setStatus(state==="test"?"tested":state);
        if(state!=="waiting" && state!=="printing")return;
        await new Promise(resolve=>setTimeout(resolve,1000));
      }
      setStatus("unknown");
    }catch{setStatus(job.current?"unknown":"offline")}
    finally{locked.current=false}
  }
  async function print(){
    if(job.current||locked.current)return;
    locked.current=true;
    setStatus("waiting");
    try{
      const blob=await (await fetch(url)).blob();
      job.current=crypto.randomUUID();
      const result=await bridge("jobs/"+job.current+"?copies="+copies,blob);
      if(["busy","offline"].includes(result)){
        job.current="";
        setStatus(result);
        return;
      }
    }catch{setStatus(job.current?"unknown":"offline");return}
    finally{locked.current=false}
    await check();
  }
  const labels:Record<string,string>={
    checking:"프린터 확인 중…", ready:"프린터 노트북으로 보내기 위해 사진을 공개 저장소에 임시 업로드해요. 링크가 있으면 볼 수 있고, 처리 후 자동 삭제해요.", test:"테스트 모드 · 실제로 인쇄하지 않아요.",
    busy:"다른 사진을 인쇄 중이에요.",offline:"촬영 PC의 연결 프로그램과 인터넷 연결을 확인해 주세요.",
    waiting:"인쇄 접수를 기다리고 있어요.",printing:"프린터로 보내고 있어요.",done:"Printer-app에서 작업 처리를 마쳤어요.",
    tested:"테스트 전송 완료 · 실제 인쇄는 생략했어요.",failed:"전송에 실패했어요. 운영자에게 확인해 주세요.",
    unknown:"접수 여부를 확인해 주세요. 중복 인쇄를 막기 위해 다시 보내지 않아요."
  };
  return <><button className="secondary" onClick={()=>{dialog.current?.showModal();void check()}}>인쇄하기</button>
    <dialog className="print-dialog" ref={dialog} aria-label="현장 인쇄">
      <h2>현장 인쇄</h2><p role="status">{labels[status]}</p>
      {["ready","test"].includes(status)&&<>
        <label>인쇄 매수 <select value={copies} onChange={e=>setCopies(Number(e.target.value))}>
          {[1,2,3,4].map(n=><option value={n} key={n}>{n}장</option>)}
        </select></label>
        <button className="primary" onClick={()=>void print()}>{status==="test"?"테스트 전송":copies+"장 인쇄"}</button>
      </>}
      {["unknown","offline","busy"].includes(status)&&<button className="primary" onClick={()=>void check()}>다시 확인</button>}
      <button className="secondary" onClick={()=>dialog.current?.close()}>닫기</button>
    </dialog></>
}
