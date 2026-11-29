// 브라우저 전처리 (embed.json version) (iroke-data/scripts/iroke_embed.py와 같은 순서).
// 셀카는 업로드 원본 파일(Blob)에서 시작한다 (normalizeSelfie의 자르기·재압축을 거치지 않음).
// 이 모듈은 무겁다(분할 16MB · 모델 24MB · wasm) → 쓰는 곳에서 동적 import 한다.
import { EMBED_CONFIG, embedModelId, modelUrl } from './config';

export { embedModelId };
import { embedView } from './model';
import { shrink, type ByteImage } from './resample';
import { segment } from './segment';
import { makeViews, type FaceBox, type RuleFeatures } from './views';

export interface EmbedResult {
  embedModel: string;
  /** 얼굴 피부를 못 찾으면 false → 셀카를 다시 찍게 한다 */
  faceOk: boolean;
  /** 머리끝이 사진 아래로 나감 → 기장 분류기 결과를 쓰지 않는다 */
  undetermined: boolean;
  hairFrac: number;
  face: FaceBox | null;
  /** 기장 분류기에 벡터와 함께 넣는 규칙 특징 (머리가 거의 없으면 null) */
  rule: RuleFeatures | null;
  length: Float32Array | null;
  texture: Float32Array | null;
}

export interface EmbedOptions {
  /** 개발·검증용: 모델 주소 바꾸기 (sha256은 설정값으로 확인) */
  modelUrl?: string;
  segmenterUrl?: string;
  /** 검증용: 다른 모델 파일로 비교할 때 그 파일의 sha256 (기본은 설정값) */
  modelSha256?: string;
  /** 검증용: 마스크·뷰 박스도 돌려준다 */
  debug?: boolean;
}

/** EXIF 회전 적용, 색 공간 변환 없이 RGB uint8로 (Python: ImageOps.exif_transpose + convert('RGB')) */
export async function decode(blob: Blob): Promise<ByteImage> {
  const bmp = await createImageBitmap(blob, { imageOrientation: 'from-image', colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const canvas = new OffscreenCanvas(bmp.width, bmp.height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bmp, 0, 0);
  bmp.close();
  const rgba = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  const data = new Uint8Array((rgba.length / 4) * 3);
  for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) {
    data[j] = rgba[i]!;
    data[j + 1] = rgba[i + 1]!;
    data[j + 2] = rgba[i + 2]!;
  }
  return { width: canvas.width, height: canvas.height, data };
}

export async function embedImage(blob: Blob, opts: EmbedOptions = {}) {
  const cfg = opts.modelSha256 ? { ...EMBED_CONFIG, model: { ...EMBED_CONFIG.model, sha256: opts.modelSha256 } } : EMBED_CONFIG;
  const rgb = shrink(await decode(blob), cfg.decode.maxEdge);
  const mask = await segment(rgb, cfg, opts.segmenterUrl);
  const v = makeViews(rgb, mask, cfg);
  const url = opts.modelUrl ?? modelUrl(cfg);
  const result: EmbedResult = {
    embedModel: (await embedModelId(EMBED_CONFIG)) + (opts.modelSha256 ? `(test:${opts.modelSha256.slice(0, 8)})` : ''),
    faceOk: v.face !== null,
    undetermined: v.undetermined,
    hairFrac: v.hairFrac,
    face: v.face,
    rule: v.rule,
    length: v.length ? await embedView(v.length, cfg, url) : null,
    texture: v.texture ? await embedView(v.texture, cfg, url) : null,
  };
  return opts.debug ? { ...result, mask, width: rgb.width, height: rgb.height, lengthBox: v.lengthBox, textureBox: v.textureBox } : result;
}
