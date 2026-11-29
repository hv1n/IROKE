// 전처리 설정 (IROKE_backend/src/shared/config/embed.json의 파일째 복사본). 해시는 파일 바이트의 sha256 앞 8자리.
import raw from '@iroke/shared/config/embed.json?raw';

export interface EmbedConfig {
  version: number;
  decode: { maxEdge: number };
  segmenter: { model: string; url: string; sha256: string; classes: { hair: number; faceSkin: number; clothes: number } };
  face: { minSkinFraction: number; trim: number };
  hair: { minFraction: number; trim: number; bottomBand: number };
  fill: [number, number, number];
  lengthView: { side: number; top: number };
  textureView: { minSide: number; maxSide: number };
  /** 기장 분류기에 벡터와 함께 넣는 규칙 특징 (v2) */
  lengthRule: { hairEndQuantile: number; clothesTopQuantile: number; minClothesFraction: number };
  resize: { kernel: 'triangle'; size: number };
  normalize: { mean: [number, number, number]; std: [number, number, number] };
  model: { name: string; source: string; revision: string; file: string; sha256: string; pooling: 'cls' | 'mean' };
}

export const EMBED_CONFIG = JSON.parse(raw) as EmbedConfig;

export async function sha256Hex(bytes: ArrayBuffer | Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes as BufferSource);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** "dinov2-small@v1+<해시 8자리>" — 서버는 자기 설정과 다르면 분류기를 쓰지 않는다 */
export async function embedModelId(cfg = EMBED_CONFIG): Promise<string> {
  const hash = (await sha256Hex(new TextEncoder().encode(raw))).slice(0, 8);
  return `${cfg.model.name}@v${cfg.version}+${hash}`;
}

export const modelUrl = (cfg = EMBED_CONFIG) => `https://huggingface.co/${cfg.model.source}/resolve/${cfg.model.revision}/${cfg.model.file}`;
