// 미용사 전달 카드 저장 이미지 (Canvas). 6/6 카드 화면(Figma 459:668)과 같은 모양을 3배 크기로 그린다.
// 어두운 배경 위에 [시안 사진 + 스타일명·모발 정보] 카드, 그 아래 [요청사항] 반투명 패널. 원본 셀카는 넣지 않는다.
import type { HairProfile } from '@iroke/shared';
import { loadImage, makeCanvas } from './image';
import { historyKinds, profileSummary } from './labels';

export interface CardInput {
  /** AI 시안 */
  after: string;
  styleTag: string;
  profile: HairProfile;
  note: string;
  date: Date;
}

/** 화면 px → 이미지 px */
const S = 3;
const W = 1080;
const CARD_W = 321 * S;
const X = Math.round((W - CARD_W) / 2);
const TOP = 150;
const BOTTOM = 72;

const BG = '#535353';
const TEXT = '#f5f5f5';
const SUBTLE = 'rgba(245, 245, 245, 0.62)';
const FONT = '"Pretendard Variable", Pretendard, system-ui, -apple-system, sans-serif';
const FOOTER = 'AI 시안은 참고용이에요. 실제 결과는 모발 상태와 시술 방법에 따라 달라질 수 있어요.';

// 카드 치수 (flow.css .hair-card와 같은 값 × S)
const PHOTO_H = 444 * S;
const PHOTO_R = 39 * S;
const INFO_PAD = { top: 50 * S, side: 31 * S, bottom: 36 * S };
const STYLE = { size: 22 * S, line: 33 * S, gap: 12 * S };
// 세 칸은 안쪽 폭의 0 · 40 · 80% 지점에서 시작 (Figma 459:711)
const GRID = { cols: 3, colStarts: [0, 0.4, 0.8], colPad: 6 * S, rowGap: 19 * S, label: 11 * S, labelLine: 15 * S, value: 12 * S, valueLine: 16 * S };
const NOTE = { marginTop: 23 * S, padTop: 26 * S, padSide: 22 * S, padBottom: 28 * S, r: 30 * S, title: 17 * S, titleLine: 26 * S, gap: 4 * S, text: 13 * S, textLine: 20 * S };

const font = (weight: number, size: number) => `${weight} ${size}px ${FONT}`;
const formatDate = (d: Date) => `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;

/** 한글은 단어가 길어도 글자 단위로 줄바꿈할 수 있어야 한다 */
function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split('\n')) {
    let line = '';
    for (const word of paragraph.split(/(\s+)/)) {
      if (ctx.measureText(line + word).width <= maxWidth) {
        line += word;
        continue;
      }
      if (line.trim()) lines.push(line.trimEnd());
      line = '';
      for (const ch of word.trimStart()) {
        if (ctx.measureText(line + ch).width > maxWidth && line) {
          lines.push(line);
          line = '';
        }
        line += ch;
      }
    }
    lines.push(line.trimEnd());
  }
  return lines;
}

/** 칸보다 길면 글자를 줄이고, 최소 크기에서도 넘치면 말줄임표로 자른다 */
function fitText(ctx: CanvasRenderingContext2D, text: string, weight: number, size: number, maxWidth: number): string {
  let s = size;
  ctx.font = font(weight, s);
  while (s > size * 0.7 && ctx.measureText(text).width > maxWidth) ctx.font = font(weight, --s);
  if (ctx.measureText(text).width <= maxWidth) return text;
  let out = text;
  while (out.length > 1 && ctx.measureText(`${out}…`).width > maxWidth) out = out.slice(0, -1);
  return `${out}…`;
}

function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, w, h, r);
    return;
  }
  const rad = Math.min(r, w / 2, h / 2);
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function coverImage(ctx: CanvasRenderingContext2D, img: HTMLImageElement, x: number, y: number, w: number, h: number) {
  const scale = Math.max(w / img.naturalWidth, h / img.naturalHeight);
  const sw = w / scale;
  const sh = h / scale;
  ctx.drawImage(img, (img.naturalWidth - sw) / 2, (img.naturalHeight - sh) / 2, sw, sh, x, y, w, h);
}

export async function renderCard(input: CardInput): Promise<HTMLCanvasElement> {
  const cells: [string, string][] = [...profileSummary(input.profile), ['시술 이력', historyKinds(input.profile)]];
  const sampleText = `IROKE0123456789.요청사항${input.styleTag}${input.note}${cells.flat().join('')}${FOOTER}`;
  await Promise.all([
    document.fonts.load(font(700, 40), sampleText),
    document.fonts.load(font(600, 40), sampleText),
    document.fonts.load(font(500, 30), sampleText),
    document.fonts.load(font(400, 30), sampleText),
    document.fonts.ready,
  ]).catch(() => undefined);
  const after = await loadImage(input.after);

  // 1) 높이를 정하기 위해 글줄을 먼저 잰다
  const { canvas: measureCanvas, ctx: measure } = makeCanvas(1, 1);
  measure.font = font(600, STYLE.size);
  const styleLines = wrap(measure, input.styleTag, CARD_W - INFO_PAD.side * 2);
  measure.font = font(400, NOTE.text);
  const noteLines = wrap(measure, input.note.trim() || '-', CARD_W - NOTE.padSide * 2);
  measure.font = font(400, 30);
  const footerLines = wrap(measure, FOOTER, CARD_W);
  measureCanvas.width = 0;
  measureCanvas.height = 0;

  const rows = Math.ceil(cells.length / GRID.cols);
  const rowH = GRID.labelLine + GRID.valueLine;
  const infoH = INFO_PAD.top + styleLines.length * STYLE.line + STYLE.gap + rows * rowH + (rows - 1) * GRID.rowGap + INFO_PAD.bottom;
  const photoTop = TOP;
  const noteTop = photoTop + PHOTO_H + NOTE.marginTop;
  const noteH = NOTE.padTop + NOTE.titleLine + NOTE.gap + noteLines.length * NOTE.textLine + NOTE.padBottom;
  const footerTop = noteTop + noteH + 60;
  const H = footerTop + footerLines.length * 44 + BOTTOM;

  // 2) 그린다
  const { canvas, ctx } = makeCanvas(W, H);
  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, W, H);
  ctx.textBaseline = 'alphabetic';

  // 머리글: IROKE · 날짜
  ctx.fillStyle = TEXT;
  ctx.font = font(700, 42);
  ctx.fillText('IROKE', X, 96);
  ctx.font = font(500, 30);
  ctx.fillStyle = SUBTLE;
  ctx.textAlign = 'right';
  ctx.fillText(formatDate(input.date), X + CARD_W, 96);
  ctx.textAlign = 'left';

  // 요청사항 패널 (사진 카드 아래에 따로)
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.1)';
  ctx.shadowBlur = 34 * S;
  ctx.shadowOffsetX = 6 * S;
  ctx.shadowOffsetY = 8 * S;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.26)';
  roundRectPath(ctx, X, noteTop, CARD_W, noteH, NOTE.r);
  ctx.fill();
  ctx.restore();

  let y = noteTop + NOTE.padTop;
  ctx.fillStyle = TEXT;
  ctx.font = font(700, NOTE.title);
  ctx.fillText('요청사항', X + NOTE.padSide, y + NOTE.titleLine * 0.78);
  y += NOTE.titleLine + NOTE.gap;
  ctx.font = font(400, NOTE.text);
  noteLines.forEach((line, i) => ctx.fillText(line, X + NOTE.padSide, y + NOTE.textLine * 0.78 + i * NOTE.textLine));

  // 사진 카드
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.1)';
  ctx.shadowBlur = 32 * S;
  ctx.shadowOffsetX = 6 * S;
  ctx.shadowOffsetY = 8 * S;
  ctx.fillStyle = '#f5f5f5';
  roundRectPath(ctx, X, photoTop, CARD_W, PHOTO_H, PHOTO_R);
  ctx.fill();
  ctx.restore();

  ctx.save();
  roundRectPath(ctx, X, photoTop, CARD_W, PHOTO_H, PHOTO_R);
  ctx.clip();
  coverImage(ctx, after, X, photoTop, CARD_W, PHOTO_H);
  // 아래쪽 정보 영역 그라데이션 (투명 → #212121 72%)
  const infoTop = photoTop + PHOTO_H - infoH;
  const grad = ctx.createLinearGradient(0, infoTop, 0, photoTop + PHOTO_H);
  grad.addColorStop(0, 'rgba(47, 47, 47, 0)');
  grad.addColorStop(1, '#212121');
  ctx.fillStyle = grad;
  ctx.fillRect(X, infoTop, CARD_W, infoH);

  const left = X + INFO_PAD.side;
  y = infoTop + INFO_PAD.top;
  ctx.fillStyle = TEXT;
  ctx.font = font(600, STYLE.size);
  styleLines.forEach((line, i) => ctx.fillText(line, left, y + STYLE.line * 0.75 + i * STYLE.line));
  y += styleLines.length * STYLE.line + STYLE.gap;

  const inner = CARD_W - INFO_PAD.side * 2;
  cells.forEach(([label, value], i) => {
    const col = i % GRID.cols;
    const start = GRID.colStarts[col]! * inner;
    // 마지막 칸은 카드 오른쪽 여백까지 쓸 수 있다
    const end = col < GRID.cols - 1 ? GRID.colStarts[col + 1]! * inner : inner + INFO_PAD.side;
    const colW = end - start - GRID.colPad;
    const cx = left + start;
    const cy = y + Math.floor(i / GRID.cols) * (rowH + GRID.rowGap);
    ctx.fillStyle = TEXT;
    const fittedLabel = fitText(ctx, label, 400, GRID.label, colW);
    ctx.fillText(fittedLabel, cx, cy + GRID.labelLine * 0.8, colW);
    const fittedValue = fitText(ctx, value, 700, GRID.value, colW);
    ctx.fillText(fittedValue, cx, cy + GRID.labelLine + GRID.valueLine * 0.8, colW);
  });
  ctx.restore();

  // 안내 문구
  ctx.font = font(400, 30);
  ctx.fillStyle = SUBTLE;
  footerLines.forEach((line, i) => ctx.fillText(line, X, footerTop + 30 + i * 44));

  return canvas;
}

export function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG 변환 실패'))), 'image/png'));
}
