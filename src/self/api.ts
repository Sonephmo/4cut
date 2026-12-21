import { referencePayload, selfMaxBytes } from "./referencePayload";

export type SearchMode = "view" | "import";
export type NaverPhoto = { title:string; link:string; thumbnail:string; ticket?:string };
type Config = { studioUrl:string | null; ai:boolean; naver?:SearchMode };
type Listing = { frames:{id:string; name:string}[]; more:boolean };

let config: Promise<Config> | null = null;
async function call(url:string, init?: RequestInit) {
  let response;
  try {
    response = await fetch(url, { cache:"no-store", signal:AbortSignal.timeout(init?.headers && url.includes("action=ai") ? 125000 : 30000), ...init });
  } catch { throw new Error("서버에 연결할 수 없어요. 인터넷 연결을 확인해 주세요."); }
  if (!response.ok) {
    const message = (await response.json().catch(() => null))?.error;
    throw new Error(typeof message === "string" ? message : "서버가 요청을 처리하지 못했어요.");
  }
  return response;
}

export function getStudioConfig():Promise<Config> {
  // The legacy web booth may be hosted separately from the standalone studio.
  const remote = import.meta.env.VITE_SELF_STUDIO_URL;
  if (remote && import.meta.env.MODE !== "kiosk" && !location.pathname.startsWith("/self")) {
    const url = new URL(remote);
    if (url.protocol === "https:") return Promise.resolve({studioUrl:url.origin + "/self/", ai:false});
  }
  if (!config) config = call("/api/self?action=config").then(r => r.json()).catch(error => { config = null; throw error; });
  return config;
}
async function endpoint() {
  const {studioUrl} = await getStudioConfig();
  return (studioUrl ? new URL(studioUrl).origin : "") + "/api/self?action=";
}
export async function listFrames(query:string, page:number) {
  const base = await endpoint();
  const result:Listing = await (await call(base + "list&q=" + encodeURIComponent(query) + "&page=" + page)).json();
  return { more:result.more, frames:result.frames.map(frame => ({
    ...frame, thumbnail:base + "thumb&id=" + encodeURIComponent(frame.id)
  })) };
}
export async function retrieveFrame(id:string) {
  return (await call(await endpoint() + "frame&id=" + encodeURIComponent(id))).blob();
}

async function post(action:string, body:Blob | string, headers:Record<string,string> = {}) {
  if (body instanceof Blob && body.size > selfMaxBytes) throw new Error("이미지가 너무 커요. 더 작은 파일을 골라 주세요.");
  return call("/api/self?action=" + action, { method:"POST", body,
    headers:{ "X-Self-Request":"1", "Content-Type":typeof body === "string" ? "application/json" : "image/png", ...headers } });
}
export async function saveFrame(name:string, png:Blob):Promise<{id:string; name:string}> {
  return (await post("save", png, { "X-Self-Name":encodeURIComponent(name) })).json();
}
export async function searchNaver(query:string, page:number): Promise<{items:NaverPhoto[];more:boolean}> {
  return (await post("naver", JSON.stringify({query,page}))).json();
}
export async function openNaverPhoto({link, ticket}:NaverPhoto):Promise<Blob> {
  return (await post("naver-photo", JSON.stringify({link,ticket}))).blob();
}
export async function clearFrames(password:string, onlyId?:string):Promise<number> {
  const confirm = onlyId === undefined ? "CLEAR_SELF_FRAMES" : "DELETE_ONE_FRAME";
  const {signed,time} = await (await call("/api/self?action=admin-time")).json();
  let credentials: { signature:string; time:number } | { password:string };
  if (signed) {
    const text = new TextEncoder();
    const digest = await crypto.subtle.digest("SHA-256", text.encode(password.trim()));
    const key = await crypto.subtle.importKey("raw",digest,{name:"HMAC",hash:"SHA-256"},false,["sign"]);
    const message = text.encode(JSON.stringify([confirm, onlyId ?? null, time]));
    const mac = await crypto.subtle.sign("HMAC",key,message);
    const signature = Array.from(new Uint8Array(mac), n=>n.toString(16).padStart(2,"0")).join("");
    credentials = {signature,time};
  } else {
    if (location.protocol === "https:") throw new Error("운영자 인증 설정을 확인해 주세요.");
    credentials = {password};
  }
  return (await (await post("clear", JSON.stringify({ ...credentials, onlyId, confirm }))).json()).count;
}
export async function editAI(kind:"image"|"frame", prompt:string, png:Blob, references:string[] = []):Promise<Blob> {
  const body = references.length ? await referencePayload(kind, png, references) : png;
  return (await post("ai&kind=" + kind, body, {
    "Content-Type":references.length ? "application/octet-stream" : "image/png",
    "X-Self-Consent":"yes", "X-Self-Prompt":encodeURIComponent(prompt)
  })).blob();
}
