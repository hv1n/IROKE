import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { BackButton } from './StepHeader';
import { Button } from './Button';
import { AUTO_SAMPLE_MS, AUTO_STEADY_MS, AUTO_WARMUP_MS, isSteadySharp, sampleGray } from './autoCapture';

type Phase = 'starting' | 'live' | 'shot' | 'unavailable';

interface CameraCaptureProps {
  /** user: 셀카 (미리보기·찍은 사진 모두 거울처럼 좌우 반전) · environment: 면허증 */
  facing: 'user' | 'environment';
  /** 촬영 틀 크기 (px) */
  frame: { width: number; height: number };
  guide: ReactNode;
  /** 촬영 틀 안에 겹쳐 보여 줄 가이드 (얼굴·어깨선 등). 촬영 중(live)에만 보인다 */
  overlay?: ReactNode;
  tips: ReactNode;
  /** 사진(파일·촬영)을 서비스 규격으로 바꾼다 */
  process: (file: Blob) => Promise<string>;
  /** source = 찍었는지·파일로 올렸는지, original = 처리 전 원본 (셀카 전처리는 원본에서 시작) */
  onDone: (image: string, meta: { source: 'camera' | 'upload'; original: Blob }) => void;
  onBack: () => void;
  /**
   * 틀 안 화면이 잠깐 흔들림 없이 또렷하면 자동으로 찍는다 (면허증).
   * 촬영 중 오른쪽 버튼은 '등록하기'가 되어 바로 찍고 등록한다.
   */
  autoCapture?: boolean;
}

/** 촬영 틀 밖(문구·안내·버튼)에 쓰는 높이 (px). 화면이 낮으면 틀을 줄여 한 화면에 들어가게 한다 */
const RESERVED_HEIGHT = 310;

/** 화면에 보이는 영상 중 el(촬영 틀) 아래 부분을 영상 픽셀 좌표로 (object-fit: cover, 거울 반전 반영) */
function frameCrop(v: HTMLVideoElement, el: HTMLElement, mirror: boolean) {
  const vr = v.getBoundingClientRect();
  const fr = el.getBoundingClientRect();
  const s = Math.max(vr.width / v.videoWidth, vr.height / v.videoHeight);
  const left = vr.left + (vr.width - v.videoWidth * s) / 2;
  const top = vr.top + (vr.height - v.videoHeight * s) / 2;
  const sw = Math.min(v.videoWidth, fr.width / s);
  const sh = Math.min(v.videoHeight, fr.height / s);
  let sx = (fr.left - left) / s;
  const sy = Math.max(0, Math.min(v.videoHeight - sh, (fr.top - top) / s));
  if (mirror) sx = v.videoWidth - sx - sw;
  return { sx: Math.max(0, Math.min(v.videoWidth - sw, sx)), sy, sw, sh };
}

/** 영상(또는 그 일부)을 JPEG로. mirror면 좌우를 뒤집어 미리보기에서 본 방향 그대로 */
function grab(v: HTMLVideoElement, mirror: boolean, crop?: { sx: number; sy: number; sw: number; sh: number }) {
  const { sx, sy, sw, sh } = crop ?? { sx: 0, sy: 0, sw: v.videoWidth, sh: v.videoHeight };
  const c = document.createElement('canvas');
  c.width = Math.round(sw);
  c.height = Math.round(sh);
  const ctx = c.getContext('2d')!;
  if (mirror) {
    ctx.translate(c.width, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(v, sx, sy, sw, sh, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.92);
}

/**
 * 촬영 화면 (Figma 459:1008 셀카 · 547:4958 면허증).
 * 카메라 영상은 전체 화면 높이가 아니라 촬영 틀 크기에 맞춰 스케일한다(강제 2배 확대 방지).
 * 틀 밖에는 같은 영상을 화면 가득 흐리게 깔고 반투명 검정으로 덮는다(배경이 움직여 보이게).
 * 틀 안의 영역을 그대로 찍는다. 카메라를 못 쓰면 파일업로드만 남긴다.
 */
export function CameraCapture({ facing, frame, guide, overlay, tips, process, onDone, onBack, autoCapture = false }: CameraCaptureProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  /** 틀 밖 배경용 (같은 스트림, 화면 가득·흐리게) */
  const backdropRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  /** 틀 밖까지 담은 전체 영상 (셀카 모발 전처리는 어깨까지 보이는 쪽이 낫다) */
  const fullRef = useRef<string>(undefined);
  const mirror = facing === 'user';
  const [phase, setPhase] = useState<Phase>('starting');
  const [shot, setShot] = useState<string>();
  const [videoBox, setVideoBox] = useState<CSSProperties>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  /** 카메라 영상이 촬영 틀만 덮도록 최소 배율로 맞춰 화각 손실을 없앤다 */
  const fitVideo = useCallback(() => {
    const root = rootRef.current;
    const f = frameRef.current;
    const v = videoRef.current;
    if (!root || !f || !v || !v.videoWidth || !v.videoHeight) return;
    const rr = root.getBoundingClientRect();
    const fr = f.getBoundingClientRect();
    const scale = Math.max(fr.width / v.videoWidth, fr.height / v.videoHeight);
    const w = v.videoWidth * scale;
    const h = v.videoHeight * scale;
    const left = fr.left - rr.left + (fr.width - w) / 2;
    const top = fr.top - rr.top + (fr.height - h) / 2;
    setVideoBox({ left, top, width: w, height: h });
  }, []);

  useEffect(() => {
    let alive = true;
    if (!navigator.mediaDevices?.getUserMedia) {
      setPhase('unavailable');
      return;
    }
    // 1:1 정사각형 제약을 두지 않아 기기 카메라의 원래 넓은 화각을 그대로 받는다
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: facing, width: { ideal: 1440 } }, audio: false })
      .then((stream) => {
        if (!alive) return stream.getTracks().forEach((t) => t.stop());
        streamRef.current = stream;
        const track = stream.getVideoTracks()[0];
        // 하드웨어 줌 지원 기기(광각 렌즈 등)는 최소 배율로 시작해 얼굴이 너무 크게 잡히지 않게 한다
        const caps = track?.getCapabilities?.() as { zoom?: { min?: number } } | undefined;
        if (track && typeof caps?.zoom?.min === 'number') {
          track.applyConstraints({ advanced: [{ zoom: caps.zoom.min } as MediaTrackConstraintSet] }).catch(() => undefined);
        }
        if (videoRef.current) videoRef.current.srcObject = stream;
        if (backdropRef.current) backdropRef.current.srcObject = stream;
        setPhase('live');
      })
      .catch(() => alive && setPhase('unavailable'));
    return () => {
      alive = false;
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, [facing]);

  useLayoutEffect(() => {
    fitVideo();
    const ro = new ResizeObserver(fitVideo);
    if (rootRef.current) ro.observe(rootRef.current);
    if (frameRef.current) ro.observe(frameRef.current);
    return () => ro.disconnect();
  }, [fitVideo, phase]);

  const finish = async (blob: Blob, source: 'camera' | 'upload', original: Blob = blob) => {
    setBusy(true);
    setError('');
    try {
      onDone(await process(blob), { source, original });
    } catch {
      setError('이 사진은 열 수 없어요. JPG나 PNG 사진으로 다시 올려 주세요.');
    } finally {
      setBusy(false);
    }
  };

  /** 틀 안 사진과 전체 사진을 찍고 영상을 멈춘다 */
  const capture = () => {
    const v = videoRef.current;
    const f = frameRef.current;
    if (!v || !f || !v.videoWidth) return null;
    const image = grab(v, mirror, frameCrop(v, f, mirror));
    setShot(image);
    fullRef.current = grab(v, mirror);
    v.pause();
    backdropRef.current?.pause();
    setPhase('shot');
    return image;
  };
  const captureRef = useRef(capture);
  captureRef.current = capture;

  // 자동 촬영: 촬영 중(live)일 때만 틀 안을 주기적으로 살핀다
  useEffect(() => {
    if (!autoCapture || phase !== 'live' || busy) return;
    const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    if (!ctx) return;
    const startedAt = performance.now();
    let prev: Float32Array | null = null;
    let steadySince: number | null = null;
    const id = window.setInterval(() => {
      const v = videoRef.current;
      const f = frameRef.current;
      if (!v || !f || !v.videoWidth || v.paused) return;
      const { gray, w, h } = sampleGray(v, frameCrop(v, f, mirror), ctx);
      const ok = isSteadySharp(gray, prev, w, h);
      prev = gray;
      const now = performance.now();
      if (!ok || now - startedAt < AUTO_WARMUP_MS) {
        steadySince = null;
        return;
      }
      steadySince ??= now;
      if (now - steadySince >= AUTO_STEADY_MS) captureRef.current();
    }, AUTO_SAMPLE_MS);
    return () => window.clearInterval(id);
  }, [autoCapture, phase, busy, mirror]);

  const retake = () => {
    setError('');
    void videoRef.current?.play();
    void backdropRef.current?.play();
    setPhase('live');
  };

  const toBlob = async (dataUrl: string) => (await fetch(dataUrl)).blob();

  const live = phase === 'live' || phase === 'shot';
  return (
    <div ref={rootRef} className={`camera${live ? ' is-live' : ''}`}>
      <video
        ref={backdropRef}
        className={`camera__backdrop${mirror ? ' is-mirror' : ''}`}
        aria-hidden="true"
        tabIndex={-1}
        autoPlay
        playsInline
        muted
        hidden={!live}
      />
      <video
        ref={videoRef}
        className={`camera__live${mirror ? ' is-mirror' : ''}`}
        style={videoBox}
        autoPlay
        playsInline
        muted
        hidden={!live}
        onLoadedMetadata={fitVideo}
      />
      <div className="camera__top">
        <BackButton light onClick={onBack} />
      </div>
      <p className="camera__guide">{phase === 'unavailable' ? '카메라를 쓸 수 없어요.\n파일업로드로 올려 주세요.' : guide}</p>
      <div
        ref={frameRef}
        className="camera__frame"
        style={{
          width: `min(${frame.width}px, 100%, calc((100dvh - ${RESERVED_HEIGHT}px) * ${frame.width / frame.height}))`,
          aspectRatio: `${frame.width} / ${frame.height}`,
        }}
      >
        {phase === 'starting' && (
          <div className="camera__status" role="status">
            <span className="u-spinner" aria-hidden="true" />
            <span>카메라를 켜고 있어요…</span>
          </div>
        )}
        {phase === 'live' && overlay}
        {phase === 'shot' && shot && <img className="camera__shot" src={shot} alt="찍은 사진" />}
      </div>
      {tips}
      {error && (
        <p className="camera__error" role="alert">
          {error}
        </p>
      )}
      <div className="camera__actions">
        {phase === 'shot' ? (
          <>
            <Button variant="glass" disabled={busy} onClick={retake}>
              다시 찍기
            </Button>
            <Button variant="light" disabled={busy} onClick={async () => shot && finish(await toBlob(shot), 'camera', fullRef.current ? await toBlob(fullRef.current) : undefined)}>
              {busy ? '처리 중…' : '등록하기'}
            </Button>
          </>
        ) : phase === 'unavailable' ? (
          <Button variant="light" disabled={busy} onClick={() => fileRef.current?.click()}>
            {busy ? '처리 중…' : '파일업로드'}
          </Button>
        ) : (
          <>
            <Button variant="glass" disabled={busy} onClick={() => fileRef.current?.click()}>
              {busy ? '처리 중…' : '파일업로드'}
            </Button>
            {autoCapture ? (
              // 자동 촬영을 기다리지 않고 지금 화면을 바로 찍어 등록한다
              <Button
                variant="light"
                disabled={phase !== 'live' || busy}
                onClick={async () => {
                  const image = capture();
                  if (image) await finish(await toBlob(image), 'camera', fullRef.current ? await toBlob(fullRef.current) : undefined);
                }}
              >
                등록하기
              </Button>
            ) : (
              <Button variant="light" onClick={capture} disabled={phase !== 'live' || busy}>
                촬영하기
              </Button>
            )}
          </>
        )}
      </div>
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void finish(f, 'upload');
        }}
      />
    </div>
  );
}
