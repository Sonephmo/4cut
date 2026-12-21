import { useEffect, useRef, useState } from "react";
import { Camera, CameraOff, Check, LoaderCircle, RotateCcw, SwitchCamera, X } from "lucide-react";
import { normalized } from "./art";
import "./camera.css";

type Facing = "user" | "environment";

function cameraError(error:unknown) {
  switch (error instanceof Error && error.name) {
    case "NotAllowedError": case "SecurityError":
      return "브라우저에서 이 사이트의 카메라 사용을 허용해 주세요.";
    case "NotFoundError": case "OverconstrainedError":
      return "카메라를 찾지 못했어요. 기기에 카메라가 연결되어 있는지 확인해 주세요.";
    case "NotReadableError":
      return "카메라를 사용 중인 다른 앱이나 탭을 닫고 다시 시도해 주세요.";
    default:
      return "카메라를 열 수 없어요. 다시 시도하거나 기기 카메라를 이용해 주세요.";
  }
}

function snapshot(video:HTMLVideoElement, mirror:boolean) {
  const width = video.videoWidth, height = video.videoHeight;
  const scale = Math.min(1, 1024/Math.max(width,height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width*scale);
  canvas.height = Math.round(height*scale);
  const ctx = canvas.getContext("2d");
  if (!ctx || !width || !height) throw new Error("사진을 다시 찍어 주세요.");
  if (mirror) ctx.setTransform(-1,0,0,1,canvas.width,0);
  ctx.drawImage(video,0,0,canvas.width,canvas.height);
  const photo=canvas.toDataURL("image/png");
  if(!photo.startsWith("data:image/png;base64,"))throw new Error("사진을 다시 찍어 주세요.");
  return photo;
}

export function CameraCapture({close,add}:{close:()=>void;add:(value:string)=>void}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [facing,setFacing] = useState<Facing>("user");
  const [mode,setMode] = useState<"camera"|"processing"|"review"|"error">("camera");
  const [ready,setReady] = useState(false);
  const [mirror,setMirror] = useState(true);
  const [canSwitch,setCanSwitch] = useState(true);
  const [message,setMessage] = useState("");
  const [photo,setPhoto] = useState("");
  const [native,setNative] = useState(false);

  useEffect(()=>{
    const node = dialog.current!;
    node.showModal();
    return ()=>node.close();
  },[]);

  useEffect(()=>{
    if (mode!=="camera") return;
    const preview = video.current!;
    let active = true;
    let stream:MediaStream | undefined;
    function stop() {
      if (!active) return;
      active = false;
      stream?.getTracks().forEach(track=>track.stop());
      preview.srcObject = null;
    }
    function fail(reason:string) {
      if (!active) return;
      stop();
      setMessage(reason);
      setMode("error");
    }
    function pause() { fail("화면을 벗어나 카메라를 껐어요. 다시 켜려면 아래 버튼을 눌러 주세요."); }
    function visibility() { if (document.hidden) pause(); }
    async function open() {
      if (!active) return;
      if (document.hidden) return pause();
      if (!navigator.mediaDevices?.getUserMedia) return fail("이 브라우저에서는 기기 카메라로 사진을 찍어 주세요.");
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio:false, video:{facingMode:{ideal:facing},width:{ideal:1920},height:{ideal:1080}}
        });
        // Permission may have been granted after closing or switching cameras.
        if (!active) {
          stream.getTracks().forEach(track=>track.stop());
          return;
        }
        const track = stream.getVideoTracks()[0];
        track.onended = ()=>fail("카메라 연결이 끊겼어요. 카메라를 다시 켜 주세요.");
        setMirror((track.getSettings?.().facingMode || facing)==="user");
        preview.srcObject = stream;
        await preview.play();
        if (!active) return;
        setReady(true);
        navigator.mediaDevices.enumerateDevices?.().then(devices=>{
          if (active) setCanSwitch(devices.filter(d=>d.kind==="videoinput").length>1);
        }).catch(()=>{}); // Some browsers allow capture but hide the device list.
      } catch (error) { fail(cameraError(error)); }
    }
    document.addEventListener("visibilitychange",visibility);
    window.addEventListener("pagehide",pause);
    queueMicrotask(open);
    return ()=>{
      document.removeEventListener("visibilitychange",visibility);
      window.removeEventListener("pagehide",pause);
      stop();
    };
  },[facing,mode]);

  function restart(next:Facing) {
    setReady(false);
    setFacing(next);
    setPhoto("");
    setMode("camera");
  }
  async function review(file?:File) {
    setMode("processing");
    setNative(!!file);
    try {
      const value = file ? await normalized(file) : snapshot(video.current!,mirror);
      if (!dialog.current?.open) return;
      setPhoto(value);
      setMode("review");
    } catch (error) {
      if (!dialog.current?.open) return;
      setMessage(error instanceof Error ? error.message : "사진을 다시 찍어 주세요.");
      setMode("error");
    }
  }

  return <dialog ref={dialog} className="se-camera" aria-label="이미지 촬영"
    onCancel={event=>{event.preventDefault();close();}}>
    <header>
      <h2>{mode==="review" ? "사진 확인" : "이미지 촬영"}</h2>
      <button aria-label="카메라 닫기" onClick={close}><X/></button>
    </header>
    <div className="sc-screen">
      <video ref={video} muted playsInline aria-label="카메라 미리보기"
        style={{transform:mirror ? "scaleX(-1)" : undefined,visibility:mode==="camera" && ready ? "visible" : "hidden"}}/>
      {mode==="review" && <img alt="촬영한 사진" src={photo}/>}
      {mode==="error" && <p role="alert"><CameraOff/>{message}</p>}
      {(mode==="processing" || (mode==="camera" && !ready)) &&
        <p role="status"><LoaderCircle/>{mode==="processing" ? "사진을 준비하고 있어요" : "카메라를 켜고 있어요"}</p>}
    </div>
    <footer>
      {mode==="camera" && <>
        <button className="sc-shutter" disabled={!ready} onClick={()=>void review()} aria-label="사진 찍기"/>
        {canSwitch && <button className="sc-switch" aria-label="카메라 전환" disabled={!ready}
          onClick={()=>restart(facing==="user" ? "environment" : "user")}><SwitchCamera/></button>}
      </>}
      {mode==="review" && <>
        <button onClick={()=>native ? input.current?.click() : restart(facing)}><RotateCcw/>다시 찍기</button>
        <button className="se-primary" onClick={()=>add(photo)}><Check/>프레임에 추가</button>
      </>}
      {mode==="error" && <>
        <button onClick={()=>restart(facing)}><RotateCcw/>다시 시도</button>
        <button className="se-primary" onClick={()=>input.current?.click()}><Camera/>기기 카메라</button>
      </>}
      <input ref={input} hidden type="file" accept="image/*" capture={facing} onChange={event=>{
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value="";
        if (file) void review(file);
      }}/>
    </footer>
  </dialog>;
}
