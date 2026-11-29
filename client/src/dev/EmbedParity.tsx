// 개발 모드 전용: 전처리 일치 확인 (iroke-data/scripts/k_hair_embed_parity.py가 CDP로 부른다).
// window.__irokeEmbed(items, opts) → 이미지마다 벡터·마스크(비트 묶음, base64)·박스. 배포 번들에는 들어가지 않는다.
import { useEffect, useState } from 'react';
import { embedImage } from '../embed';

function packBits(mask: Uint8Array, cls: number): string {
  const bytes = new Uint8Array(Math.ceil(mask.length / 8));
  for (let i = 0; i < mask.length; i++) if (mask[i] === cls) bytes[i >> 3]! |= 0x80 >> (i & 7);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

interface Item {
  stem: string;
  url: string;
}

declare global {
  interface Window {
    __irokeEmbed?: (items: Item[], opts: { modelUrl: string; segmenterUrl: string; modelSha256?: string }) => Promise<unknown[]>;
  }
}

export default function EmbedParity() {
  const [status, setStatus] = useState('준비');
  useEffect(() => {
    window.__irokeEmbed = async (items, opts) => {
      const out: unknown[] = [];
      for (const [k, it] of items.entries()) {
        setStatus(`${k + 1}/${items.length}`);
        const blob = await (await fetch(it.url)).blob();
        const t0 = performance.now();
        const r = (await embedImage(blob, { ...opts, debug: true })) as Awaited<ReturnType<typeof embedImage>> & {
          mask: Uint8Array;
          width: number;
          height: number;
          lengthBox: number[] | null;
          textureBox: number[] | null;
        };
        out.push({
          stem: it.stem,
          ms: Math.round(performance.now() - t0),
          embedModel: r.embedModel,
          faceOk: r.faceOk,
          undetermined: r.undetermined,
          hairFrac: r.hairFrac,
          face: r.face,
          rule: r.rule,
          width: r.width,
          height: r.height,
          lengthBox: r.lengthBox,
          textureBox: r.textureBox,
          length: r.length ? Array.from(r.length) : null,
          texture: r.texture ? Array.from(r.texture) : null,
          hair: packBits(r.mask, 1),
          faceSkin: packBits(r.mask, 3),
        });
      }
      setStatus('끝');
      return out;
    };
    setStatus('대기');
    return () => {
      delete window.__irokeEmbed;
    };
  }, []);
  return <p style={{ padding: 24 }}>전처리 일치 확인 (개발용): {status}</p>;
}
