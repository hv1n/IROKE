import { describe, expect, it } from 'vitest';
import { axisWeights, resample, roundHalfEven, shrink } from './resample';

describe('resample (iroke_embed.py와 같은 규칙)', () => {
  it('같은 크기는 그대로', () => {
    const data = Float64Array.from({ length: 8 * 8 * 3 }, (_, i) => (i * 37) % 255);
    const r = resample({ width: 8, height: 8, data }, [0, 0, 8, 8], 8, [0, 0, 0]);
    expect(Math.max(...r.data.map((v, i) => Math.abs(v - data[i]!)))).toBeLessThan(1e-9);
  });
  it('창 밖은 fill, 안쪽 상수는 그대로 (가장자리 한 줄 제외)', () => {
    const data = new Float64Array(50 * 30 * 3).fill(77);
    const r = resample({ width: 30, height: 50, data }, [-30, 0, 30, 50], 20, [1, 2, 3]);
    const px = (x: number, y: number) => Array.from(r.data.slice((y * 20 + x) * 3, (y * 20 + x) * 3 + 3));
    px(3, 10).forEach((v, c) => expect(v).toBeCloseTo([1, 2, 3][c]!, 9));
    expect(px(15, 10).map((v) => Math.round(v))).toEqual([77, 77, 77]);
  });
  it('가중치 합 = 1 (확대·축소)', () => {
    for (const [n, out] of [[10, 224], [512, 224]] as const) {
      const w = axisWeights(n, 0, n, out);
      for (let i = 0; i < out; i++) expect(w.w[i]!.reduce((a, b) => a + b, 0) + w.fill[i]!).toBeCloseTo(1, 12);
    }
  });
  it('shrink: 긴 변 1024, 상수 그대로 (가장자리도)', () => {
    const img = { width: 1500, height: 2000, data: new Uint8Array(1500 * 2000 * 3).fill(200) };
    const s = shrink(img, 1024);
    expect([s.width, s.height]).toEqual([768, 1024]);
    expect(Math.min(...s.data.subarray(0, 3000))).toBe(200);
  });
  it('Python round()와 같은 반올림', () => {
    expect([0.5, 1.5, 2.5, 2.4, 2.6].map(roundHalfEven)).toEqual([0, 2, 2, 2, 3]);
  });
});
