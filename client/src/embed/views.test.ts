import { describe, expect, it } from 'vitest';
import { EMBED_CONFIG } from './config';
import { ruleFeatures, type FaceBox } from './views';

// 기대값은 iroke-data scripts/iroke_embed.py rule_features로 같은 마스크를 계산한 값
function mask(withClothes: boolean) {
  const h = 40;
  const w = 30;
  const m = new Uint8Array(w * h);
  const fill = (y0: number, y1: number, x0: number, x1: number, c: number) => {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) m[y * w + x] = c;
  };
  fill(2, 30, 5, 25, 1);
  fill(8, 18, 10, 20, 3);
  if (withClothes) fill(33, 40, 0, 30, 4);
  fill(25, 28, 2, 6, 1);
  if (!withClothes) fill(39, 40, 0, 3, 4);
  return { m, w, h };
}

const face = { w: 0.3, cy: 0.32 } as FaceBox;

describe('ruleFeatures', () => {
  it('Python rule_features와 같은 값', () => {
    const { m, w, h } = mask(true);
    const r = ruleFeatures(m, w, h, face, EMBED_CONFIG);
    expect(r.hairEnd).toBeCloseTo(1.911111111111111, 12);
    expect(r.shoulderGap).toBeCloseTo(-0.3333333333333335, 12);
  });

  it('옷이 거의 없으면 shoulderGap = null', () => {
    const { m, w, h } = mask(false);
    const r = ruleFeatures(m, w, h, face, EMBED_CONFIG);
    expect(r.hairEnd).toBeCloseTo(1.911111111111111, 12);
    expect(r.shoulderGap).toBeNull();
  });
});
