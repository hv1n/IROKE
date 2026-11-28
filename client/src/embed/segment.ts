// 분할: MediaPipe Selfie Multiclass (Python iroke_embed.segment와 같은 모델·같은 입력).
import type { ImageSegmenter } from '@mediapipe/tasks-vision';
import wasmLoaderPath from '@mediapipe/tasks-vision/vision_wasm_internal.js?url';
import wasmBinaryPath from '@mediapipe/tasks-vision/vision_wasm_internal.wasm?url';
import { EMBED_CONFIG, sha256Hex, type EmbedConfig } from './config';
import type { ByteImage } from './resample';

const segmenters = new Map<string, Promise<ImageSegmenter>>();

/** 모델 파일을 받아 sha256을 확인한다 (설정과 다른 파일이면 벡터가 기준 사진과 맞지 않는다) */
export async function fetchVerified(url: string, sha256: string): Promise<Uint8Array> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`모델을 받지 못함 (${res.status})`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  const got = await sha256Hex(bytes);
  if (got !== sha256) throw new Error(`모델 파일이 설정과 다름 (sha256 ${got.slice(0, 8)} ≠ ${sha256.slice(0, 8)})`);
  return bytes;
}

function getSegmenter(cfg: EmbedConfig, url: string): Promise<ImageSegmenter> {
  let p = segmenters.get(url);
  if (!p) {
    p = (async () => {
      const [{ ImageSegmenter }, model] = await Promise.all([import('@mediapipe/tasks-vision'), fetchVerified(url, cfg.segmenter.sha256)]);
      return ImageSegmenter.createFromOptions(
        { wasmLoaderPath, wasmBinaryPath },
        { baseOptions: { modelAssetBuffer: model, delegate: 'CPU' }, runningMode: 'IMAGE', outputCategoryMask: true, outputConfidenceMasks: false },
      );
    })();
    p.catch(() => segmenters.delete(url));
    segmenters.set(url, p);
  }
  return p;
}

/** RGB → 클래스 마스크 (H×W) */
export async function segment(rgb: ByteImage, cfg = EMBED_CONFIG, url = cfg.segmenter.url): Promise<Uint8Array> {
  const seg = await getSegmenter(cfg, url);
  const rgba = new Uint8ClampedArray(rgb.width * rgb.height * 4);
  for (let i = 0, j = 0; i < rgb.data.length; i += 3, j += 4) {
    rgba[j] = rgb.data[i]!;
    rgba[j + 1] = rgb.data[i + 1]!;
    rgba[j + 2] = rgb.data[i + 2]!;
    rgba[j + 3] = 255;
  }
  const result = seg.segment(new ImageData(rgba, rgb.width, rgb.height));
  try {
    const mask = result.categoryMask?.getAsUint8Array();
    if (!mask) throw new Error('분할 결과가 없음');
    return new Uint8Array(mask);
  } finally {
    result.close();
  }
}
