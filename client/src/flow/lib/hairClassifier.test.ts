import type { HairAnalysis, HairMergeRecord, StatusResponse } from '@iroke/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { flowReducer, initialFlowState } from './state';

const api = vi.hoisted(() => ({ analyzeHair: vi.fn(), mergeHair: vi.fn() }));
vi.mock('../api', () => ({ api }));
const embed = vi.hoisted(() => ({ embedImage: vi.fn(), embedModelId: vi.fn() }));
vi.mock('../../embed', () => embed);

const { analyzeSelfie, hasRecentPerm, startEmbedding } = await import('./hairClassifier');

const ANALYSIS = { model: 'm', length: { value: 'medium', confidence: 'high', reason: '' } } as unknown as HairAnalysis;
const RECORD = { needsCheck: [], classifierValues: null } as unknown as HairMergeRecord;
const ON: StatusResponse = { mode: 'mock', promptVersion: 'v1', hairClassifier: { embedModel: 'dinov2-small@v2+0c40c404' } };
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

beforeEach(() => {
  vi.clearAllMocks();
  api.analyzeHair.mockResolvedValue(ANALYSIS);
  api.mergeHair.mockResolvedValue({ analysis: { ...ANALYSIS, model: 'merged' }, record: RECORD });
  embed.embedModelId.mockResolvedValue('dinov2-small@v2+0c40c404');
  embed.embedImage.mockResolvedValue({
    embedModel: 'dinov2-small@v2+0c40c404',
    faceOk: true,
    undetermined: false,
    hairFrac: 0.2,
    face: null,
    rule: { hairEnd: 3, shoulderGap: null },
    length: new Float32Array([0.5, 0.5]),
    texture: null,
  });
});

describe('analyzeSelfie', () => {
  it('분류기가 꺼져 있으면 Gemini만 (전처리·병합 안 함)', async () => {
    const r = await analyzeSelfie(PNG, 's1', { mode: 'mock', promptVersion: 'v1', hairClassifier: null });
    expect(r).toEqual({ analysis: ANALYSIS });
    expect(embed.embedImage).not.toHaveBeenCalled();
    expect(api.mergeHair).not.toHaveBeenCalled();
  });

  it('켜져 있으면 Gemini + 전처리 → 병합 (벡터는 숫자 배열로)', async () => {
    const r = await analyzeSelfie(PNG, 's2', ON);
    expect(r.analysis.model).toBe('merged');
    // 기기 확인용 시간: 전처리 끝남
    expect(r.timing?.outcome).toBe('done');
    expect(r.timing?.embedMs).toBeGreaterThanOrEqual(0);
    expect(r.record).toBe(RECORD);
    const body = api.mergeHair.mock.calls[0]![0];
    expect(body.analysis).toBe(ANALYSIS);
    expect(body.embedding).toEqual({
      embedModel: 'dinov2-small@v2+0c40c404',
      faceOk: true,
      undetermined: false,
      length: [0.5, 0.5],
      texture: null,
      rule: { hairEnd: 3, shoulderGap: null },
    });
  });

  it('설정이 다르거나 전처리가 실패하면 embedding = null로 병합 (기록은 남는다)', async () => {
    embed.embedModelId.mockResolvedValue('dinov2-small@v1+21c740eb');
    await analyzeSelfie(PNG, 's3', ON);
    expect(api.mergeHair.mock.calls[0]![0].embedding).toBeNull();
    expect(embed.embedImage).not.toHaveBeenCalled();

    embed.embedModelId.mockResolvedValue('dinov2-small@v2+0c40c404');
    embed.embedImage.mockRejectedValue(new Error('모델을 받지 못함'));
    const failed = await analyzeSelfie(PNG, 's4', ON);
    expect(api.mergeHair.mock.calls[1]![0].embedding).toBeNull();
    expect(failed.timing?.outcome).toBe('failed');
  });

  it('병합 요청이 실패하면 Gemini 값만 (기록 없음)', async () => {
    api.mergeHair.mockRejectedValue(new Error('500'));
    const r = await analyzeSelfie(PNG, 's5', ON);
    expect(r.analysis).toBe(ANALYSIS);
    expect(r.record).toBeUndefined();
  });

  it('촬영 때 시작한 전처리(원본)를 다시 쓴다', async () => {
    const original = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/jpeg' });
    const job = startEmbedding('s6', original, ON.hairClassifier!.embedModel);
    await analyzeSelfie(PNG, 's6', ON);
    await job;
    expect(embed.embedImage).toHaveBeenCalledTimes(1);
    expect(embed.embedImage.mock.calls[0]![0]).toBe(original);
  });
});

describe('hasRecentPerm', () => {
  const today = new Date('2026-11-30T00:00:00Z');
  it('90일 안의 펌만', () => {
    expect(hasRecentPerm([{ type: 'perm', date: '2026-09-15' }], today)).toBe(true);
    expect(hasRecentPerm([{ type: 'perm', date: '2026-08-01' }], today)).toBe(false);
    expect(hasRecentPerm([{ type: 'color', date: '2026-11-01' }], today)).toBe(false);
    expect(hasRecentPerm([{ type: 'perm', date: '' }], today)).toBe(false);
  });
});

describe('flowReducer (분류기 기록)', () => {
  it('분석과 함께 기록을 두고, 새 셀카·저장 프로필이면 지운다', () => {
    let s = flowReducer(initialFlowState, { type: 'setSelfie', selfie: PNG, selfieId: 'a', selfieSource: 'upload' });
    expect(s.selfieSource).toBe('upload');
    const full: HairAnalysis = {
      model: 'm',
      analyzedAt: '2026-11-30T00:00:00.000Z',
      length: { value: 'medium', confidence: 'high', reason: '' },
      texture: { value: 'wavy', confidence: 'medium', reason: '' },
      density: { value: 'medium', confidence: 'low', reason: '' },
      damage: { value: 3, confidence: 'high', reason: '' },
      currentLevel: { value: 5, confidence: 'high', reason: '' },
      colorDescription: '',
      notes: '',
    };
    s = flowReducer(s, { type: 'setAnalysis', analysis: full, record: RECORD });
    expect(s.hairRecord).toBe(RECORD);
    expect(flowReducer(s, { type: 'setSelfie', selfie: PNG, selfieId: 'b', selfieSource: 'camera' }).hairRecord).toBeUndefined();
    expect(flowReducer(s, { type: 'loadSaved', profile: s.profile! }).hairRecord).toBeUndefined();
  });
});
