// 면허증 자동 촬영 판정 (CameraCapture autoCapture)

/** 자동 촬영 판정: 카메라가 켜진 뒤 이만큼 지나야 시작 (노출·초점이 자리 잡도록) */
export const AUTO_WARMUP_MS = 1500;
/** 이 시간 동안 조건이 이어지면 찍는다 */
export const AUTO_STEADY_MS = 1000;
export const AUTO_SAMPLE_MS = 150;
/** 판정용 축소 크기 (가로 px) */
const AUTO_SAMPLE_W = 64;

/** 틀 안 영상을 작게 줄인 흑백 픽셀 */
export function sampleGray(v: HTMLVideoElement, crop: { sx: number; sy: number; sw: number; sh: number }, ctx: CanvasRenderingContext2D) {
  const w = AUTO_SAMPLE_W;
  const h = Math.max(1, Math.round((crop.sh / crop.sw) * w));
  ctx.canvas.width = w;
  ctx.canvas.height = h;
  ctx.drawImage(v, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);
  const gray = new Float32Array(w * h);
  for (let i = 0; i < gray.length; i++) gray[i] = 0.299 * data[i * 4]! + 0.587 * data[i * 4 + 1]! + 0.114 * data[i * 4 + 2]!;
  return { gray, w, h };
}

/**
 * 자동 촬영 조건: 앞 프레임과 거의 같고(흔들림 없음), 밝기 대비가 있고(빈 벽·바닥 아님), 윤곽이 또렷하다(초점 맞음).
 * 면허증인지까지는 판별하지 않는다 — 잘못 찍히면 '다시 찍기'.
 */
export function isSteadySharp(gray: Float32Array, prev: Float32Array | null, w: number, h: number) {
  if (!prev || prev.length !== gray.length) return false;
  let diff = 0;
  let sum = 0;
  let sq = 0;
  for (let i = 0; i < gray.length; i++) {
    diff += Math.abs(gray[i]! - prev[i]!);
    sum += gray[i]!;
    sq += gray[i]! * gray[i]!;
  }
  const n = gray.length;
  const motion = diff / n;
  const mean = sum / n;
  const contrast = Math.sqrt(Math.max(0, sq / n - mean * mean));
  let edge = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      edge += Math.abs(4 * gray[i]! - gray[i - 1]! - gray[i + 1]! - gray[i - w]! - gray[i + w]!);
    }
  }
  edge /= Math.max(1, (w - 2) * (h - 2));
  return motion < 4 && contrast > 20 && edge > 5;
}
