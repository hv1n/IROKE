// DINOv2-small ONNX (onnxruntime-web WASM, 스레드 1개). Python은 onnxruntime CPU로 같은 파일을 쓴다.
import type { InferenceSession } from 'onnxruntime-web';
import ortMjs from 'onnxruntime-web/ort-wasm-simd-threaded.mjs?url';
import ortWasm from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';
import { EMBED_CONFIG, modelUrl, type EmbedConfig } from './config';
import type { FloatImage } from './resample';
import { fetchVerified } from './segment';

const sessions = new Map<string, Promise<{ ort: typeof import('onnxruntime-web'); session: InferenceSession }>>();

function getSession(cfg: EmbedConfig, url: string) {
  let p = sessions.get(url);
  if (!p) {
    p = (async () => {
      const ort = await import('onnxruntime-web/wasm');
      ort.env.wasm.wasmPaths = { mjs: ortMjs, wasm: ortWasm };
      ort.env.wasm.numThreads = 1;
      const bytes = await fetchVerified(url, cfg.model.sha256);
      const session = await ort.InferenceSession.create(bytes, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
      return { ort: ort as unknown as typeof import('onnxruntime-web'), session };
    })();
    p.catch(() => sessions.delete(url));
    sessions.set(url, p);
  }
  return p;
}

/** 224×224 뷰(0~255) → CHW float32, (x/255 − mean)/std */
export function toTensorData(view: FloatImage, cfg = EMBED_CONFIG): Float32Array {
  const { width: w, height: h, data } = view;
  const out = new Float32Array(3 * w * h);
  for (let c = 0; c < 3; c++) {
    const mean = cfg.normalize.mean[c]!;
    const std = cfg.normalize.std[c]!;
    for (let i = 0; i < w * h; i++) out[c * w * h + i] = (data[i * 3 + c]! / 255 - mean) / std;
  }
  return out;
}

/** 뷰 → L2 정규화된 384차원 벡터 */
export async function embedView(view: FloatImage, cfg = EMBED_CONFIG, url = modelUrl(cfg)): Promise<Float32Array> {
  const { ort, session } = await getSession(cfg, url);
  const input = new ort.Tensor('float32', toTensorData(view, cfg), [1, 3, view.height, view.width]);
  const output = await session.run({ [session.inputNames[0]!]: input });
  const hidden = output[session.outputNames[0]!]!.data as Float32Array; // 1 × T × D
  const dims = output[session.outputNames[0]!]!.dims;
  const tokens = Number(dims[1]);
  const d = Number(dims[2]);
  const v = new Float64Array(d);
  if (cfg.model.pooling === 'cls') for (let j = 0; j < d; j++) v[j] = hidden[j]!;
  else {
    for (let t = 1; t < tokens; t++) for (let j = 0; j < d; j++) v[j] += hidden[t * d + j]!;
    for (let j = 0; j < d; j++) v[j] /= tokens - 1;
  }
  let norm = 0;
  for (let j = 0; j < d; j++) norm += v[j]! * v[j]!;
  norm = Math.sqrt(norm);
  return Float32Array.from(v, (x) => x / norm);
}
