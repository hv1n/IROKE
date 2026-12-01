import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { Dispatch, ReactNode } from 'react';
import { DEFAULT_PROMPT_VERSION, type PromptVersion, type StatusResponse } from '@iroke/shared';
import { ApiRequestError, api } from './api';
import { loadImage } from './lib/image';
import type { ClientErrorCode } from './lib/messages';
import { flowReducer, initialFlowState, inputKey, type FlowAction, type FlowState, type Generation } from './lib/state';
import { session } from './lib/storage';

// 진행 상황은 이 탭(sessionStorage)에만 둔다. 탭을 닫으면 사진과 결과가 함께 사라진다.
const KEY = 'iroke.flow';
const SELFIE_KEY = `${KEY}.selfie`;
const REFERENCE_KEY = `${KEY}.reference`;
const GEN_PREFIX = `${KEY}.gen.`;

type StoredState = Omit<FlowState, 'selfie' | 'reference' | 'generations'> & { generations: Omit<Generation, 'image'>[] };

function restore(): FlowState {
  const raw = session.get(KEY);
  if (!raw) return initialFlowState;
  try {
    const stored = JSON.parse(raw) as StoredState;
    const selfie = session.get(SELFIE_KEY) ?? undefined;
    const reference = session.get(REFERENCE_KEY) ?? undefined;
    const generations = stored.generations.flatMap((g) => {
      const image = session.get(GEN_PREFIX + g.generationId);
      return image ? [{ ...g, image }] : [];
    });
    return {
      ...initialFlowState,
      ...stored,
      selfie,
      selfieId: selfie ? stored.selfieId : undefined,
      reference,
      referenceId: reference ? stored.referenceId : undefined,
      generations,
    };
  } catch {
    return initialFlowState;
  }
}

/** 큰 이미지는 바뀔 때만 따로 쓴다. 먼저 만료 시안을 비워 공간을 확보하고, 저장 실패 시 오래된 이미지와 새 ID가 섞이지 않게 정리한다. */
function usePersist(state: FlowState) {
  const prev = useRef<FlowState | null>(null);
  useEffect(() => {
    const { selfie, reference, generations, ...rest } = state;

    // 1) 목록에서 빠진 오래된 시안부터 지워 공간을 먼저 확보한다
    const ids = new Set(generations.map((g) => g.generationId));
    for (const key of session.keys(GEN_PREFIX)) if (!ids.has(key.slice(GEN_PREFIX.length))) session.remove(key);

    // 용량이 꽉 차면 가장 오래된 시안부터 지우며 다시 시도한다
    const setWithEvict = (key: string, value: string, keepId?: string): boolean => {
      if (session.set(key, value)) return true;
      for (let i = generations.length - 1; i >= 0; i--) {
        const gid = generations[i]!.generationId;
        if (gid === keepId) continue;
        session.remove(GEN_PREFIX + gid);
        if (session.set(key, value)) return true;
      }
      return false;
    };

    const writeImage = (key: string, value: string | undefined, before: string | undefined): boolean => {
      if (value === before) return Boolean(value);
      if (!value) {
        session.remove(key);
        return false;
      }
      if (!setWithEvict(key, value)) {
        session.remove(key);
        console.warn(`[flow] 저장 공간이 부족해 ${key}를 저장하지 못함`);
        return false;
      }
      return true;
    };

    const selfieSaved = writeImage(SELFIE_KEY, selfie, prev.current?.selfie);
    const refSaved = writeImage(REFERENCE_KEY, reference, prev.current?.reference);

    const savedGenerations: Omit<Generation, 'image'>[] = [];
    for (const g of generations) {
      const { image, ...meta } = g;
      const already = prev.current?.generations.some((p) => p.generationId === g.generationId);
      const ok = already ? Boolean(session.get(GEN_PREFIX + g.generationId)) : setWithEvict(GEN_PREFIX + g.generationId, image, g.generationId);
      if (ok) savedGenerations.push(meta);
    }

    session.set(
      KEY,
      JSON.stringify({
        ...rest,
        selfieId: selfieSaved ? rest.selfieId : undefined,
        referenceId: refSaved ? rest.referenceId : undefined,
        generations: savedGenerations,
      }),
    );
    prev.current = state;
  }, [state]);
}

interface GenerationJob {
  key: string;
  startedAt: number;
}

interface FlowContextValue {
  state: FlowState;
  dispatch: Dispatch<FlowAction>;
  status?: StatusResponse;
  statusError: boolean;
  retryStatus: () => void;
  promptVersion: PromptVersion;
  /** 진행 중인 시안 생성 */
  job: GenerationJob | null;
  jobError: { key: string; code: ClientErrorCode } | null;
  /** 현재 입력으로 시안을 만든다. 자동 재시도는 하지 않는다. */
  startGeneration: () => void;
}

const FlowContext = createContext<FlowContextValue | null>(null);

export function FlowProvider({ children }: { children: ReactNode }) {
  const [state, rawDispatch] = useReducer(flowReducer, undefined, restore);
  usePersist(state);

  const [status, setStatus] = useState<StatusResponse>();
  const [statusError, setStatusError] = useState(false);
  const [statusAttempt, setStatusAttempt] = useState(0);
  useEffect(() => {
    let alive = true;
    setStatusError(false);
    api
      .status()
      .then((s) => alive && setStatus(s))
      .catch(() => alive && setStatusError(true));
    return () => {
      alive = false;
    };
  }, [statusAttempt]);

  const promptVersion = status?.promptVersion ?? state.generations[0]?.promptVersion ?? DEFAULT_PROMPT_VERSION;

  const stateRef = useRef(state);
  stateRef.current = state;
  const [job, setJob] = useState<GenerationJob | null>(null);
  const [jobError, setJobError] = useState<FlowContextValue['jobError']>(null);
  const running = useRef(false);
  const genEpoch = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  const dispatch = useCallback<Dispatch<FlowAction>>((action) => {
    if (action.type === 'reset') {
      genEpoch.current += 1;
      abortRef.current?.abort();
      abortRef.current = null;
      running.current = false;
      setJob(null);
      setJobError(null);
    }
    rawDispatch(action);
  }, []);

  const startGeneration = useCallback(async () => {
    const s = stateRef.current;
    const key = inputKey(s, promptVersion);
    if (running.current || !key || !s.selfie || !s.reference || !s.profile || !s.profileSource || !s.styleTag || !s.styleSource) return;
    running.current = true;
    const epoch = ++genEpoch.current;
    const ac = new AbortController();
    abortRef.current = ac;
    const started = performance.now();
    setJobError(null);
    setJob({ key, startedAt: Date.now() });
    try {
      // 비슷한 스타일을 고르면 레퍼런스 사진 대신 그 스타일의 특징 한 줄로 만든다
      const similar = s.styleSource.chosen === 'similar' ? s.styleAnalysis?.similarStyles[s.styleSource.similarIndex ?? -1] : undefined;
      const timeoutSignal = AbortSignal.timeout(75_000);
      const signal = typeof AbortSignal.any === 'function' ? AbortSignal.any([ac.signal, timeoutSignal]) : ac.signal;
      const res = await api.generate(
        {
          selfie: s.selfie,
          ...(similar ? { styleDescription: similar.description } : { reference: s.reference }),
          styleTag: s.styleTag,
          profile: s.profile,
          profileSource: s.profileSource,
          styleSource: s.styleSource,
        },
        signal,
      );
      // 표시 가능한 상태까지를 end-to-end 시간으로 잰다
      await loadImage(res.image)
        .then((img) => img.decode())
        .catch(() => undefined);
      if (epoch !== genEpoch.current) return;
      const clientLatencyMs = Math.round(performance.now() - started);
      const { image, generationId, model, latencyMs } = res;
      rawDispatch({
        type: 'addGeneration',
        generation: { key: inputKey(s, res.promptVersion) ?? key, generationId, image, model, promptVersion: res.promptVersion, latencyMs, createdAt: new Date().toISOString() },
      });
      api.reportTiming(generationId, { clientLatencyMs }).catch(() => undefined);
    } catch (err) {
      if (epoch !== genEpoch.current) return;
      setJobError({ key, code: err instanceof ApiRequestError ? err.code : 'generation_failed' });
    } finally {
      if (epoch === genEpoch.current) {
        abortRef.current = null;
        running.current = false;
        setJob(null);
      }
    }
  }, [promptVersion]);

  const value = useMemo<FlowContextValue>(
    () => ({
      state,
      dispatch,
      status,
      statusError,
      retryStatus: () => setStatusAttempt((n) => n + 1),
      promptVersion,
      job,
      jobError,
      startGeneration: () => void startGeneration(),
    }),
    [state, dispatch, status, statusError, promptVersion, job, jobError, startGeneration],
  );

  return <FlowContext.Provider value={value}>{children}</FlowContext.Provider>;
}

export function useFlow(): FlowContextValue {
  const ctx = useContext(FlowContext);
  if (!ctx) throw new Error('useFlow는 FlowProvider 안에서만 쓸 수 있음');
  return ctx;
}
