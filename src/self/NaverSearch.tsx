import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowUpRight, ChevronLeft, ChevronRight, ImageOff, LoaderCircle, Search, X } from "lucide-react";
import { openNaverPhoto, searchNaver, type NaverPhoto, type SearchMode } from "./api";
import { normalized } from "./art";
import "./search.css";

type Page = { items:NaverPhoto[]; query:string; page:number; more:boolean };
const external = { target:"_blank", rel:"noopener noreferrer" };

function Result({photo, choose, disabled}:{photo:NaverPhoto; choose:()=>void; disabled:boolean}) {
  const [failed,setFailed] = useState(false);
  const host = new URL(photo.link).hostname;
  const title = photo.title.replace(/<\/?b>/gi,"") || host;
  const canAdd = !!photo.ticket;
  const thumb = failed ? <ImageOff aria-label="미리보기를 열 수 없어요"/> :
    <img loading="lazy" src={photo.thumbnail} alt={title} referrerPolicy="no-referrer"
      draggable={false} onError={()=>setFailed(true)}/>;
  return <li>
    {canAdd ? <button className="ns-thumb" aria-label={title+" 프레임에 추가"} disabled={disabled}
      onClick={choose}>{thumb}</button> :
      <a className="ns-thumb" href={photo.link} {...external} aria-label={title+" 원본 보기"}>{thumb}</a>}
    <a className="ns-origin" href={photo.link} {...external} title={title} aria-label={host+" 원본 보기"}>
      <span>{host}</span><ArrowUpRight size={16}/>
    </a>
  </li>;
}

export function NaverSearch({mode,close,add}:{mode:SearchMode;close:()=>void;add:(image:string)=>void}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [input,setInput] = useState("");
  const [results,setResults] = useState<Page>();
  const [error,setError] = useState("");
  const [busy,setBusy] = useState("");
  useEffect(()=>{
    const node=dialog.current!;
    node.showModal();
    field.current?.focus();
    return ()=>node.close();
  },[]);

  async function find(query:string,page:number) {
    if(!query || busy) return;
    setError("");setBusy("사진을 찾고 있어요");
    field.current?.blur();
    setInput(query);
    if(results?.query!==query) setResults(undefined);
    try {
      const data=await searchNaver(query,page);
      setResults({...data,query,page});
      list.current?.scrollTo(0,0);
    } catch(e) {
      setError(e instanceof Error?e.message:"다시 검색해 주세요.");
    } finally { setBusy(""); }
  }
  function submit(event:FormEvent) {
    event.preventDefault();
    void find(input.trim(),1);
  }
  async function choose(photo:NaverPhoto) {
    if(busy || mode!=="import" || !photo.ticket) return;
    setError("");setBusy("원본을 불러오고 있어요");
    try {
      const image = await normalized(await openNaverPhoto(photo));
      if(dialog.current?.open) add(image);
    } catch(e) {
      setError(e instanceof Error?e.message:"이미지를 열 수 없어요.");
    } finally { setBusy(""); }
  }

  return <dialog className="ns" ref={dialog} aria-label="네이버 이미지 검색"
    onCancel={e=>{e.preventDefault();close();}}>
    <header>
      <h2><a href="https://developers.naver.com/" {...external} aria-label="네이버 개발자센터">NAVER</a> 이미지 검색</h2>
      <button onClick={close} aria-label="검색 닫기"><X/></button>
    </header>
    <form role="search" onSubmit={submit}>
      <input type="search" enterKeyHint="search" aria-label="이미지 검색어" maxLength={80} ref={field}
        value={input} autoComplete="off" onChange={e=>setInput(e.target.value)}
        placeholder="그룹과 멤버 이름, 캐릭터 이름 등"/>
      <button className="se-primary" aria-label="검색" disabled={!!busy || !input.trim()}><Search/></button>
    </form>
    <p className="ns-note">{mode==="import"
      ? "사진을 누르면 프레임에 들어가요. AI 전송, 편집, 공개가 허용된 사진만 골라 주세요."
      : "사진을 누르면 새 탭에서 원본을 볼 수 있어요."}</p>
    {error && <p role="alert" className="ns-error">{error}</p>}
    <div className="ns-body" ref={list} aria-busy={!!busy}>
      {!busy && !error && !results && <div className="ns-help">
        <p>그룹과 이름을 함께 검색해 보세요.</p>
        <button onClick={()=>find("하츠투하츠 이안",1)}><Search/>하츠투하츠 이안</button>
      </div>}
      {results && (results.items.length ? <ul>
        {results.items.map((photo,index)=><Result key={photo.link+index} photo={photo} disabled={!!busy}
          choose={()=>void choose(photo)}/>)}
      </ul> : <p role="status">‘{results.query}’ 검색 결과가 없어요. 다른 단어로 검색해 보세요.</p>)}
      {busy && <div className="ns-busy" role="status"><LoaderCircle/>{busy}</div>}
    </div>
    {results && (results.more || results.page>1) && <footer>
      <button disabled={!!busy || results.page===1} onClick={()=>find(results.query,results.page-1)}><ChevronLeft/>이전</button>
      <span aria-live="polite">{results.page} 페이지</span>
      <button disabled={!!busy || !results.more} onClick={()=>find(results.query,results.page+1)}>다음<ChevronRight/></button>
    </footer>}
  </dialog>;
}
