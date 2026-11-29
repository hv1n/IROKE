// 리샘플 — iroke-data/scripts/iroke_embed.py의 _axis_weights·resample·shrink와 같은 알고리즘.
// 분리형 triangle 필터 (반경 = max(1, 축소 배율)), 창 밖 표본은 fill. 브라우저 canvas 리사이즈는 쓰지 않는다.

/** 가중치: 출력 i마다 (원본 인덱스, 가중치) 목록과 창 밖(fill) 가중치 */
interface AxisWeights {
  idx: Int32Array[];
  w: Float64Array[];
  fill: Float64Array;
}

export function axisWeights(nSrc: number, start: number, end: number, nOut: number): AxisWeights {
  const scale = (end - start) / nOut;
  const support = Math.max(1, scale);
  const idx: Int32Array[] = [];
  const w: Float64Array[] = [];
  const fill = new Float64Array(nOut);
  for (let i = 0; i < nOut; i++) {
    const c = start + (i + 0.5) * scale;
    let lo = Math.floor(c - support);
    let hi = Math.ceil(c + support);
    let ks: number[] = [];
    let js: number[] = [];
    let total = 0;
    for (let j = lo; j <= hi; j++) {
      const k = Math.max(0, 1 - Math.abs(j + 0.5 - c) / support);
      js.push(j);
      ks.push(k);
      total += k;
    }
    if (total <= 0) {
      lo = hi = Math.floor(c);
      js = [lo];
      ks = [1];
      total = 1;
    }
    const inI: number[] = [];
    const inW: number[] = [];
    let f = 0;
    for (let t = 0; t < js.length; t++) {
      const k = ks[t]! / total;
      const j = js[t]!;
      if (j >= 0 && j < nSrc) {
        inI.push(j);
        inW.push(k);
      } else f += k;
    }
    idx.push(Int32Array.from(inI));
    w.push(Float64Array.from(inW));
    fill[i] = f;
  }
  return { idx, w, fill };
}

/** RGB 실수 영상 (행 우선, 픽셀당 3) */
export interface FloatImage {
  width: number;
  height: number;
  data: Float64Array;
}

/** img의 box=(x0, y0, x1, y1)(픽셀, 사진 밖 가능)을 out×out로. 사진 밖은 fill */
export function resample(img: FloatImage, box: [number, number, number, number], out: number, fill: readonly number[]): FloatImage {
  const [x0, y0, x1, y1] = box;
  return resampleTo(img, axisWeights(img.width, x0, x1, out), axisWeights(img.height, y0, y1, out), out, out, fill);
}

function resampleTo(img: FloatImage, wx: AxisWeights, wy: AxisWeights, ow: number, oh: number, fill: readonly number[]): FloatImage {
  const { width: W, height: H, data } = img;
  // 가로: H × ow
  const tmp = new Float64Array(H * ow * 3);
  for (let y = 0; y < H; y++) {
    const row = y * W * 3;
    for (let i = 0; i < ow; i++) {
      const js = wx.idx[i]!;
      const ks = wx.w[i]!;
      const f = wx.fill[i]!;
      let r = f * fill[0]!;
      let g = f * fill[1]!;
      let b = f * fill[2]!;
      for (let t = 0; t < js.length; t++) {
        const p = row + js[t]! * 3;
        const k = ks[t]!;
        r += k * data[p]!;
        g += k * data[p + 1]!;
        b += k * data[p + 2]!;
      }
      const q = (y * ow + i) * 3;
      tmp[q] = r;
      tmp[q + 1] = g;
      tmp[q + 2] = b;
    }
  }
  // 세로: oh × ow
  const outData = new Float64Array(oh * ow * 3);
  for (let k = 0; k < oh; k++) {
    const ys = wy.idx[k]!;
    const ks = wy.w[k]!;
    const f = wy.fill[k]!;
    for (let i = 0; i < ow; i++) {
      let r = f * fill[0]!;
      let g = f * fill[1]!;
      let b = f * fill[2]!;
      for (let t = 0; t < ys.length; t++) {
        const p = (ys[t]! * ow + i) * 3;
        const w = ks[t]!;
        r += w * tmp[p]!;
        g += w * tmp[p + 1]!;
        b += w * tmp[p + 2]!;
      }
      const q = (k * ow + i) * 3;
      outData[q] = r;
      outData[q + 1] = g;
      outData[q + 2] = b;
    }
  }
  return { width: ow, height: oh, data: outData };
}

/** floor(x + 0.5)를 0~255로 (numpy와 같은 반올림) */
export const toByte = (x: number) => Math.min(255, Math.max(0, Math.floor(x + 0.5)));

/** RGB uint8 영상 */
export interface ByteImage {
  width: number;
  height: number;
  data: Uint8Array;
}

/** 긴 변이 maxEdge보다 크면 같은 triangle 리샘플로 줄인다 (사진 밖 없음 → fill 0) */
export function shrink(img: ByteImage, maxEdge: number): ByteImage {
  const { width: w, height: h } = img;
  if (Math.max(w, h) <= maxEdge) return img;
  const k = maxEdge / Math.max(w, h);
  // Python round()는 .5에서 짝수로 → 같은 결과를 내려고 같은 규칙을 쓴다
  const ow = Math.max(1, roundHalfEven(w * k));
  const oh = Math.max(1, roundHalfEven(h * k));
  const src: FloatImage = { width: w, height: h, data: Float64Array.from(img.data) };
  // 사진 전체를 줄일 때는 사진 밖이 없다 → 안쪽 가중치만으로 다시 정규화 (Python shrink와 같음)
  const r = resampleTo(src, inside(axisWeights(w, 0, w, ow)), inside(axisWeights(h, 0, h, oh)), ow, oh, [0, 0, 0]);
  const data = new Uint8Array(r.data.length);
  for (let i = 0; i < data.length; i++) data[i] = toByte(r.data[i]!);
  return { width: ow, height: oh, data };
}

function inside(a: AxisWeights): AxisWeights {
  return { idx: a.idx, w: a.w.map((ws, i) => ws.map((x) => x / (1 - a.fill[i]!))), fill: new Float64Array(a.fill.length) };
}

export function roundHalfEven(x: number): number {
  const f = Math.floor(x);
  const d = x - f;
  if (d > 0.5) return f + 1;
  if (d < 0.5) return f;
  return f % 2 === 0 ? f : f + 1;
}
