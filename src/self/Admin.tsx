import { useRef, useState } from "react";
import { ArrowLeft, CheckCircle2, Trash2, TriangleAlert } from "lucide-react";
import { clearFrames, listFrames } from "./api";
import "./admin.css";

type Page = Awaited<ReturnType<typeof listFrames>>;
type Frame = Page["frames"][number];

function FrameSearch({ pick }: { pick: (frame: Frame) => void }) {
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<Page | null>(null);
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function search(index: number) {
    if (loading) return;
    setLoading(true);
    setError("");
    try {
      setResult(await listFrames(query.trim(), index));
      setPage(index);
    } catch (error) {
      setError(error instanceof Error ? error.message : "프레임을 찾을 수 없어요.");
    } finally {
      setLoading(false);
    }
  }

  return <form className="self-admin-search" onSubmit={event => { event.preventDefault(); void search(0); }}>
    <h2>삭제할 프레임 찾기</h2>
    <div>
      <input type="search" aria-label="프레임 이름" placeholder="이름으로 검색" disabled={loading}
        value={query} onChange={event => { setQuery(event.target.value); setResult(null); setError(""); }}/>
      <button type="submit" disabled={loading}>{loading ? "검색 중…" : "검색"}</button>
    </div>
    {error && <p role="alert">{error}</p>}
    {result && <>
      {!result.frames.length && <p>검색 결과가 없습니다.</p>}
      <section>{result.frames.map(frame => <button key={frame.id} type="button" disabled={loading || !frame.id}
        onClick={() => pick(frame)}><img src={frame.thumbnail} alt=""/>{frame.name}</button>)}</section>
      {(page > 0 || result.more) && <nav aria-label="검색 결과">
        <button type="button" disabled={loading || !page} onClick={() => void search(page - 1)}>이전</button>
        <button type="button" disabled={loading || !result.more} onClick={() => void search(page + 1)}>다음</button>
      </nav>}
    </>}
  </form>;
}

export function Admin() {
  const password = useRef<HTMLInputElement>(null);
  const confirm = useRef<HTMLDialogElement>(null);
  const [target, setTarget] = useState<"all" | Frame | null>("all");
  const [busy, setBusy] = useState(false);
  const [count, setCount] = useState<number | null>(null);
  const [error, setError] = useState("");

  function choose(next: typeof target) {
    setTarget(next);
    setCount(null);
    setError("");
  }

  async function remove() {
    if (!target || (target !== "all" && !target.id)) return;
    const input = password.current!;
    if (busy || !input.value || !confirm.current?.open) return;
    confirm.current.close();
    const value = input.value;
    input.value = "";
    setBusy(true);
    try {
      setCount(await (target === "all" ? clearFrames(value) : clearFrames(value, target.id)));
      if (target !== "all") setTarget(null);
    } catch (error) {
      setError(error instanceof Error && /[가-힣]/.test(error.message)
        ? error.message : "삭제 결과를 확인할 수 없어요. 프레임 목록을 확인해 주세요.");
    } finally {
      setBusy(false);
    }
  }

  return <main className="self-admin">
    <div>
      <a href="/self/board"><ArrowLeft/>프레임 모아보기</a>
      <h1>셀프 프레임 관리</h1>
      <nav aria-label="삭제 범위">
        <button type="button" disabled={busy} aria-pressed={target === "all"} onClick={() => choose("all")}>전체 삭제</button>
        <button type="button" disabled={busy} aria-pressed={target !== "all"} onClick={() => choose(null)}>한 개 삭제</button>
      </nav>
      {!target ? <FrameSearch pick={choose}/> : <form key={target === "all" ? "all" : target.id} onSubmit={event => {
        event.preventDefault();
        if (busy || !password.current?.value) return;
        setError("");
        setCount(null);
        confirm.current!.showModal();
      }}>
        {target === "all" ? <>
          <h2>공개 프레임 전체 삭제</h2>
          <p>모든 사용자가 등록한 셀프 프레임과 미리보기를 삭제합니다. 삭제한 프레임은 복구할 수 없습니다.</p>
        </> : <>
          <h2>프레임 한 개 삭제</h2>
          <p className="self-admin-pick"><img src={target.thumbnail} alt=""/>{target.name}</p>
          <button type="button" disabled={busy} onClick={() => choose(null)}>다시 선택</button>
        </>}
        <label htmlFor="frame-password">관리자 비밀번호</label>
        <input type="password" id="frame-password" autoComplete="off" required ref={password} disabled={busy}
          onChange={() => { setError(""); setCount(null); }}/>
        <button type="submit" className="self-admin-danger" disabled={busy}>
          <Trash2/>{busy ? "삭제하는 중…" : target === "all" ? "전체 삭제 확인하기" : "선택한 프레임 삭제 확인하기"}
        </button>
      </form>}
      {error && <p role="alert">{error}</p>}
      {count !== null && <p role="status"><CheckCircle2/>
        {count === 0 ? "삭제할 프레임이 없습니다." : `프레임 ${count.toLocaleString("ko-KR")}개를 삭제했습니다.`}
      </p>}
    </div>
    <dialog ref={confirm} role="alertdialog" aria-labelledby="frame-delete-title" aria-describedby="frame-delete-warning">
      <TriangleAlert aria-hidden="true"/>
      <h2 id="frame-delete-title">{target === "all" ? "모든 프레임을 삭제할까요?" : "이 프레임만 삭제할까요?"}</h2>
      {target && target !== "all" && <p className="self-admin-pick"><img src={target.thumbnail} alt=""/>{target.name}</p>}
      <p id="frame-delete-warning">{target === "all" ? "공개 목록의 모든 프레임을" : "선택한 프레임 한 개를"} 영구 삭제합니다. 이 작업은 되돌릴 수 없습니다.</p>
      <div>
        <button type="button" onClick={() => confirm.current?.close()}>취소</button>
        <button type="button" className="self-admin-danger" disabled={busy || !target} onClick={remove}>
          {target === "all" ? "모두 영구 삭제" : "한 개 영구 삭제"}
        </button>
      </div>
    </dialog>
  </main>;
}
