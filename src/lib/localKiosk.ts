export const isLocalKiosk = import.meta.env.MODE === "kiosk";
export const isPublicBooth = import.meta.env.MODE === "booth";
// Loaded before React mounts, and always empty in the public web build.
export let localPrintSamples: Readonly<Record<string, string>> = {};

let kioskToken = "";
let operatorToken = "";

async function request<T>(url: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: { "X-Kiosk-Token": kioskToken, "X-Operator-Token": operatorToken, ...init.headers },
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || `LOCAL_HTTP_${response.status}`);
  return result as T;
}
function post<T>(url: string, value: unknown = {}): Promise<T> {
  return request<T>(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(value) });
}

export type LocalHealth = {
  aiConfigured: boolean;
  camera: { connected: boolean; model: string; error: string };
  printerDeviceName: string;
  skipPrint: boolean;
  appEnv: string;
  dataDir: string;
};
export const getLocalHealth = () => request<LocalHealth>("/api/health");
export const connectLocalCamera = () => post<{ connected: boolean; model: string }>("/api/camera/connect");
export const captureLocalOriginal = (uuid: string, index: number, retry = false) =>
  post<{ originalUrl: string; original: string }>(`/api/sessions/${uuid}/shots/${index}/capture`, { retry });
export async function transformLocalImage(uuid: string, image: Blob, prompt: string, style: string): Promise<string> {
  const form = new FormData();
  form.append("image", image, "selected-photo.jpg");
  form.append("prompt", prompt);
  form.append("style", style);
  type AiJob = { id: string; status: string; error?: string; imageUrl?: string };
  let job = await request<AiJob>(`/api/sessions/${uuid}/ai/transform`, { method: "POST", body: form });
  const deadline = Date.now() + 12 * 60 * 1000;
  while (true) {
    if (job.status === "DONE" && job.imageUrl) return job.imageUrl;
    if (job.status === "FAILED" || job.status === "UNCERTAIN") throw new Error(job.error || "AI_TRANSFORM_FAILED");
    if (Date.now() > deadline) throw new Error("AI_WAIT_TIMEOUT: 같은 사진으로 다시 확인하면 기존 요청을 이어 확인합니다.");
    await new Promise(resolve => setTimeout(resolve, 1500));
    job = await request<AiJob>(`/api/sessions/${uuid}/ai/${job.id}`);
  }
}
export const printLocalImage = (uuid: string, copies: number, image: Blob) =>
  request(`/api/sessions/${uuid}/print?copies=${copies}`, { method: "POST", headers: { "Content-Type": "image/png" }, body: image });

export async function initializeLocalKiosk() {
  const bootstrap = await request<{ token: string; printSamples?: Record<string, string> }>("/api/bootstrap");
  kioskToken = bootstrap.token;
  localPrintSamples = bootstrap.printSamples ?? {};
  window.kioskApi = {
    createSession: (payload) => post("/api/sessions", payload),
    getSession: (uuid) => request(`/api/sessions/${uuid}`),
    saveShot: async () => { throw new Error("LOCAL_CAMERA_ORIGINAL_REQUIRED"); },
    listShots: async () => ({ shots: [] }),
    startJob: async () => { throw new Error("LOCAL_COMPOSED_IMAGE_REQUIRED"); },
    getJobStatus: ({ uuid }) => request(`/api/jobs/${uuid}`),
    verifyOperatorPin: async ({ pin }) => {
      try {
        const result = await post<{ ok: boolean; operatorToken: string }>("/api/operator/login", { pin });
        operatorToken = result.operatorToken;
        return { ok: result.ok };
      } catch { return { ok: false }; }
    },
    getOpsStatus: getLocalHealth,
    getPrinters: () => request("/api/printers"),
    setPrinter: ({ deviceName }) => post("/api/settings", { printerDeviceName: deviceName }),
    testPrint: async () => {
      try { return await post("/api/printer/test"); }
      catch (error) { window.alert(error instanceof Error ? error.message : String(error)); return { ok: false }; }
    },
    listFailedJobs: () => request("/api/jobs/failed"),
    retryFailedJob: async ({ uuid }) => {
      if (!window.confirm("실제 출력된 매수를 확인했나요? 아직 접수되지 않은 나머지 매수를 다시 인쇄합니다. 오류 시 이미 출력됐을 수 있으니 프린터 대기열도 확인하세요.")) return { ok: false, message: "취소됨" };
      try { await post(`/api/jobs/${uuid}/retry`, { confirmed: true }); return { ok: true }; }
      catch (error) { return { ok: false, message: error instanceof Error ? error.message : String(error) }; }
    },
    restartApp: async () => { window.location.reload(); return { ok: true }; },
    getDisplays: async () => ({ displays: [{ index: 0, label: "현재 터치 화면", width: window.screen.width, height: window.screen.height }], currentIndex: 0 }),
    setDisplay: async () => ({ ok: false, message: "Windows에서 세로 터치 모니터로 창을 옮긴 뒤 전체화면을 눌러주세요." }),
    setFullscreen: async ({ fullscreen }) => {
      try {
        if (fullscreen) await document.documentElement.requestFullscreen();
        else if (document.fullscreenElement) await document.exitFullscreen();
        return { ok: true, fullscreen };
      } catch { return { ok: false, fullscreen: !!document.fullscreenElement }; }
    },
  };
}
