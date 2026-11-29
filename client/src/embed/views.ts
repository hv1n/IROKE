// 얼굴 박스·머리 뷰 — iroke-data/scripts/iroke_face.py(face_box)·iroke_embed.py(views)와 같은 규칙.
import type { EmbedConfig } from './config';
import { resample, type ByteImage, type FloatImage } from './resample';

export interface FaceBox {
  skinFrac: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  w: number;
  h: number;
  cx: number;
  cy: number;
}

/** numpy.quantile(linear)과 같은 값: 정렬된 좌표의 q·(n−1) 위치를 선형 보간. 좌표는 축별 개수(counts)로 받는다 */
export function quantileFromCounts(counts: Uint32Array, n: number, q: number): number {
  const pos = q * (n - 1);
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  const at = (rank: number) => {
    let acc = 0;
    for (let v = 0; v < counts.length; v++) {
      acc += counts[v]!;
      if (acc > rank) return v;
    }
    return counts.length - 1;
  };
  const a = at(lo);
  const b = hi === lo ? a : at(hi);
  return a + (b - a) * (pos - lo);
}

/** 마스크에서 cls 픽셀의 분위수 박스 (픽셀 좌표, 오른쪽·아래 +1). 없으면 null */
function quantileBox(mask: Uint8Array, width: number, height: number, cls: number, trim: number) {
  const xs = new Uint32Array(width);
  const ys = new Uint32Array(height);
  let n = 0;
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      if (mask[row + x] === cls) {
        xs[x]!++;
        ys[y]!++;
        n++;
      }
    }
  }
  if (!n) return null;
  return {
    n,
    x0: quantileFromCounts(xs, n, trim),
    x1: quantileFromCounts(xs, n, 1 - trim) + 1,
    y0: quantileFromCounts(ys, n, trim),
    y1: quantileFromCounts(ys, n, 1 - trim) + 1,
  };
}

export function faceBox(mask: Uint8Array, width: number, height: number, cfg: EmbedConfig): FaceBox | null {
  const b = quantileBox(mask, width, height, cfg.segmenter.classes.faceSkin, cfg.face.trim);
  const skinFrac = b ? b.n / (width * height) : 0;
  if (!b || skinFrac < cfg.face.minSkinFraction) return null;
  const x0 = b.x0 / width;
  const y0 = b.y0 / height;
  const x1 = b.x1 / width;
  const y1 = b.y1 / height;
  return { skinFrac, x0, y0, x1, y1, w: x1 - x0, h: y1 - y0, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
}

/** 기장 규칙 특징 (얼굴 크기 S 단위, 아래가 +). iroke_embed.py rule_features와 같은 계산 */
export interface RuleFeatures {
  /** (머리 픽셀 행의 hairEndQuantile 분위수 + 1 − 얼굴 cy) / S */
  hairEnd: number;
  /** hairEnd − (옷 픽셀 행의 clothesTopQuantile 분위수 − 얼굴 cy) / S. 옷이 거의 안 보이면 null */
  shoulderGap: number | null;
}

/** 행(y)별 cls 픽셀 개수와 합계 */
function rowCounts(mask: Uint8Array, width: number, height: number, cls: number) {
  const ys = new Uint32Array(height);
  let n = 0;
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      if (mask[row + x] === cls) {
        ys[y]!++;
        n++;
      }
    }
  }
  return { ys, n };
}

export function ruleFeatures(mask: Uint8Array, width: number, height: number, face: FaceBox, cfg: EmbedConfig): RuleFeatures {
  const lr = cfg.lengthRule;
  const s = face.w * width;
  const cy = face.cy * height;
  const hair = rowCounts(mask, width, height, cfg.segmenter.classes.hair);
  const hairEnd = (quantileFromCounts(hair.ys, hair.n, lr.hairEndQuantile) + 1 - cy) / s;
  const clothes = rowCounts(mask, width, height, cfg.segmenter.classes.clothes);
  const shoulderGap =
    clothes.n > 0 && clothes.n >= lr.minClothesFraction * width * height
      ? hairEnd - (quantileFromCounts(clothes.ys, clothes.n, lr.clothesTopQuantile) - cy) / s
      : null;
  return { hairEnd, shoulderGap };
}

export interface Views {
  face: FaceBox | null;
  /** 머리끝이 사진 아래로 나감 → 기장 `판별 불가` */
  undetermined: boolean;
  hairFrac: number;
  rule: RuleFeatures | null;
  length: FloatImage | null;
  texture: FloatImage | null;
  lengthBox: [number, number, number, number] | null;
  textureBox: [number, number, number, number] | null;
}

export function makeViews(rgb: ByteImage, mask: Uint8Array, cfg: EmbedConfig): Views {
  const { width: w, height: h } = rgb;
  const out: Views = { face: null, undetermined: false, hairFrac: 0, rule: null, length: null, texture: null, lengthBox: null, textureBox: null };
  const face = faceBox(mask, w, h, cfg);
  if (!face) return out;
  out.face = face;

  const hairCls = cfg.segmenter.classes.hair;
  let hairN = 0;
  for (let i = 0; i < mask.length; i++) if (mask[i] === hairCls) hairN++;
  out.hairFrac = hairN / (w * h);
  const band = Math.max(1, Math.floor(h * cfg.hair.bottomBand));
  for (let i = (h - band) * w; i < h * w && !out.undetermined; i++) if (mask[i] === hairCls) out.undetermined = true;
  if (out.hairFrac < cfg.hair.minFraction) return out;
  out.rule = ruleFeatures(mask, w, h, face, cfg);

  // 머리만 남기고 나머지는 fill
  const fill = cfg.fill;
  const data = new Float64Array(w * h * 3);
  for (let i = 0; i < w * h; i++) {
    const hair = mask[i] === hairCls;
    data[i * 3] = hair ? rgb.data[i * 3]! : fill[0]!;
    data[i * 3 + 1] = hair ? rgb.data[i * 3 + 1]! : fill[1]!;
    data[i * 3 + 2] = hair ? rgb.data[i * 3 + 2]! : fill[2]!;
  }
  const img: FloatImage = { width: w, height: h, data };
  const size = cfg.resize.size;
  const s = face.w * w;
  const cx = face.cx * w;
  const cy = face.cy * h;

  const side = cfg.lengthView.side * s;
  const lb: [number, number, number, number] = [cx - side / 2, cy - cfg.lengthView.top * s, cx + side / 2, cy - cfg.lengthView.top * s + side];
  out.lengthBox = lb;
  out.length = resample(img, lb, size, fill);

  const hb = quantileBox(mask, w, h, hairCls, cfg.hair.trim)!;
  const tside = Math.min(Math.max(Math.max(hb.x1 - hb.x0, hb.y1 - hb.y0), cfg.textureView.minSide * s), cfg.textureView.maxSide * s);
  const tcx = (hb.x0 + hb.x1) / 2;
  const tcy = (hb.y0 + hb.y1) / 2;
  const tb: [number, number, number, number] = [tcx - tside / 2, tcy - tside / 2, tcx + tside / 2, tcy + tside / 2];
  out.textureBox = tb;
  out.texture = resample(img, tb, size, fill);
  return out;
}
