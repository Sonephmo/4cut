import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, ArrowUpRight, ChevronLeft, ChevronRight, ImageOff, Images, LoaderCircle, PencilLine, RefreshCw, Search, X } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { FramePreview } from "../FramePreview";
import { loadSelfFrame } from "../lib/composeCanvas";
import { SELF_FRAME_ID } from "../shared/flow";
import { getStudioConfig, listFrames, retrieveFrame } from "./api";
import "./lookup.css";

type Listing = Awaited<ReturnType<typeof listFrames>>;
type Entry = Listing["frames"][number];
type Props = {
  onBack: () => void;
  /** Only the booth takes ownership of a frame. The public board is browse-only. */
  onSelect?: (imageUrl: string) => void;
};

function message(error: unknown) {
  return error instanceof Error && /[가-힣]/.test(error.message)
    ? error.message : "프레임을 불러오지 못했어요.";
}

function Status({ error, retry }: { error: string; retry: () => void }) {
  return <div className="fb-status" role="status">
    {error ? <>
      <ImageOff aria-hidden="true"/>
      <strong>{error}</strong>
      <button type="button" className="fb-pill" onClick={retry}><RefreshCw/> 다시 시도</button>
    </> : <><LoaderCircle className="fb-spinner" aria-hidden="true"/>불러오는 중…</>}
  </div>;
}

function BoardDialog({ title, onClose, children }: {
  title: string; onClose: () => void; children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useLayoutEffect(() => {
    const dialog = ref.current!;
    const trigger = document.activeElement;
    dialog.showModal();
    return () => {
      dialog.close();
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true });
    };
  }, []);
  return <dialog ref={ref} className="fb-dialog" aria-labelledby={titleId}
    onCancel={event => { event.preventDefault(); onClose(); }}
    onClick={event => { if (event.currentTarget === event.target) onClose(); }}>
    <div>
      <header>
        <h2 id={titleId}>{title}</h2>
        <button className="fb-round" type="button" aria-label="닫기" onClick={onClose}><X/></button>
      </header>
      {children}
    </div>
  </dialog>;
}

function FrameDetail({ frame, onSelect }: { frame: Entry; onSelect?: Props["onSelect"] }) {
  const ownedUrl = useRef<string | null>(null);
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let active = true;
    setError("");
    retrieveFrame(frame.id).then(async blob => {
      if (!active) return;
      const imageUrl = URL.createObjectURL(blob);
      ownedUrl.current = imageUrl;
      await loadSelfFrame(imageUrl);
      if (active) setUrl(imageUrl);
    }).catch(error => { if (active) setError(message(error)); });
    return () => {
      active = false;
      if (ownedUrl.current) URL.revokeObjectURL(ownedUrl.current);
      ownedUrl.current = null;
    };
  }, [frame.id, attempt]);

  if (!url) return <Status error={error} retry={() => retry(n => n + 1)}/>;
  return <>
    <div className="fb-preview"><FramePreview frameId={SELF_FRAME_ID} selfFrameUrl={url}/></div>
    {onSelect && <button type="button" className="fb-pill fb-primary" onClick={() => {
      if (ownedUrl.current !== url) return;
      ownedUrl.current = null;
      onSelect(url);
    }}>이 프레임으로 선택 <ChevronRight/></button>}
  </>;
}

function Thumbnail({ src }: { src: string }) {
  const [failed, setFailed] = useState(false);
  return <span className="fb-sheet">{failed
    ? <ImageOff aria-label="미리보기 없음"/>
    : <img src={src} alt="" decoding="async" onError={() => setFailed(true)}/>}
  </span>;
}

export function SelfLookup({ onBack, onSelect }: Props) {
  const [search, setSearch] = useState("");
  const query = search.trim();
  const [page, setPage] = useState(0);
  const [revision, setRevision] = useState(0);
  const [listing, setListing] = useState<Listing | null>(null);
  const [error, setError] = useState("");
  const [studio, setStudio] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Entry | "qr" | null>(null);
  const close = () => setDialog(null);
  const refresh = () => { setPage(0); setRevision(n => n + 1); };
  const updateSearch = (text: string) => { setSearch(text); setPage(0); };

  useEffect(() => {
    let active = true;
    getStudioConfig().then(config => { if (active) setStudio(config.studioUrl); })
      .catch(() => { if (active) setStudio(null); });
    return () => { active = false; };
  }, [revision]);

  useEffect(() => {
    let active = true;
    setListing(null);
    setError("");
    const timer = window.setTimeout(() => {
      listFrames(query, page).then(result => {
        if (!active) return;
        if (page && !result.frames.length) setPage(page - 1);
        else setListing(result);
      }).catch(error => { if (active) setError(message(error)); });
    }, query && !page ? 250 : 0);
    return () => { active = false; window.clearTimeout(timer); };
  }, [query, page, revision]);

  return <section className="frame-board" aria-label="셀프 프레임">
    <div className="fb-content">
      <header className="fb-tools">
        <h1>프레임 모아보기</h1>
        <div className="fb-search-row">
          <form role="search" onSubmit={event => {
            event.preventDefault();
            event.currentTarget.querySelector("input")?.blur();
          }}>
            <Search aria-hidden="true"/>
            <input type="search" enterKeyHint="search" placeholder="이름으로 검색" aria-label="이름으로 검색"
              autoComplete="off" value={search} onChange={event => updateSearch(event.target.value)}/>
            {search && <button type="button" aria-label="검색어 지우기" onClick={() => updateSearch("")}><X/></button>}
          </form>
          <button className="fb-round" type="button" aria-label="새로고침" title="새로고침"
            disabled={!listing && !error} onClick={refresh}><RefreshCw/></button>
        </div>
        <div className="fb-create">
          {studio && <button className="fb-qr" type="button" aria-label="휴대폰으로 만들기 QR 크게 보기"
            title="휴대폰으로 만들기" onClick={() => setDialog("qr")}>
            <QRCodeSVG value={studio} marginSize={3} size={72}/>
          </button>}
          <a className="fb-pill fb-primary" href={studio || "/self/"} target="_blank" rel="noopener noreferrer"
            aria-label="이 기기에서 직접 만들기 (새 창)"><PencilLine/>직접 만들기<ArrowUpRight/></a>
        </div>
      </header>
      {!listing ? <Status error={error} retry={() => setRevision(n => n + 1)}/>
        : !listing.frames.length ? <div className="fb-status" role="status">
          {query ? <>
            <Search aria-hidden="true"/>
            <strong>검색한 이름과 일치하는 프레임이 없어요</strong>
            <button type="button" className="fb-pill" onClick={() => updateSearch("")}>전체 보기</button>
          </> : <>
            <Images aria-hidden="true"/>
            <strong>아직 등록된 프레임이 없어요</strong>
            <p>첫 번째 프레임을 직접 만들어 보세요.</p>
          </>}
        </div> : <div className="fb-grid" role="group" aria-label="공개 프레임 최신순">
          {listing.frames.map(frame => <button key={frame.id} type="button"
            title={frame.name} onClick={() => setDialog(frame)}>
            <Thumbnail src={frame.thumbnail}/>
            <strong>{frame.name}</strong>
          </button>)}
        </div>}
      <footer className="fb-footer">
        <button type="button" className="fb-pill" onClick={onBack}><ArrowLeft/>뒤로</button>
        {(page > 0 || listing?.more) && <nav aria-label="페이지 이동">
          <button type="button" className="fb-round" aria-label="이전 페이지" disabled={!page || !listing}
            onClick={() => setPage(page - 1)}><ChevronLeft/></button>
          <span aria-live="polite">{page + 1} 페이지</span>
          <button type="button" className="fb-round" aria-label="다음 페이지" disabled={!listing?.more}
            onClick={() => setPage(page + 1)}><ChevronRight/></button>
        </nav>}
      </footer>
    </div>
    {dialog === "qr" && studio && <BoardDialog title="휴대폰으로 만들기" onClose={close}>
      <QRCodeSVG className="fb-code" value={studio} marginSize={4} size={320}/>
      <p>휴대폰 카메라로 QR을 스캔하면<br/>프레임 만들기 화면이 열려요.</p>
    </BoardDialog>}
    {dialog && dialog !== "qr" && <BoardDialog title={dialog.name} onClose={close}>
      <FrameDetail frame={dialog} onSelect={onSelect}/>
    </BoardDialog>}
  </section>;
}
