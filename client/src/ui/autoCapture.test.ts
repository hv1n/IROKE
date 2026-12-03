import { describe, expect, it } from 'vitest';
import { isSteadySharp } from './autoCapture';

const W = 32;
const H = 40;
/** 글자처럼 촘촘한 줄무늬 (shift만큼 옆으로 밀 수 있음) */
const textured = (shift = 0) => Float32Array.from({ length: W * H }, (_, i) => ((((i % W) + shift) >> 1) % 2 ? 220 : 40));
const flat = () => new Float32Array(W * H).fill(128);

describe('isSteadySharp', () => {
  it('앞 프레임이 없으면 찍지 않는다', () => {
    expect(isSteadySharp(textured(), null, W, H)).toBe(false);
  });
  it('흔들림 없고 대비·윤곽이 있으면 찍는다', () => {
    expect(isSteadySharp(textured(), textured(), W, H)).toBe(true);
  });
  it('움직이면 찍지 않는다', () => {
    expect(isSteadySharp(textured(2), textured(), W, H)).toBe(false);
  });
  it('빈 벽처럼 밋밋하면 찍지 않는다', () => {
    expect(isSteadySharp(flat(), flat(), W, H)).toBe(false);
  });
});
