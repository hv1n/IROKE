// 모발 분류기 (기능 플래그: 서버 /status의 hairClassifier).
// 셀카를 고르는 순간 브라우저 전처리(분할 + DINOv2, 처음 한 번 약 60MB)를 시작하고, 분석 화면에서 Gemini 결과와 함께 서버 병합을 부른다.
// 사진은 서버로 보내지 않는다 (벡터·규칙 특징만). 무거운 embed 모듈은 동적 import → 꺼져 있으면 받지 않는다.
import type { HairAnalysis, HairEmbedding, HairMergeRecord, StatusResponse, Treatment } from '@iroke/shared';
import { api } from '../api';

/** Gemini가 끝난 뒤 전처리를 더 기다리는 시간. 넘으면 Gemini 값만 쓴다 */
export const EMBED_WAIT_MS = 15_000;
/** 최근 펌 → 모질 `확인 필요` (SPEC: 모질은 사진 속 현재 컬 상태) */
export const RECENT_PERM_DAYS = 90;

const jobs = new Map<string, Promise<HairEmbedding | null>>();
/** 전처리 시작·끝 시각 (테스트 모드 표시용) */
const times = new Map<string, { start: number; end?: number; failed?: boolean }>();

/**
 * selfieId의 전처리를 시작한다 (이미 있으면 그대로). source는 업로드 원본 파일이 좋다 (3:4 자르기 전).
 * 실패하면 null (분석은 Gemini 값만으로 계속).
 */
export function startEmbedding(selfieId: string, source: Blob | string, expectedModel: string): Promise<HairEmbedding | null> {
  const have = jobs.get(selfieId);
  if (have) return have;
  const t = { start: performance.now() } as { start: number; end?: number; failed?: boolean };
  times.set(selfieId, t);
  const job = (async () => {
    const blob = typeof source === 'string' ? await (await fetch(source)).blob() : source;
    const { embedImage, embedModelId } = await import('../../embed');
    // 서버와 설정이 다르면 돌리지 않는다 (서버가 어차피 쓰지 않음)
    if ((await embedModelId()) !== expectedModel) return null;
    const r = await embedImage(blob);
    return {
      embedModel: r.embedModel,
      faceOk: r.faceOk,
      undetermined: r.undetermined,
      length: r.length ? Array.from(r.length) : null,
      texture: r.texture ? Array.from(r.texture) : null,
      rule: r.rule,
    } satisfies HairEmbedding;
  })()
    .catch((err: Error) => {
      console.warn('[hair] 전처리 실패', err.message);
      t.failed = true;
      return null;
    })
    .finally(() => (t.end = performance.now()));
  jobs.set(selfieId, job);
  // 오래된 셀카의 결과는 버린다
  for (const key of [...jobs.keys()].slice(0, -2)) {
    jobs.delete(key);
    times.delete(key);
  }
  return job;
}

const within = <T,>(p: Promise<T>, ms: number, fallback: T) =>
  Promise.race([p, new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms))]);

export interface HairAnalysisResult {
  analysis: HairAnalysis;
  /** 분류기 기능이 켜져 있을 때만 (분석 피드백으로 돌려보낸다) */
  record?: HairMergeRecord;
  /** 기기 확인용: 전처리 시간(모델 받기 포함), Gemini 뒤 더 기다린 시간, 결과 */
  timing?: { embedMs: number | null; extraWaitMs: number; outcome: 'done' | 'timeout' | 'failed' | 'skipped' };
}

/** 셀카 분석: 꺼져 있으면 Gemini만, 켜져 있으면 Gemini + 전처리 → 서버 병합 */
export async function analyzeSelfie(selfie: string, selfieId: string | undefined, status: StatusResponse | undefined): Promise<HairAnalysisResult> {
  const hc = status?.hairClassifier;
  if (!hc || !selfieId) return { analysis: await api.analyzeHair(selfie) };
  // 촬영 때 원본으로 시작하지 못했으면(새로고침 등) 정규화된 셀카로 한다
  const embedding = startEmbedding(selfieId, selfie, hc.embedModel);
  const analysis = await api.analyzeHair(selfie);
  const waitStart = performance.now();
  const emb = await within(embedding, EMBED_WAIT_MS, null);
  const t = times.get(selfieId);
  const timing: HairAnalysisResult['timing'] = {
    embedMs: t?.end != null ? Math.round(t.end - t.start) : null,
    extraWaitMs: Math.round(performance.now() - waitStart),
    outcome: emb ? 'done' : t?.failed ? 'failed' : t?.end == null ? 'timeout' : 'skipped',
  };
  try {
    return { ...(await api.mergeHair({ analysis, embedding: emb })), timing };
  } catch {
    return { analysis, timing };
  }
}

const DAY = 24 * 60 * 60 * 1000;

/** 최근 RECENT_PERM_DAYS일 안에 펌 */
export function hasRecentPerm(history: Treatment[], today = new Date()): boolean {
  return history.some((t) => t.type === 'perm' && t.date && today.getTime() - Date.parse(t.date) <= RECENT_PERM_DAYS * DAY);
}

/** AI Hub 데이터 출처 표시 (약관 1항) — 분류기 결과를 보여 주는 화면에 */
export const K_HAIR_ATTRIBUTION =
  "이 서비스는 과학기술정보통신부와 한국지능정보사회진흥원의 「지능정보산업 인프라 조성」 사업의 결과로 구축된 AI Hub '한국인 헤어스타일 이미지' 데이터를 활용했습니다.";
