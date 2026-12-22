import { BoothPrint } from "./BoothPrint";
import { Home } from "./Home";
import { SelfLookup } from "./self/SelfLookup";
import { AiPreview, FrameChoices, Icon, OrderPreview, Wordmark } from "./Booth";
import { PhotoSelection, StickerEditor } from "./PhotoStudio";
import { SelfSlotOverlay } from "./FramePreview";
import { chooseSelfShot, SELF_SHOT_TOTAL, selfSlot } from "./shared/selfShots";
import { initialStep, previousFromQuantity, isAiFrame, modeFor, HAESOL_ID, SELF_FRAME_ID } from "./shared/flow";
import { CHIIKAWA_FRAME_ID } from "./shared/chiikawaFrame";
import { captureCameraFrame } from "./lib/captureFrame";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { asset } from "./design/asset";
import { BASIC_FRAME, composeChiikawaPrint, composeAnimalCrossingPrint, composeBioPrint, composeFinalImageBlob, composeSelfPrint } from "./lib/composeCanvas";
import { transformAnimalCrossingImage } from "./lib/acImageTransform";
import { transformBoothPhoto } from "./lib/boothPhoto";
import { hasWebAiKey, setWebAiKey } from "./lib/falClient";
import { startAudioCountdown } from "./lib/audioCountdown";
import { getSupabase, getSavedSupabaseConfig, saveSupabaseConfig } from "./lib/supabaseClient";
import { isLocalKiosk, isPublicBooth, connectLocalCamera, captureLocalOriginal, printLocalImage, getLocalHealth, type LocalHealth } from "./lib/localKiosk";
import type { AppStep, ChiikawaStyle, JobSnapshot, Session, Shot, StickerPlacement } from "./shared/types";

const SHOT_TOTAL = 6;
const SELECT_TOTAL = 4;
const SHOT_TOTAL_AC = 3;
const SELECT_TOTAL_AC = 1;
const COUNTDOWN_SECONDS = 5;
const GAP_SECONDS = 2;

function createShots(total: number): Shot[] {
  return Array.from({ length: total }, (_, index) => ({
    index,
    captured: false,
    previewUrl: null,
    localPath: null,
    selectedOrder: null
  }));
}

function revokeShotUrls(shots: Shot[]) {
  for (const shot of shots) {
    if (shot.previewUrl) {
      URL.revokeObjectURL(shot.previewUrl);
    }
  }
}

export function App() {
  const [step, setStep] = useState<AppStep>("MAIN");
  const [frameId, setFrameId] = useState("basic_001");
  const [selfFrameUrl, setSelfFrameUrl] = useState<string | null>(null);
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);
  // A new shoot always starts a new cache, even when the frame is unchanged.
  const boothResults = useRef(new Map<string, Blob>());
  const converting = useRef(false);
  const [chiikawaStyle, setChiikawaStyle] = useState<ChiikawaStyle>("human");
  const [copies, setCopies] = useState(1);
  const [designColor, setDesignColor] = useState("");
  /** 확정된(V 누른) 스티커 목록 */
  const [committedStickers, setCommittedStickers] = useState<StickerPlacement[]>([]);
  /** 현재 드래그/배치 중인 활성 스티커 (V/X 표시됨) */
  const [activeSticker, setActiveSticker] = useState<StickerPlacement | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [shots, setShots] = useState<Shot[]>(createShots(SHOT_TOTAL));
  const [loadingText, setLoadingText] = useState("사진을 합성하고 있어요…");
  const [currentShot, setCurrentShot] = useState(0);
  const [countdown, setCountdown] = useState(COUNTDOWN_SECONDS);
  const [gap, setGap] = useState(GAP_SECONDS);
  const [shootingPhase, setShootingPhase] = useState<"idle" | "countdown" | "capturing" | "gap" | "error">(
    "idle"
  );
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [lastCapturedUrl, setLastCapturedUrl] = useState<string | null>(null);
  const [showFlash, setShowFlash] = useState(false);
  const [job, setJob] = useState<JobSnapshot | null>(null);
  const [jobActive, setJobActive] = useState(false);
  /** Supabase 업로드 후 폴링에 사용 (storage 파일명) */
  const [printJobFilePath, setPrintJobFilePath] = useState<string | null>(null);
  /** 동숲: API 변환 결과 이미지 URL (blob: 또는 https) */
  const [transformedImageUrl, setTransformedImageUrl] = useState<string | null>(null);
  const [acTransformError, setAcTransformError] = useState<string | null>(null);
  /** 동숲: AC_RESULT 진입 즉시 백그라운드로 실행되는 인쇄 준비 Promise */
  const acPrintReadyRef = useRef<Promise<string> | null>(null);
  const [operatorOpen, setOperatorOpen] = useState(false);
  const [operatorUnlocked, setOperatorUnlocked] = useState(false);
  const [operatorPinInput, setOperatorPinInput] = useState("");
  const [operatorError, setOperatorError] = useState<string | null>(null);
  const [webAiReady, setWebAiReady] = useState(hasWebAiKey);
  const [sbUrlInput, setSbUrlInput] = useState("");
  const [sbKeyInput, setSbKeyInput] = useState("");
  const [sbSaveMsg, setSbSaveMsg] = useState<string | null>(null);
  const [changelogOpen, setChangelogOpen] = useState(false);
  const [opsStatus, setOpsStatus] = useState<{
    printerDeviceName: string;
    skipPrint: boolean;
    appEnv: string;
  } | null>(null);
  const [printers, setPrinters] = useState<Array<{ name: string; isDefault: boolean }>>([]);
  const [selectedPrinter, setSelectedPrinter] = useState<string>("");
  const [displays, setDisplays] = useState<Array<{ index: number; label: string; width: number; height: number }>>([]);
  const [selectedDisplay, setSelectedDisplay] = useState<number>(0);
  const [isFullscreen, setIsFullscreen] = useState(!!document.fullscreenElement);
  const [failedJobs, setFailedJobs] = useState<
    Array<{
      uuid: string;
      frameId: string;
      selectedIndexes: number[];
      copies: number;
      errorMessage: string;
      updatedAt: string;
    }>
  >([]);
  const [opsMessage, setOpsMessage] = useState<string | null>(null);
  const [localHealth, setLocalHealth] = useState<LocalHealth | null>(null);
  const [localLiveview, setLocalLiveview] = useState<string | null>(null);
  const capturePromisesRef = useRef(new Map<string, Promise<void>>());
  const retryCaptureRef = useRef(false);
  const printSubmittingRef = useRef(false);
  const shootingStartingRef = useRef(false);
  useEffect(() => {
    if (isLocalKiosk) void getLocalHealth().then(setLocalHealth).catch(() => undefined);
  }, []);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const shotsRef = useRef<Shot[]>(shots);
  const countdownSoundRef = useRef<HTMLAudioElement | null>(null);
  const shutterSoundRef = useRef<HTMLAudioElement | null>(null);

  const [connecting, setConnecting] = useState(false);
  const [muted, setMuted] = useState(false);
  const ai = isAiFrame(frameId);
  const selfFrame = frameId === SELF_FRAME_ID;
  const shotTotal = selfFrame ? SELF_SHOT_TOTAL : ai ? SHOT_TOTAL_AC : SHOT_TOTAL;
  const selectTotal = ai ? SELECT_TOTAL_AC : SELECT_TOTAL;
  const isChiikawa = frameId === CHIIKAWA_FRAME_ID;
  const mode = modeFor(frameId);

  // SelfLookup transfers ownership of its PNG on selection. Keep it for retakes.
  useEffect(() => () => {
    if (selfFrameUrl?.startsWith("blob:")) URL.revokeObjectURL(selfFrameUrl);
  }, [selfFrameUrl]);

  useEffect(() => () => {
    if (downloadUrl) URL.revokeObjectURL(downloadUrl);
  }, [downloadUrl]);

  useEffect(() => {
    if (countdownSoundRef.current) countdownSoundRef.current.muted = muted;
    if (shutterSoundRef.current) shutterSoundRef.current.muted = muted;
  }, [muted]);

  const selectedCount = useMemo(
    () => shots.filter((s) => s.selectedOrder !== null).length,
    [shots]
  );

  useEffect(() => {
    shotsRef.current = shots;
  }, [shots]);

  const selectedShots = useMemo(
    () =>
      [...shots]
        .filter((s) => s.selectedOrder !== null)
        .sort((a, b) => (a.selectedOrder ?? 0) - (b.selectedOrder ?? 0)),
    [shots]
  );

  const ensureCamera = async () => {
    if (isLocalKiosk) {
      try {
        await connectLocalCamera();
        setLocalHealth(await getLocalHealth());
        setCameraError(null);
        return true;
      } catch (error) {
        setCameraError(error instanceof Error ? error.message : "소니 카메라를 연결할 수 없습니다.");
        return false;
      }
    }
    if (streamRef.current) {
      return true;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 1280 },
          ...(isPublicBooth ? { facingMode: { ideal: "user" } } : {}),
          height: { ideal: 720 }
        },
        audio: false
      });
      streamRef.current = stream;
      setCameraError(null);
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => undefined);
      }
      return true;
    } catch (error) {
      setCameraError(isPublicBooth
        ? "브라우저에서 카메라 사용을 허용하고 다시 시도해 주세요."
        : "카메라 연결에 실패했습니다. 장치를 확인해주세요.");
      return false;
    }
  };

  const stopCamera = () => {
    if (!streamRef.current) {
      return;
    }
    for (const track of streamRef.current.getTracks()) {
      track.stop();
    }
    streamRef.current = null;
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  };

  const captureAndStoreShot = async (shotIndex: number) => {
    if (isLocalKiosk) {
      if (!session) throw new Error("SESSION_REQUIRED");
      const key = `${session.uuid}/${shotIndex}`;
      if (!capturePromisesRef.current.has(key)) {
        const retry = retryCaptureRef.current;
        retryCaptureRef.current = false;
        const capture = (async () => {
          const original = await captureLocalOriginal(session.uuid, shotIndex, retry);
          const response = await fetch(original.originalUrl);
          if (!response.ok) throw new Error("ORIGINAL_DOWNLOAD_FAILED");
          const image = await createImageBitmap(await response.blob());
          let canvas: HTMLCanvasElement;
          try { canvas = captureCameraFrame(image, image.width, image.height, 2400); }
          finally { image.close(); }
          const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error("PREVIEW_FAILED")), "image/jpeg", 0.96));
          const previewUrl = URL.createObjectURL(blob);
          setLastCapturedUrl(previewUrl);
          setShots(previous => previous.map(shot => shot.index === shotIndex
            ? { ...shot, captured: true, previewUrl, localPath: original.original }
            : shot));
        })();
        capturePromisesRef.current.set(key, capture);
        void capture.catch(() => capturePromisesRef.current.delete(key));
      }
      return capturePromisesRef.current.get(key)!;
    }
    const video = videoRef.current;
    if (!video || video.videoWidth === 0 || video.videoHeight === 0) {
      throw new Error("VIDEO_NOT_READY");
    }

    // Bound the worst-case PNG size without reducing normal 1280 × 720 video.
    const {videoWidth: w, videoHeight: h} = video;
    const edge = isPublicBooth && ai ? Math.min(1600, Math.max(w, h) * 1024 / Math.sqrt(w * h)) : Infinity;
    const canvas = captureCameraFrame(video, w, h, edge);

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (value) => {
          if (!value) {
            reject(new Error("BLOB_FAIL"));
            return;
          }
          resolve(value);
        },
        "image/png"
      );
    });

    const previewUrl = URL.createObjectURL(blob);
    let localPath: string | null = null;

    if (session && window.kioskApi?.saveShot) {
      const bytes = Array.from(new Uint8Array(await blob.arrayBuffer()));
      try {
        const saved = await window.kioskApi.saveShot({
          uuid: session.uuid,
          index: shotIndex,
          mime: blob.type,
          bytes
        });
        localPath = saved.localPath;
      } catch {
        localPath = null;
      }
    }

    setLastCapturedUrl(previewUrl);
    setShots((prev) => {
      const next = prev.map((shot) => ({ ...shot }));
      const target = next[shotIndex];
      if (!target) {
        return prev;
      }
      if (target.previewUrl) {
        URL.revokeObjectURL(target.previewUrl);
      }
      target.captured = true;
      target.previewUrl = previewUrl;
      target.localPath = localPath;
      return next;
    });
  };

  const toggleShot = (index: number) => {
    setAcTransformError(null);
    setShots((prev) => {
      if (selfFrame) return chooseSelfShot(prev, index);
      const selectCap = selectTotal;
      const next = prev.map((s) => ({ ...s }));
      const target = next[index];
      if (!target || !target.captured) {
        return prev;
      }

      if (target.selectedOrder !== null) {
        const removed = target.selectedOrder;
        target.selectedOrder = null;
        for (const shot of next) {
          if (shot.selectedOrder !== null && shot.selectedOrder > removed) {
            shot.selectedOrder -= 1;
          }
        }
      } else {
        if (selectCap === 1) {
          for (const s of next) {
            s.selectedOrder = null;
          }
          target.selectedOrder = 1;
          return next;
        }
        const currentCount = next.filter((s) => s.selectedOrder !== null).length;
        if (currentCount >= selectCap) {
          return prev;
        }
        target.selectedOrder = currentCount + 1;
      }
      return next;
    });
  };

  const chooseMode = (id: string) => {
    setFrameId(id);
    setStep(initialStep(id, isPublicBooth));
  };

  const previousQuantity = () => {
    const target = previousFromQuantity(frameId);
    if (target === "MAIN") return resetFlow();
    if (target === "SELF_LOOKUP") setSelfFrameUrl(null);
    setStep(target);
  };

  const startShooting = async () => {
    if (shootingStartingRef.current) return;
    shootingStartingRef.current = true;
    setConnecting(true);
    try {
      if (!await ensureCamera()) return;
      // Create exactly one session per shoot, with the final frame and copy count.
      const next = window.kioskApi?.createSession
        ? await window.kioskApi.createSession({ frameId, copies })
        : { uuid: crypto.randomUUID(), frameId, copies, createdAt: new Date().toISOString() };
      setSession(next);
    } catch (error) {
      stopCamera();
      setCameraError(error instanceof Error ? error.message : "촬영을 준비할 수 없어요. 다시 시도해 주세요.");
      return;
    } finally {
      shootingStartingRef.current = false;
      setConnecting(false);
    }
    revokeShotUrls(shotsRef.current);
    boothResults.current.clear();
    capturePromisesRef.current.clear();
    retryCaptureRef.current = false;
    setShots(createShots(shotTotal));
    setDesignColor("");
    setLastCapturedUrl(null);
    setShowFlash(false);
    setCommittedStickers([]);
    setActiveSticker(null);
    setAcTransformError(null);
    if (transformedImageUrl?.startsWith("blob:")) URL.revokeObjectURL(transformedImageUrl);
    setTransformedImageUrl(null);
    acPrintReadyRef.current = null;
    setStep(isAiFrame(frameId) ? "AC_SHOOTING" : "SHOOTING");
    setCurrentShot(1);
    setCountdown(COUNTDOWN_SECONDS);
    setGap(GAP_SECONDS);
    setShootingPhase("countdown");
  };

  const startJob = async (overrideFrameId?: string) => {
    if (!session) {
      return;
    }
    const selectedIndexes = selectedShots.map((shot) => shot.index);
    if (selectedIndexes.length !== SELECT_TOTAL) {
      return;
    }
    const effectiveFrameId = overrideFrameId ?? frameId;
    const allStickers = activeSticker ? [...committedStickers, activeSticker] : committedStickers;

    const supabase = isLocalKiosk || isPublicBooth ? null : getSupabase();

    if (isLocalKiosk || isPublicBooth || supabase) {
      const urls = selectedShots.map((s) => s.previewUrl).filter((u): u is string => !!u);

      if (urls.length !== SELECT_TOTAL) {
        console.error("[startJob] ❌ 사진 URL 부족 → SHOT_NOT_FOUND");
        setJob({
          uuid: session.uuid,
          status: "FAILED_PRINT",
          progress: 100,
          errorMessage: "SHOT_NOT_FOUND"
        });
        setStep("PRINTING");
        return;
      }
      if (printSubmittingRef.current) return;
      printSubmittingRef.current = true;
      try {
        setStep("LOADING");
        setLoadingText("사진을 합성하고 있어요…");
        setJob({ uuid: session.uuid, status: "COMPOSING", progress: 10 });

        const blob = effectiveFrameId === SELF_FRAME_ID
          ? await composeSelfPrint(urls, selfFrameUrl)
          : effectiveFrameId.startsWith("bh_bio")
            ? await composeBioPrint(urls, effectiveFrameId as "bh_bio_black" | "bh_bio_pink")
            : await composeFinalImageBlob(urls, effectiveFrameId, allStickers);

        if (isPublicBooth) {
          setDownloadUrl(URL.createObjectURL(blob));
          setJob(null);
          setStep("END");
          return;
        }
        if (isLocalKiosk) {
          await printLocalImage(session.uuid, copies, blob);
          setPrintJobFilePath(null);
          setJob({ uuid: session.uuid, status: "QUEUED", progress: 45 });
          setJobActive(true);
          return;
        }
        if (!supabase) throw new Error("SUPABASE_NOT_CONFIGURED");

        const filePath = `${session.uuid}.png`;

        const { data: upData, error: upErr } = await supabase.storage.from("photos").upload(filePath, blob, {
          contentType: "image/png",
          upsert: true
        });
        if (upErr) {
          console.error("[startJob] ❌ Storage 업로드 실패:", upErr.message, upErr);
          throw upErr;
        }

        const { data: insData, error: insErr } = await supabase.from("print_jobs").insert({
          file_path: filePath,
          copies,
          status: "pending"
        }).select();
        if (insErr) {
          console.error("[startJob] ❌ print_jobs INSERT 실패:", insErr.message, insErr);
          throw insErr;
        }

        setPrintJobFilePath(filePath);
        setLoadingText("업로드 완료. 인쇄를 준비하고 있어요…");
        setJob({ uuid: session.uuid, status: "QUEUED", progress: 30 });
        setJobActive(true);

      } catch (e) {
        console.error("[startJob] ❌ 전체 오류:", e);
        setJob({
          uuid: session.uuid,
          status: "FAILED_PRINT",
          progress: 100,
          errorMessage: e instanceof Error ? e.message : "JOB_START_FAILED"
        });
        setStep("PRINTING");
        setJobActive(false);
      } finally {
        printSubmittingRef.current = false;
      }
      return;
    }

    // The legacy index-only print path cannot carry a custom PNG overlay.
    if (effectiveFrameId !== SELF_FRAME_ID && window.kioskApi?.startJob) {
      try {
        await window.kioskApi.startJob({
          uuid: session.uuid,
          selectedIndexes,
          copies
        });
        setStep("LOADING");
        setLoadingText("사진을 합성하고 있어요…");
        setJobActive(true);
      } catch {
        setJob({
          uuid: session.uuid,
          status: "FAILED_PRINT",
          progress: 100,
          errorMessage: "JOB_START_FAILED"
        });
        setStep("PRINTING");
        setJobActive(false);
      }
      return;
    }

    setJob({
      uuid: session.uuid,
      status: "FAILED_PRINT",
      progress: 100,
      errorMessage: "SUPABASE_NOT_CONFIGURED"
    });
    setStep("PRINTING");
    setJobActive(false);
  };

  /** 동숲: 선택 1장 → 변환 API → 결과 화면 */
  const runAcTransform = async () => {
    if (!session) {
      return;
    }
    if (selectedCount !== SELECT_TOTAL_AC) {
      return;
    }
    const shot = shots.find((s) => s.selectedOrder !== null);
    if (!shot?.previewUrl || converting.current) {
      return;
    }
    converting.current = true;
    setAcTransformError(null);
    setStep("AC_TRANSFORMING");
    setLoadingText(frameId === CHIIKAWA_FRAME_ID ? "치이카와 스타일로 변환 중…" : "동물의 숲 스타일로 변환 중…");
    setJob({ uuid: session.uuid, status: "COMPOSING", progress: 5 });
    try {
      if (isPublicBooth) {
        const source = shot.previewUrl;
        let photo = boothResults.current.get(source);
        if (!photo) {
          photo = await transformBoothPhoto(source, isChiikawa ? chiikawaStyle : "forest");
          boothResults.current.set(source, photo);
        }
        setLoadingText("프레임을 입히고 있어요…");
        const url = URL.createObjectURL(photo);
        try {
          const compose = isChiikawa ? composeChiikawaPrint : composeAnimalCrossingPrint;
          setDownloadUrl(URL.createObjectURL(await compose(url)));
        } catch {
          throw new Error("프레임을 불러오지 못했어요. 같은 사진을 다시 누르면 변환 결과를 재사용해요.");
        } finally {
          URL.revokeObjectURL(url);
        }
        setJob(null);
        setStep("END");
        return;
      }
      const outUrl = await transformAnimalCrossingImage(shot.previewUrl, frameId === CHIIKAWA_FRAME_ID ? "chiikawa" : "ac", chiikawaStyle, session.uuid);
      /** blob: URL 중복 선택 시 새 탭 문제 방지: 이전 동숲 결과만 해제 */
      if (transformedImageUrl?.startsWith("blob:")) {
        URL.revokeObjectURL(transformedImageUrl);
      }
      setTransformedImageUrl(outUrl);
      setJob({ uuid: session.uuid, status: "QUEUED", progress: 35 });

      /** 인쇄 준비(합성 + Supabase 업로드)를 백그라운드에서 미리 시작 */
      const supabase = isLocalKiosk ? null : getSupabase();
      if (!isLocalKiosk && supabase && session) {
        const sid = session.uuid;
        acPrintReadyRef.current = (async () => {
          const blob = await (frameId === CHIIKAWA_FRAME_ID ? composeChiikawaPrint : composeAnimalCrossingPrint)(outUrl);
          const filePath = `${sid}-${crypto.randomUUID()}.png`;
          const { error } = await supabase.storage.from("photos").upload(filePath, blob, {
            contentType: "image/png",
            upsert: true,
          });
          if (error) throw error;
          return filePath;
        })();
        void acPrintReadyRef.current.catch(() => undefined);
      }

      setStep("AC_RESULT");
    } catch (e) {
      setAcTransformError(e instanceof Error ? e.message : "TRANSFORM_FAILED");
      setStep("AC_SELECT");
      setJob(null);
      acPrintReadyRef.current = null;
    } finally {
      converting.current = false;
    }
  };

  /** 동숲 결과 이미지 + 프레임 합성 후 인쇄 큐와 동일 */
  const startAcPrintJob = async () => {
    if (!session || !transformedImageUrl) {
      return;
    }
    if (isLocalKiosk) {
      if (printSubmittingRef.current) return;
      printSubmittingRef.current = true;
      setStep("LOADING");
      setLoadingText("인쇄용 이미지를 준비하고 있어요…");
      try {
        const blob = await (frameId === CHIIKAWA_FRAME_ID ? composeChiikawaPrint : composeAnimalCrossingPrint)(transformedImageUrl);
        await printLocalImage(session.uuid, copies, blob);
        setPrintJobFilePath(null);
        setJob({ uuid: session.uuid, status: "QUEUED", progress: 45 });
        setJobActive(true);
      } catch (error) {
        setJob({ uuid: session.uuid, status: "FAILED_PRINT", progress: 100, errorMessage: String(error) });
        setStep("PRINTING");
      } finally { printSubmittingRef.current = false; }
      return;
    }
    const supabase = isLocalKiosk ? null : getSupabase();
    if (!supabase) {
      setJob({
        uuid: session.uuid,
        status: "FAILED_PRINT",
        progress: 100,
        errorMessage: "SUPABASE_NOT_CONFIGURED",
      });
      setStep("PRINTING");
      return;
    }
    setAcTransformError(null);
    setStep("LOADING");
    setLoadingText("인쇄용 이미지를 준비하고 있어요…");
    setJob({ uuid: session.uuid, status: "COMPOSING", progress: 55 });
    try {
      /** 백그라운드에서 미리 업로드가 끝났으면 즉시 filePath를 받고, 아직 진행 중이면 여기서 기다림 */
      const filePath = acPrintReadyRef.current
        ? await acPrintReadyRef.current
        : await (async () => {
            const blob = await (frameId === CHIIKAWA_FRAME_ID ? composeChiikawaPrint : composeAnimalCrossingPrint)(transformedImageUrl);
            const fp = `${session.uuid}-${crypto.randomUUID()}.png`;
            const { error } = await supabase.storage.from("photos").upload(fp, blob, {
              contentType: "image/png",
              upsert: true,
            });
            if (error) throw error;
            return fp;
          })();
      acPrintReadyRef.current = null;

      const { error: insErr } = await supabase.from("print_jobs").insert({
        file_path: filePath,
        copies,
        status: "pending",
      });
      if (insErr) throw insErr;

      setPrintJobFilePath(filePath);
      setLoadingText("업로드 완료. 인쇄를 준비하고 있어요…");
      setJob({ uuid: session.uuid, status: "QUEUED", progress: 60 });
      setJobActive(true);
    } catch (e) {
      acPrintReadyRef.current = null;
      setJob({
        uuid: session.uuid,
        status: "FAILED_PRINT",
        progress: 100,
        errorMessage: e instanceof Error ? e.message : "AC_PRINT_PREP_FAILED",
      });
      setStep("PRINTING");
      setJobActive(false);
    }
  };

  const resetFlow = () => {
    if (transformedImageUrl?.startsWith("blob:")) {
      URL.revokeObjectURL(transformedImageUrl);
    }
    setTransformedImageUrl(null);
    setAcTransformError(null);
    acPrintReadyRef.current = null;
    capturePromisesRef.current.clear();
    retryCaptureRef.current = false;
    revokeShotUrls(shots);
    setStep("MAIN");
    setFrameId("basic_001");
    setSelfFrameUrl(null);
    setDownloadUrl(null);
    boothResults.current.clear();
    setChiikawaStyle("human");
    setSession(null);
    setCopies(1);
    setDesignColor("");
    setCommittedStickers([]);
    setActiveSticker(null);
    setShots(createShots(SHOT_TOTAL));
    setLoadingText("사진을 합성하고 있어요…");
    setCurrentShot(0);
    setCountdown(COUNTDOWN_SECONDS);
    setGap(GAP_SECONDS);
    setShootingPhase("idle");
    setCameraError(null);
    setLastCapturedUrl(null);
    setShowFlash(false);
    setJob(null);
    setJobActive(false);
    setPrintJobFilePath(null);
    stopCamera();
  };

  const goHome = () => {
    const busy = connecting || step === "SHOOTING" || step === "AC_SHOOTING" ||
      step === "LOADING" || step === "AC_TRANSFORMING" || step === "PRINTING";
    if (busy) {
      const message = isPublicBooth ? "홈으로 이동하면 촬영한 사진이 사라져요. 이동할까요?"
        : step === "PRINTING" || step === "LOADING"
        ? "홈으로 이동할까요? 이미 접수된 인쇄는 계속 진행될 수 있습니다."
        : "진행 중인 촬영·변환을 종료하고 홈으로 이동할까요?";
      if (!window.confirm(message)) return;
    }
    if (!busy) { resetFlow(); return; }
    stopCamera();
    // Discard pending async callbacks so they cannot reopen an old session.
    window.location.reload();
  };

  const openOperatorPanel = async () => {
    setOperatorOpen(true);
    setOperatorUnlocked(false);
    setOperatorPinInput("");
    setOperatorError(null);
    setSbSaveMsg(null);
    if (isLocalKiosk) setLocalHealth(await getLocalHealth().catch(() => null));
    const saved = getSavedSupabaseConfig();
    setSbUrlInput(saved.url);
    setSbKeyInput(saved.anonKey);
    if (!window.kioskApi) {
      setOpsStatus({ printerDeviceName: "-", skipPrint: false, appEnv: "web (Vercel)" });
      setPrinters([]);
      setDisplays([]);
      return;
    }
    try {
      const status = await window.kioskApi.getOpsStatus();
      setOpsStatus(status);
      setSelectedPrinter(status.printerDeviceName);
      const printerList = await window.kioskApi.getPrinters();
      setPrinters(printerList.printers);
    } catch {
      setOpsStatus(null);
      setPrinters([]);
    }
    try {
      const dispInfo = await window.kioskApi.getDisplays();
      setDisplays(dispInfo.displays);
      setSelectedDisplay(dispInfo.currentIndex);
    } catch {
      setDisplays([]);
    }
  };

  const closeOperatorPanel = () => {
    setOperatorOpen(false);
    setOperatorUnlocked(false);
    setOperatorPinInput("");
    setOperatorError(null);
    setOpsMessage(null);
  };

  const refreshFailedJobs = async () => {
    if (!window.kioskApi?.listFailedJobs) {
      setFailedJobs([]);
      return;
    }
    try {
      const result = await window.kioskApi.listFailedJobs();
      setFailedJobs(result.jobs);
    } catch {
      setFailedJobs([]);
    }
  };

  const WEB_OPERATOR_PIN = import.meta.env.VITE_OPERATOR_PIN;

  const submitOperatorPin = async () => {
    if (!window.kioskApi?.verifyOperatorPin) {
      if (!WEB_OPERATOR_PIN) { setOperatorError("웹 운영자 PIN을 먼저 설정해 주세요."); return; }
      if (operatorPinInput !== WEB_OPERATOR_PIN) {
        setOperatorError("PIN이 올바르지 않습니다.");
        return;
      }
      setOperatorUnlocked(true);
      setOperatorError(null);
      return;
    }
    const result = await window.kioskApi.verifyOperatorPin({ pin: operatorPinInput });
    if (!result.ok) {
      setOperatorError("PIN이 올바르지 않습니다.");
      return;
    }
    setOperatorUnlocked(true);
    setOperatorError(null);
    await refreshFailedJobs();
    try {
      if (window.kioskApi?.getPrinters) {
        const printerList = await window.kioskApi.getPrinters();
        setPrinters(printerList.printers);
      }
    } catch {
      setPrinters([]);
    }
  };

  useEffect(() => {
    if (step !== "SHOOTING" && step !== "AC_SHOOTING") {
      stopCamera();
    }
  }, [step]);

  useEffect(() => {
    if (!isLocalKiosk || (step !== "SHOOTING" && step !== "AC_SHOOTING")) return;
    let cancelled = false;
    let currentUrl: string | null = null;
    let timer = 0;
    const frame = async () => {
      try {
        const response = await fetch(`/api/camera/live.jpg?t=${Date.now()}`);
        if (response.ok) {
          const url = URL.createObjectURL(await response.blob());
          if (cancelled) URL.revokeObjectURL(url);
          else {
            if (currentUrl) URL.revokeObjectURL(currentUrl);
            currentUrl = url;
            setLocalLiveview(url);
          }
        }
      } catch { /* A shutter/download temporarily pauses SDK live view. */ }
      if (!cancelled) timer = window.setTimeout(frame, 120);
    };
    void frame();
    return () => { cancelled = true; window.clearTimeout(timer); if (currentUrl) URL.revokeObjectURL(currentUrl); setLocalLiveview(null); };
  }, [step]);

  useEffect(() => {
    if (isPublicBooth) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey && event.altKey && event.key.toLowerCase() === "o") {
        event.preventDefault();
        void openOperatorPanel();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (!videoRef.current || !streamRef.current) {
      return;
    }
    videoRef.current.srcObject = streamRef.current;
    void videoRef.current.play().catch(() => undefined);
  }, [step]);

  useEffect(() => {
    return () => {
      revokeShotUrls(shotsRef.current);
      stopCamera();
    };
  }, []);

  useEffect(() => {
    countdownSoundRef.current = new Audio(asset("sounds/카운트다운.mp3"));
    shutterSoundRef.current   = new Audio(asset("sounds/촬영.mp3"));
    return () => {
      countdownSoundRef.current?.pause();
      shutterSoundRef.current?.pause();
      countdownSoundRef.current = null;
      shutterSoundRef.current   = null;
    };
  }, []);

  useEffect(() => {
    if ((step === "SHOOTING" || step === "AC_SHOOTING") && shootingPhase === "countdown") {
      const snd = countdownSoundRef.current;
      if (snd) {
        const chiikawa = frameId === CHIIKAWA_FRAME_ID;
        snd.src = asset(chiikawa ? "sounds/chiikawa-countdown.m4a" : step === "AC_SHOOTING" ? "sounds/ac-countdown.mp3" : "sounds/카운트다운.mp3");
        snd.load();
        snd.currentTime = 0;
        snd.playbackRate = !chiikawa && step === "AC_SHOOTING" ? 1.5 : 1.0;
        if (chiikawa) {
          return startAudioCountdown(snd, setCountdown, () => setShootingPhase("capturing"));
        }
        void snd.play().catch(() => undefined);
      }
    }
  }, [shootingPhase, step, frameId]);

  useEffect(() => {
    if (step !== "SHOOTING" && step !== "AC_SHOOTING") {
      countdownSoundRef.current?.pause();
      shutterSoundRef.current?.pause();
    }
  }, [step]);

  useEffect(() => {
    if (shootingPhase === "capturing") {
      setShowFlash(true);
      const t = window.setTimeout(() => setShowFlash(false), 450);
      const snd = shutterSoundRef.current;
      if (snd && frameId !== CHIIKAWA_FRAME_ID) {
        snd.currentTime = 0;
        void snd.play().catch(() => undefined);
      }
      return () => window.clearTimeout(t);
    }
    setShowFlash(false);
  }, [shootingPhase, frameId]);

  useEffect(() => {
    if (step !== "SHOOTING" && step !== "AC_SHOOTING") {
      return;
    }

    const shotCap = shotTotal;
    const selectStep: AppStep = isAiFrame(frameId) ? "AC_SELECT" : "SELECT";

    if (shootingPhase === "countdown") {
      // Chiikawa uses the recording's playback clock, including its shutter at 5s.
      if (frameId === CHIIKAWA_FRAME_ID) return;
      if (countdown > 0) {
        const timeout = window.setTimeout(() => {
          setCountdown((value) => value - 1);
        }, 1000);
        return () => window.clearTimeout(timeout);
      }
      setShootingPhase("capturing");
      return;
    }

    if (shootingPhase === "capturing") {
      void (async () => {
        try {
          await captureAndStoreShot(currentShot - 1);
          setCameraError(null);
        } catch (error) {
          setCameraError(isLocalKiosk ? String(error) : "촬영 저장에 실패했습니다. 운영자를 불러주세요.");
          setShootingPhase("error");
          return;
        }
        setGap(GAP_SECONDS);
        setShootingPhase("gap");
      })();
      return;
    }

    if (shootingPhase === "gap") {
      if (gap > 0) {
        const timeout = window.setTimeout(() => {
          setGap((value) => value - 1);
        }, 1000);
        return () => window.clearTimeout(timeout);
      }
      if (currentShot >= shotCap) {
        setStep(selectStep);
        setShootingPhase("idle");
        return;
      }
      setCurrentShot((value) => value + 1);
      setCountdown(COUNTDOWN_SECONDS);
      setShootingPhase("countdown");
    }
  }, [step, shootingPhase, countdown, gap, currentShot, frameId]);

  useEffect(() => {
    if (!jobActive || !session) {
      return;
    }

    const supabase = isLocalKiosk ? null : getSupabase();
    if (printJobFilePath) {
      if (!supabase) {
        setJob({
          uuid: session.uuid,
          status: "FAILED_PRINT",
          progress: 100,
          errorMessage: "SUPABASE_NOT_CONFIGURED"
        });
        setStep("PRINTING");
        setJobActive(false);
        return;
      }

      const timer = window.setInterval(async () => {
        try {
          const { data, error } = await supabase
            .from("print_jobs")
            .select("status, error_message")
            .eq("file_path", printJobFilePath)
            .maybeSingle();

          if (error) {
            console.error("[polling] ❌ SELECT 오류:", error.message, error);
            throw error;
          }
          if (!data) {
            console.warn("[polling] ⚠️ 아직 레코드 없음 (data=null)");
            return;
          }

          const st = data.status;

          if (st === "pending") {
            setStep("LOADING");
            setLoadingText("인쇄 대기 중…");
            setJob({ uuid: session.uuid, status: "QUEUED", progress: 40 });
          }
          if (st === "printing") {
            setStep("PRINTING");
            setJob({ uuid: session.uuid, status: "PRINTING", progress: 75 });
          }
          if (st === "done") {

            setJob({ uuid: session.uuid, status: "DONE", progress: 100 });
            setStep("END");
            setJobActive(false);
          }
          if (st === "failed") {
            console.error("[polling] ❌ 인쇄 실패:", data.error_message);
            setJob({
              uuid: session.uuid,
              status: "FAILED_PRINT",
              progress: 100,
              errorMessage: data.error_message ?? "PRINT_FAILED"
            });
            setStep("PRINTING");
            setJobActive(false);
          }
        } catch (e) {
          console.error("[polling] ❌ 폴링 오류 → 중단:", e);
          setJob({
            uuid: session.uuid,
            status: "FAILED_PRINT",
            progress: 100,
            errorMessage: "JOB_STATUS_POLL_FAILED"
          });
          setStep("PRINTING");
          setJobActive(false);
        }
      }, 500);

      return () => window.clearInterval(timer);
    }

    const kiosk = window.kioskApi;
    if (!kiosk?.getJobStatus) {
      return;
    }

    const timer = window.setInterval(async () => {
      try {
        const status = await kiosk.getJobStatus({ uuid: session.uuid });
        if (!status) {
          return;
        }
        setJob(status);

        if (status.status === "QUEUED" || status.status === "COMPOSING") {
          setStep("LOADING");
          setLoadingText(
            status.progress < 45 ? "사진을 합성하고 있어요…" : "인쇄를 준비하고 있어요…"
          );
        }
        if (status.status === "PRINTING") {
          setStep("PRINTING");
        }
        if (status.status === "DONE") {
          setStep("END");
          setJobActive(false);
        }
        if (status.status === "FAILED_PRINT") {
          setStep("PRINTING");
          setJobActive(false);
        }
      } catch {
        setJob({
          uuid: session.uuid,
          status: "FAILED_PRINT",
          progress: 100,
          errorMessage: "JOB_STATUS_POLL_FAILED"
        });
        setStep("PRINTING");
        setJobActive(false);
      }
    }, 500);

    return () => window.clearInterval(timer);
  }, [jobActive, session, printJobFilePath]);

  const shooting = step === "SHOOTING" || step === "AC_SHOOTING";
  const selecting = step === "SELECT" || step === "AC_SELECT";
  const guiding = step === "CAMERA_GUIDE" || step === "AC_CAMERA_GUIDE";
  const choosing = step === "FRAME_CONFIRM" || step === "CHIIKAWA_STYLE_SELECT";
  const failed = step === "PRINTING" && job?.status === "FAILED_PRINT";
  const guideStep = ai ? "AC_CAMERA_GUIDE" : "CAMERA_GUIDE";
  const afterFrame = () => setStep(isPublicBooth ? guideStep : "QUANTITY");
  const finishLabel = isPublicBooth ? "사진 완성하기" : "인쇄하기";
  const aiReady = isPublicBooth && ai && boothResults.current.has(selectedShots[0]?.previewUrl || "");
  const testMode = isLocalKiosk && !!localHealth?.skipPrint;
  const showingShot = shootingPhase === "gap" && !!lastCapturedUrl;
  const slotIndex = selfSlot(Math.max(0, currentShot - 1));
  const slot = BASIC_FRAME.slots[slotIndex];
  const title = choosing ? (isChiikawa ? "캐릭터 스타일을 골라주세요" : "프레임 색상을 골라주세요")
    : step === "QUANTITY" ? "몇 장 인쇄할까요?"
    : guiding ? "촬영을 준비해 주세요"
    : shooting ? `촬영 ${currentShot} / ${shotTotal}`
    : selecting ? (selfFrame ? "칸마다 한 장씩 골라요" : `사진 ${selectTotal}장을 골라주세요`)
    : step === "DESIGN" ? "네 컷을 꾸며보세요"
    : step === "AC_RESULT" ? "완성된 사진을 확인해 주세요"
    : "";
  const actions = (back: () => void, next: () => void, label = "다음", disabled = false, prev = "이전") =>
    <footer className="stage-actions">
      <button className="secondary" onClick={back} disabled={connecting}><Icon name="back"/>{prev}</button>
      <button className="primary" onClick={next} disabled={disabled || connecting}>{label}<Icon name="arrow"/></button>
    </footer>;

  return (
    <div className="app-viewport">
      <main className={step === "MAIN" ? "booth home" : "booth stage"} data-step={step} aria-hidden={operatorOpen || undefined}>
        <header className="topbar">
          <div className="brand"><Wordmark/></div>
          {step === "MAIN" ? <h1>프레임을 골라주세요</h1> : <span className="mode-label">{mode.title}</span>}
          <div className="utilities">
            {testMode && step === "MAIN" && <span className="test-flag">테스트 · 인쇄 꺼짐</span>}
            {step !== "MAIN" && <button onClick={goHome} aria-label="홈으로"><Icon name="home"/></button>}
            {step === "MAIN" && <button aria-label={muted ? "소리 켜기" : "소리 끄기"} onClick={() => setMuted(v => !v)}><Icon name={muted ? "mute" : "sound"}/></button>}
            {!isPublicBooth && (step === "MAIN" || isLocalKiosk || failed) &&
              <button aria-label="운영자 설정" onClick={() => void openOperatorPanel()}><Icon name="gear"/></button>}
          </div>
        </header>

        {step === "MAIN" ? <Home onSelect={chooseMode}/> : <>
          {title && <div className="stage-heading">
            <h1 aria-live="polite">{title}</h1>
            {shooting && selfFrame && <strong>{slotIndex + 1}번 칸</strong>}
            {selecting && <strong aria-live="polite">{selectedCount} / {selectTotal}</strong>}
          </div>}
          <div className="stage-body" key={step}>
            {step === "SELF_LOOKUP" && <SelfLookup onBack={resetFlow} onSelect={imageUrl => {
              setSelfFrameUrl(imageUrl);
              afterFrame();
            }}/>}
            {choosing && <FrameChoices frameId={frameId} style={chiikawaStyle}
              onChange={id => isChiikawa ? setChiikawaStyle(id as ChiikawaStyle) : setFrameId(id)}/>}
            {step === "QUANTITY" && <div className="order">
              <OrderPreview frameId={frameId} style={chiikawaStyle} selfFrameUrl={selfFrameUrl}/>
              <section className="counter" aria-label="인쇄 매수">
                <h2>인쇄 매수</h2>
                <div className="stepper">
                  <button aria-label="한 장 줄이기" onClick={() => setCopies(v => Math.max(1, v - 1))} disabled={copies <= 1}><Icon name="minus"/></button>
                  <output>{copies}<small>장</small></output>
                  <button aria-label="한 장 늘리기" onClick={() => setCopies(v => Math.min(4, v + 1))} disabled={copies >= 4}><Icon name="plus"/></button>
                </div>
                <p>한 번에 최대 4장까지 인쇄할 수 있어요.</p>
              </section>
            </div>}

            {guiding && <div className="guide">
              <img src={asset(mode.theme === "bio" ? "mascots/cha-bio.png" : "mascots/haesol.png")} alt=""/>
              <div>
                <h2>총 <em>{shotTotal}장</em>을 촬영해요</h2>
                <p>카메라를 보고 포즈를 잡아주세요.<br/>한 컷마다 {COUNTDOWN_SECONDS}초를 센 뒤 자동으로 찍어요.</p>
                <p>{selfFrame ? "1번부터 4번 칸까지 순서대로 두 번 찍고, 칸마다 한 장씩 골라주세요."
                  : ai ? isPublicBooth
                    ? "AI 변환하기를 누르면 고른 한 장만 fal.ai와 Google에 보내요. 완성된 사진은 PNG로 저장할 수 있어요."
                    : "고른 한 장은 AI 변환을 위해 외부 서비스로 전송돼요."
                  : "촬영이 끝나면 마음에 드는 4장을 골라주세요."}</p>
                {isPublicBooth && !ai && <p>촬영한 사진은 이 기기에서만 처리해요. 완성한 네 컷은 PNG로 저장할 수 있어요.</p>}
                {cameraError && <p role="alert" className="errorText">{cameraError}</p>}
              </div>
            </div>}
            {shooting && <div className="capture">
              <div className={"viewfinder " + mode.theme}
                style={selfFrame ? { "--ratio": slot.w / slot.h } as CSSProperties : undefined}>
                {isLocalKiosk ? (localLiveview && <img className="live" src={localLiveview} alt="카메라 실시간 화면" hidden={showingShot}/>) :
                  <video className="live" ref={videoRef} autoPlay muted playsInline hidden={showingShot}/>}
                {showingShot && <img src={lastCapturedUrl!} alt="방금 찍은 사진"/>}
                {selfFrame && selfFrameUrl && <SelfSlotOverlay src={selfFrameUrl} index={slotIndex}/>}
                {showFlash && <div className="flash"/>}
              </div>
              <div className="capture-status" role="status">
                {shootingPhase === "countdown" && <strong>{countdown || <Icon name="camera"/>}</strong>}
                {shootingPhase === "gap" && <p>{currentShot === shotTotal ? "촬영을 마쳤어요" : `다음 촬영까지 ${gap}초`}</p>}
                {shootingPhase === "capturing" && <p>사진을 저장하고 있어요</p>}
                {cameraError && <p className="errorText">{cameraError}</p>}
                {shootingPhase === "error" && <button className="primary" onClick={async () => {
                  if (isLocalKiosk && !window.confirm("이미 찍힌 사진이 있는지 확인해 주세요. 이번 컷을 다시 촬영할까요?")) return;
                  if (isLocalKiosk && !await ensureCamera()) return;
                  retryCaptureRef.current = true;
                  if (session) capturePromisesRef.current.delete(`${session.uuid}/${currentShot - 1}`);
                  setCameraError(null); setCountdown(COUNTDOWN_SECONDS); setShootingPhase("countdown");
                }}>다시 촬영</button>}
              </div>
            </div>}
            {selecting && <PhotoSelection frameId={frameId} selfFrameUrl={selfFrameUrl} shots={shots} selectedShots={selectedShots}
              onToggle={toggleShot} error={acTransformError}/>}
            {step === "DESIGN" && <StickerEditor selectedShots={selectedShots} color={designColor} onColor={setDesignColor}
              stickers={committedStickers} onStickers={setCommittedStickers} active={activeSticker} onActive={setActiveSticker}/>}
            {step === "AC_RESULT" && transformedImageUrl && <AiPreview imageUrl={transformedImageUrl} chiikawa={isChiikawa}/>}
            {(step === "LOADING" || step === "AC_TRANSFORMING" || step === "PRINTING" || step === "END") &&
              <section className="status" role="status">
                {isPublicBooth && failed ? <>
                  <h1>사진을 완성하지 못했어요</h1>
                  <p>고른 사진은 그대로 있어요. 사진을 확인한 후 다시 시도해 주세요.</p>
                  <button className="primary" onClick={() => setStep(frameId === HAESOL_ID ? "DESIGN" : "SELECT")}>돌아가기</button>
                </> : isPublicBooth && downloadUrl && step === "END" ? <>
                  <h1>{ai ? "AI 사진이 완성됐어요" : "네 컷이 완성됐어요"}</h1>
                  <img className="booth-result" src={downloadUrl} alt="완성된 해솔네컷"/>
                  <p>처음으로 돌아가면 사진이 사라져요. 먼저 저장해 주세요.</p>
                  <div className="booth-save">
                    <BoothPrint key={downloadUrl} url={downloadUrl}/>
                    {ai ? <button className="secondary" onClick={() => { setDownloadUrl(null); setStep("AC_SELECT"); }}>사진 선택</button>
                      : <button className="secondary" onClick={resetFlow}>처음으로</button>}
                    <a className="primary" download={`해솔네컷-${session?.uuid.slice(0, 8)}.png`} href={downloadUrl}>사진 저장</a>
                  </div>
                </> : failed ? <>
                  <strong className="status-icon failure">!</strong>
                  <h1>인쇄를 확인해 주세요</h1>
                  <p className="errorText">{job?.errorMessage === "SUPABASE_NOT_CONFIGURED"
                    ? "인쇄 서버가 연결되지 않았어요. 운영자에게 문의해 주세요."
                    : job?.errorMessage === "SELF_FRAME_INVALID" ? "셀프 프레임을 불러오지 못했어요. 프레임을 다시 확인해 주세요."
                    : job?.errorMessage?.startsWith("SHOT_NOT_FOUND") ? "선택한 사진을 찾지 못했어요. 다시 촬영해 주세요."
                    : job?.errorMessage || "프린터 상태를 확인해 주세요."}</p>
                  <button className="primary" onClick={() => void openOperatorPanel()}>운영자 설정</button>
                </> : step === "END" ? <>
                  <strong className="status-icon"><Icon name="check"/></strong>
                  <h1>{testMode ? "테스트를 마쳤어요" : isLocalKiosk ? "프린터로 전송했어요" : "인쇄가 끝났어요"}</h1>
                  <p>{testMode ? "사진을 저장했고 실제 인쇄는 생략했어요." : "출력된 사진을 챙겨주세요."}</p>
                  <button className="primary" onClick={resetFlow}>처음으로<Icon name="home"/></button>
                </> : <>
                  <span className="spinner" aria-hidden="true"/>
                  <h1>{step === "PRINTING" ? testMode ? "테스트 출력을 확인하고 있어요" : "사진을 인쇄하고 있어요" : loadingText}</h1>
                </>}
              </section>}
          </div>

          {choosing && actions(resetFlow, afterFrame, "다음", frameId === "basic_001" || frameId === "bh_bio")}
          {step === "QUANTITY" && actions(previousQuantity, () => setStep(guideStep))}
          {guiding && actions(() => { setCameraError(null); if (isPublicBooth) previousQuantity(); else setStep("QUANTITY"); }, startShooting, connecting ? "연결 중…" : "촬영 시작")}
          {selecting && actions(() => { setAcTransformError(null); setStep(guideStep); },
            () => ai ? void runAcTransform() : frameId === HAESOL_ID ? setStep("DESIGN") : void startJob(),
            ai ? (aiReady ? "결과 다시 보기" : "AI 변환하기") : frameId === HAESOL_ID ? "꾸미기" : finishLabel, selectedCount !== selectTotal, "다시 촬영")}
          {step === "DESIGN" && actions(() => setStep("SELECT"), () => void startJob(designColor),
            finishLabel, !designColor || (!activeSticker && !committedStickers.length))}
          {step === "AC_RESULT" && actions(() => setStep("AC_SELECT"), startAcPrintJob, "인쇄하기", false, "사진 선택")}
        </>}
      </main>
      {testMode && step !== "MAIN" && <div className="test-notice">테스트 모드 · 실제 인쇄하지 않습니다</div>}
      {!isPublicBooth && operatorOpen && (
        <section className="overlay" role="dialog" aria-modal="true" aria-label="운영자 패널" onKeyDown={event => { if (event.key === "Escape") closeOperatorPanel(); }}>
          <div className="overlayCard">
            <h3>운영자 패널</h3>
            {!operatorUnlocked && (
              <>
                <p>PIN을 입력하세요.</p>
                <input
                  type="password" autoFocus inputMode="numeric" aria-label="운영자 PIN"
                  value={operatorPinInput}
                  onChange={(event) => setOperatorPinInput(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      void submitOperatorPin();
                    }
                  }}
                />
                {operatorError && <p className="errorText">{operatorError}</p>}
                <div className="row">
                  <button onClick={() => void submitOperatorPin()}>잠금 해제</button>
                  <button onClick={closeOperatorPanel}>닫기</button>
                </div>
              </>
            )}

            {operatorUnlocked && (
              <>
                {isLocalKiosk && <div className="localDiagnostics">
                  <h4>소니 카메라 · 로컬 인쇄</h4>
                  <p>카메라: {localHealth?.camera.connected ? localHealth.camera.model : "연결 확인 필요"}</p>
                  <p>저장 위치: {localHealth?.dataDir}</p>
                  <p>AI: {localHealth?.aiConfigured ? "fal 직접 업로드 연결 준비됨" : "로컬 AI 키 설정 필요"}</p>
                  <p>인쇄 상태는 Windows 인쇄 대기열 접수를 기준으로 표시합니다.</p>
                  <button onClick={async () => {
                    try { await connectLocalCamera(); setLocalHealth(await getLocalHealth()); setOpsMessage("카메라 연결 완료"); }
                    catch (error) { setOpsMessage(String(error)); }
                  }}>카메라 연결 확인</button>
                  <button onClick={() => void document.documentElement.requestFullscreen().catch(() => undefined)}>전체화면</button>
                </div>}
                {!window.kioskApi && (
                  <p className="errorText">
                    프린터와 디스플레이는 현장 키오스크에서 설정할 수 있어요.
                  </p>
                )}

                {/* 웹 모드 전용 설정 */}
                {!isLocalKiosk && <>
                <hr style={{ margin: "8px 0", borderColor: "#ddd" }} />
                <h4 style={{ margin: "4px 0 8px" }}>Supabase 연결 설정</h4>
                <p style={{ fontSize: "12px", color: "#888", margin: "0 0 6px" }}>
                  Project URL과 anon public key를 입력하세요.<br />
                  저장 후 앱이 자동으로 재시작됩니다.
                </p>
                <label style={{ fontSize: "13px", display: "block", marginBottom: "2px" }}>Project URL</label>
                <input
                  type="text"
                  placeholder="https://xxxx.supabase.co"
                  value={sbUrlInput}
                  onChange={(e) => setSbUrlInput(e.target.value)}
                  style={{ width: "100%", marginBottom: "6px", padding: "6px", fontSize: "13px", boxSizing: "border-box" }}
                />
                <label style={{ fontSize: "13px", display: "block", marginBottom: "2px" }}>Anon Public Key</label>
                <input
                  type="password"
                  placeholder="eyJhbGci..."
                  value={sbKeyInput}
                  onChange={(e) => setSbKeyInput(e.target.value)}
                  style={{ width: "100%", marginBottom: "6px", padding: "6px", fontSize: "13px", boxSizing: "border-box" }}
                />
                <div className="row">
                  <button
                    disabled={!sbUrlInput.trim() || !sbKeyInput.trim()}
                    onClick={() => {
                      saveSupabaseConfig(sbUrlInput, sbKeyInput);
                      setSbSaveMsg("저장 완료! 재시작합니다...");
                      setTimeout(() => window.location.reload(), 1000);
                    }}
                  >
                    저장 &amp; 재시작
                  </button>
                  <button
                    onClick={() => {
                      if (!confirm("Supabase 설정을 초기화하시겠습니까?")) return;
                      localStorage.removeItem("kiosk_supabase_url");
                      localStorage.removeItem("kiosk_supabase_anon_key");
                      setSbUrlInput("");
                      setSbKeyInput("");
                      setSbSaveMsg("초기화 완료. 재시작합니다...");
                      setTimeout(() => window.location.reload(), 1000);
                    }}
                  >
                    초기화
                  </button>
                </div>
                {sbSaveMsg && <p style={{ color: "#2a6", fontSize: "13px", margin: "4px 0 0" }}>{sbSaveMsg}</p>}
                <hr/>
                <h4>AI 변환 설정</h4>
                <p>신뢰하는 기기에서만 사용하세요. 키는 현재 화면을 새로고침하거나 탭을 닫으면 지워져요.</p>
                {webAiReady ? <div className="row">
                  <span>현재 탭에 키가 설정됐어요.</span>
                  <button onClick={() => { setWebAiKey(""); setWebAiReady(false); }}>키 지우기</button>
                </div> : <form autoComplete="off" onSubmit={event => {
                  event.preventDefault();
                  const form = event.currentTarget;
                  setWebAiKey(String(new FormData(form).get("falKey") || ""));
                  form.reset();
                  setWebAiReady(hasWebAiKey());
                }}>
                  <input name="falKey" type="password" required autoComplete="off" placeholder="fal API 키" aria-label="fal API 키"/>
                  <button type="submit">현재 탭에 적용</button>
                </form>}
                </>}
                <hr style={{ margin: "12px 0", borderColor: "#ddd" }} />

                <p>환경: {opsStatus?.appEnv ?? "-"}</p>
                <p>프린터: {opsStatus?.printerDeviceName ?? "-"}</p>
                <p>SKIP_PRINT: {String(opsStatus?.skipPrint ?? false)}</p>
                <div className="row">
                  <select
                    value={selectedPrinter}
                    onChange={(event) => setSelectedPrinter(event.target.value)}
                    disabled={!window.kioskApi}
                  >
                    {printers.length === 0 && <option value="">프린터 없음</option>}
                    {printers.map((printer) => (
                      <option key={printer.name} value={printer.name}>
                        {printer.name}
                        {printer.isDefault ? " (기본)" : ""}
                      </option>
                    ))}
                  </select>
                  <button
                    disabled={!selectedPrinter || !window.kioskApi}
                    onClick={async () => {
                      if (!window.kioskApi?.setPrinter) {
                        return;
                      }
                      const result = await window.kioskApi.setPrinter({
                        deviceName: selectedPrinter
                      });
                      if (result.ok) {
                        setOpsStatus((prev) =>
                          prev
                            ? { ...prev, printerDeviceName: result.printerDeviceName }
                            : {
                                appEnv: "-",
                                skipPrint: false,
                                printerDeviceName: result.printerDeviceName
                              }
                        );
                        setOpsMessage(`프린터 설정 저장: ${result.printerDeviceName}`);
                      }
                    }}
                  >
                    프린터 적용
                  </button>
                </div>
                <div className="row">
                  <button
                    disabled={!window.kioskApi}
                    onClick={async () => {
                      if (!window.kioskApi?.testPrint) {
                        return;
                      }
                      setOpsMessage("테스트 인쇄 중...");
                      const result = await window.kioskApi.testPrint();
                      setOpsMessage(result.ok ? "테스트 인쇄 완료" : "테스트 인쇄 실패");
                    }}
                  >
                    테스트 인쇄
                  </button>
                  <button
                    disabled={!window.kioskApi}
                    onClick={async () => {
                      await refreshFailedJobs();
                      setOpsMessage("실패 세션 목록을 갱신했습니다.");
                    }}
                  >
                    실패 목록 새로고침
                  </button>
                </div>
                {opsMessage && <p>{opsMessage}</p>}
                <div className="failedList">
                  <h4>실패 세션</h4>
                  {failedJobs.length === 0 && <p>없음</p>}
                  {failedJobs.map((item) => (
                    <div key={item.uuid} className="failedItem">
                      <div>
                        <strong>{item.uuid}</strong>
                        <p>{item.errorMessage}</p>
                        <p>{item.updatedAt}</p>
                      </div>
                      <button
                        disabled={!window.kioskApi}
                        onClick={async () => {
                          if (!window.kioskApi?.retryFailedJob) {
                            return;
                          }
                          const result = await window.kioskApi.retryFailedJob({ uuid: item.uuid });
                          if (result.ok) {
                            setOpsMessage(`재시도 시작: ${item.uuid}`);
                            await refreshFailedJobs();
                          } else {
                            setOpsMessage(`재시도 실패: ${result.message ?? "UNKNOWN"}`);
                          }
                        }}
                      >
                        재시도
                      </button>
                    </div>
                  ))}
                </div>
                <hr style={{ margin: "12px 0", borderColor: "#ddd" }} />
                <h4 style={{ margin: "8px 0 4px" }}>화면 설정</h4>
                <div className="row">
                  <select
                    value={selectedDisplay}
                    onChange={(e) => setSelectedDisplay(Number(e.target.value))}
                    disabled={!window.kioskApi}
                  >
                    {displays.length === 0 && <option value={0}>디스플레이 정보 없음</option>}
                    {displays.map((d) => (
                      <option key={d.index} value={d.index}>{d.label}</option>
                    ))}
                  </select>
                  <button
                    disabled={displays.length === 0 || !window.kioskApi}
                    onClick={async () => {
                      if (!window.kioskApi?.setDisplay) {
                        return;
                      }
                      const result = await window.kioskApi.setDisplay({ displayIndex: selectedDisplay });
                      setOpsMessage(result.ok ? `디스플레이 ${selectedDisplay + 1}번으로 이동 완료` : `이동 실패: ${result.message ?? "오류"}`);
                    }}
                  >
                    모니터 적용
                  </button>
                </div>
                <div className="row">
                  <button
                    disabled={!window.kioskApi}
                    onClick={async () => {
                      if (!window.kioskApi?.setFullscreen) {
                        return;
                      }
                      const next = !isFullscreen;
                      await window.kioskApi.setFullscreen({ fullscreen: next });
                      setIsFullscreen(next);
                      setOpsMessage(next ? "전체화면으로 전환" : "창 모드로 전환");
                    }}
                  >
                    {isFullscreen ? "창 모드로 전환" : "전체화면으로 전환"}
                  </button>
                  <span style={{ fontSize: "13px", color: "#888" }}>또는 Alt+Enter</span>
                </div>
                <hr style={{ margin: "12px 0", borderColor: "#ddd" }} />
                <div className="row">
                  <button
                    onClick={() => {
                      closeOperatorPanel();
                      goHome();
                    }}
                  >
                    강제 홈 복귀
                  </button>
                  <button
                    onClick={() => {
                      if (window.kioskApi?.restartApp) {
                        void window.kioskApi.restartApp();
                      } else {
                        window.location.reload();
                      }
                    }}
                  >
                    앱 재시작
                  </button>
                  <button onClick={closeOperatorPanel}>닫기</button>
                </div>

                {/* ── 업데이트 노트 ── */}
                <hr style={{ margin: "12px 0", borderColor: "#ddd" }} />
                <button
                  onClick={() => setChangelogOpen((v) => !v)}
                  style={{ width: "100%", textAlign: "left", background: "#f0f0f0", border: "1px solid #ccc", borderRadius: "6px", padding: "8px 12px", cursor: "pointer", fontSize: "14px", fontWeight: 700 }}
                >
                  {changelogOpen ? "▲" : "▼"} 업데이트 노트
                </button>
                {changelogOpen && (
                  <div style={{ marginTop: "8px", fontSize: "13px", lineHeight: "1.7", color: "#333", background: "#fafafa", border: "1px solid #ddd", borderRadius: "6px", padding: "12px", maxHeight: "320px", overflowY: "auto" }}>
                    <strong>해솔네컷 1.0 · 2026.12.18</strong>
                    <ul>
                      <li>세로·가로 화면에 맞춰 프레임 5종과 촬영 도구를 배치합니다.</li>
                      <li>이전 버튼으로 실제 선택 단계에 돌아가고 사진을 다시 골라도 꾸미기가 유지됩니다.</li>
                      <li>촬영 진행 표시, 테스트 인쇄 안내와 오류 처리를 개선했습니다.</li>
                    </ul>
                    <strong>v0.99a · 2026.09.29</strong>
                    <ul style={{ margin: "4px 0 12px 16px", padding: 0 }}>
                      <li>의미있는 밤(Homecoming) 프레임 4종 추가: 네이비·필름·블루·메모리즈</li>
                      <li>프레임 선택 → 인쇄 매수 → 6회 촬영 → 서로 다른 사진 4장 선택 → 인쇄 연결</li>
                      <li>Figma 배경과 메뉴 버튼 적용, 메인화면 해솔·COMING SOON 카드 재배치</li>
                      <li>프레임별 사진 위치를 미리보기와 1200×1800 인쇄 이미지에 공통 적용</li>
                      <li>해솔 SVG 35개 최적화: 약 48.7MB → 5.4MB, 원본과 이미지 해상도 보존</li>
                      <li>새 프레임 원본 이미지를 오프라인 캐시에 포함</li>
                    </ul>
                    <strong>v0.98a</strong>
                    <ul style={{ margin: "4px 0 12px 16px", padding: 0 }}>
                      <li>차의카와 프레임 추가: 3회 촬영 → 1장 선택 → AI 변환 → 인쇄</li>
                      <li>먼작귀(치이카와) 스타일 전용 AI 변환 프롬프트 적용</li>
                      <li>분홍색 안내 화면과 차의카와·해솔네컷 로고 적용</li>
                      <li>결과 미리보기 및 1200×1800 인쇄 프레임 추가</li>
                      <li>메인화면에 차의카와 선택 카드와 변환 예시 이미지 추가</li>
                    </ul>
                    <strong>v0.95a</strong>
                    <ul style={{ margin: "4px 0 12px 16px", padding: 0 }}>
                      <li>메인화면 2열 그리드 레이아웃 적용</li>
                      <li>BH Bio Frame 버튼 좌측 대형 이미지로 교체</li>
                      <li>BASIC / DESIGNED 촬영 횟수 9 → 6으로 변경</li>
                      <li>SELECT 화면 샷 그리드 실제 인쇄 슬롯 크기(240×260px)로 변경</li>
                      <li>촬영 남은횟수 표시 잘림 버그 수정</li>
                      <li>찍힌 사진 좌우 반전 수정 (canvas scaleX -1 적용)</li>
                      <li>전체 폰트 Cafe24 Ssurround OTF 우선 적용</li>
                      <li>기기별 Supabase 연결 설정 기능 추가 (운영자 패널)</li>
                    </ul>
                    <strong>v0.92a</strong>
                    <ul style={{ margin: "4px 0 12px 16px", padding: 0 }}>
                      <li>BH Bio Frame 카드 Coming Soon 처리</li>
                      <li>운영자 패널 PIN 인증, 프린터·디스플레이 설정</li>
                      <li>동물의 숲 모드 추가</li>
                    </ul>
                    <strong>v0.90a</strong>
                    <ul style={{ margin: "4px 0 0 16px", padding: 0 }}>
                      <li>최초 릴리즈</li>
                      <li>BASIC / DESIGNED / BH Bio Frame 기본 플로우</li>
                      <li>Supabase 연동 인쇄 파이프라인</li>
                    </ul>
                  </div>
                )}

              </>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
