import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useAuth } from '../../account/AuthProvider';
import { BottomSheet, Button, Modal, Notice, PillButton } from '../../ui';
import pencilWhite from '../../ui/assets/pencil-white.svg';
import refreshIcon from '../../ui/assets/refresh.svg';
import remakeOther from '../../ui/assets/remake-other.png';
import remakeSame from '../../ui/assets/remake-same.png';
import { useFlow } from '../FlowProvider';
import { canvasToBlob, renderCard } from '../lib/card';
import { historyKinds, profileSummary } from '../lib/labels';
import { buildRequestNote } from '../lib/requestNote';
import { currentGeneration } from '../lib/state';
import { BeforeAfter } from '../ui/BeforeAfter';
import { FlowScreen } from '../ui/FlowScreen';

const fileName = () => {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `iroke-hair-card-${y}${m}${d}.png`;
};

/**
 * 6/6 전달카드.
 * - 시안완성 (Figma 459:648) + 다시제작 시트 (459:734)
 * - ?view=card 카드제작완성 (459:668) + 디자이너 구할까요? 팝업 (로그인 459:1387 · 비로그인 521:2138)
 */
const DESIGNER_REQUEST = '/designer-request';

export function CardStep() {
  const { state, dispatch, status, promptVersion, startGeneration } = useFlow();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const view = params.get('view') === 'card' ? 'card' : 'result';
  const result = currentGeneration(state, promptVersion);
  const { selfie, profile, styleTag } = state;

  const autoNote = useMemo(() => (profile && styleTag ? buildRequestNote(profile, styleTag) : ''), [profile, styleTag]);
  const note = state.requestNote ?? autoNote;

  const [remake, setRemake] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);
  const [noteDraft, setNoteDraft] = useState(note);
  const [askDesigner, setAskDesigner] = useState(false);
  const { user, mode, login } = useAuth();
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginError, setLoginError] = useState('');
  const [message, setMessage] = useState('');
  const blobRef = useRef<Blob | null>(null);
  const sharingRef = useRef(false);
  const [ready, setReady] = useState(false);
  const [renderError, setRenderError] = useState(false);
  const [renderTick, setRenderTick] = useState(0);
  const [savePreviewUrl, setSavePreviewUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!message) return;
    const id = window.setTimeout(() => setMessage(''), 3000);
    return () => window.clearTimeout(id);
  }, [message]);

  useEffect(() => {
    return () => {
      if (savePreviewUrl) URL.revokeObjectURL(savePreviewUrl);
    };
  }, [savePreviewUrl]);

  // 저장할 PNG를 미리 그려 둔다 (입력이 멈추면 다시 그림)
  useEffect(() => {
    if (view !== 'card' || !result || !selfie || !profile || !styleTag) return;
    let alive = true;
    setReady(false);
    setRenderError(false);
    const id = window.setTimeout(async () => {
      let canvas: HTMLCanvasElement | null = null;
      try {
        canvas = await renderCard({ after: result.image, styleTag, profile, note, date: new Date() });
        const blob = await canvasToBlob(canvas);
        if (!alive) return;
        blobRef.current = blob;
        setReady(true);
      } catch (err) {
        console.error('[card] 그리기 실패', err);
        if (alive) setRenderError(true);
      } finally {
        if (canvas) {
          canvas.width = 0;
          canvas.height = 0;
        }
      }
    }, 250);
    return () => {
      alive = false;
      window.clearTimeout(id);
    };
  }, [view, result, selfie, profile, styleTag, note, renderTick]);

  if (!result || !selfie || !profile || !styleTag) return null;

  const downloadBlob = (blob: Blob) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName();
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    setMessage('이미지를 저장했어요.');
  };

  /** 휴대폰은 공유 시트(사진 앱에 저장 포함), 인앱 브라우저는 길게 눌러 저장 시트, 그 외는 바로 내려받기 */
  const save = async () => {
    if (renderError) {
      setRenderTick((n) => n + 1);
      return;
    }
    const blob = blobRef.current;
    if (!blob || sharingRef.current) return;
    const file = new File([blob], fileName(), { type: 'image/png' });
    if (navigator.canShare?.({ files: [file] })) {
      sharingRef.current = true;
      try {
        await navigator.share({ files: [file], title: 'IROKE 헤어 카드', text: styleTag });
        return;
      } catch (err) {
        if ((err as Error).name === 'AbortError') return;
      } finally {
        sharingRef.current = false;
      }
    }
    const isCoarsePointer = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;
    if (isCoarsePointer) {
      if (savePreviewUrl) URL.revokeObjectURL(savePreviewUrl);
      setSavePreviewUrl(URL.createObjectURL(blob));
      return;
    }
    downloadBlob(blob);
  };

  if (view === 'result') {
    return (
      <FlowScreen
        step={5}
        title={`${styleTag} 시안이\n완성되었어요!`}
        sub="가운데 선을 밀어 지금 모습과 비교해 보세요."
        onBack={() => navigate('/flow/generate')}
        bottom={<Button onClick={() => setParams({ view: 'card' })}>전달 카드 만들기 →</Button>}
      >
        <div className="flow-photo">
          <div className="photo-card photo-card--lg">
            <BeforeAfter before={selfie} after={result.image} />
          </div>
          <div className="photo-actions">
            <PillButton onClick={() => setRemake(true)}>
              <img src={refreshIcon} alt="" />
              다시 만들기
            </PillButton>
          </div>
          {status?.mode === 'mock' && <p className="photo-caption">MOCK 모드라 셀카가 그대로 돌아와요.</p>}
        </div>

        <BottomSheet open={remake} onClose={() => setRemake(false)} title="다시 만드시겠어요?">
          <div className="remake">
            <button
              type="button"
              className="remake__tile"
              onClick={() => {
                startGeneration();
                navigate('/flow/generate');
              }}
            >
              <img src={remakeSame} alt="" width={72} height={72} />
              같은 조건으로 →
            </button>
            <button type="button" className="remake__tile" onClick={() => navigate('/flow/reference')}>
              <img src={remakeOther} alt="" width={78} height={78} />
              다른 조건으로 →
            </button>
          </div>
        </BottomSheet>
      </FlowScreen>
    );
  }

  const cells: [string, string][] = [...profileSummary(profile), ['시술 이력', historyKinds(profile)]];

  return (
    <FlowScreen
      step={5}
      tone="dark"
      title={'미용사님께 이 카드를\n보여주세요!'}
      sub="시안과 내 모발 상태, 요청 사항을 한 장에 담았어요."
      onBack={() => setParams({}, { replace: true })}
      bottom={
        <div className="button-row">
          <Button variant="glass" onClick={save} disabled={!ready && !renderError}>
            {renderError ? '다시 시도' : ready ? '이미지저장' : '준비 중…'}
          </Button>
          <Button onClick={() => setAskDesigner(true)}>디자이너 구하기</Button>
        </div>
      }
    >
      <div className="hair-card">
        <div className="hair-card__photo">
          <img src={result.image} alt={`${styleTag} AI 시안`} />
          <div className="hair-card__info">
            <p className="hair-card__style">{styleTag}</p>
            <dl className="hair-card__grid">
              {cells.map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
        <button
          type="button"
          className="hair-card__note"
          aria-label="요청사항 고치기"
          onClick={() => {
            setNoteDraft(note);
            setNoteOpen(true);
          }}
        >
          <span className="hair-card__note-title">
            요청사항
            <img src={pencilWhite} alt="" />
          </span>
          <span className="hair-card__note-text">{note}</span>
        </button>
      </div>
      <p className="visually-hidden" role="status" aria-live="polite">
        {message}
      </p>
      {message && <p className="photo-caption photo-caption--light">{message}</p>}

      <BottomSheet
        open={noteOpen}
        onClose={() => setNoteOpen(false)}
        title="요청사항"
        footer={
          <Button
            onClick={() => {
              dispatch({ type: 'setRequestNote', requestNote: noteDraft === autoNote ? undefined : noteDraft });
              setNoteOpen(false);
            }}
          >
            확인
          </Button>
        }
      >
        <textarea
          className="u-textarea"
          rows={6}
          maxLength={400}
          value={noteDraft}
          aria-label="미용사에게 전할 말"
          onChange={(e) => setNoteDraft(e.target.value)}
        />
        <div className="sheet-note-foot">
          {noteDraft !== autoNote && (
            <button type="button" className="flow-text-button" onClick={() => setNoteDraft(autoNote)}>
              자동 문구로 되돌리기
            </button>
          )}
          <span className="sheet-charcount">{noteDraft.length}/400</span>
        </div>
      </BottomSheet>

      <BottomSheet
        open={Boolean(savePreviewUrl)}
        onClose={() => setSavePreviewUrl(null)}
        title="이미지를 길게 눌러 저장해 주세요"
        footer={
          <Button
            variant="secondary"
            onClick={() => {
              if (blobRef.current) downloadBlob(blobRef.current);
              setSavePreviewUrl(null);
            }}
          >
            파일로 내려받기
          </Button>
        }
      >
        {savePreviewUrl && (
          <img
            src={savePreviewUrl}
            alt="IROKE 전달 카드"
            style={{ width: '100%', borderRadius: 12, display: 'block', WebkitTouchCallout: 'default' }}
          />
        )}
      </BottomSheet>

      {/* 로그인 O: 바로 디자이너 구하기 · 로그인 X: 카카오 로그인 뒤 디자이너 구하기로 돌아온다 */}
      <Modal
        open={askDesigner}
        onClose={() => setAskDesigner(false)}
        eyebrow="NEW"
        title={'이 카드로 디자이너를\n구해볼까요?'}
        body={
          user
            ? '지역을 정해 올리면 이 머리를 할 수 있는\n디자이너가 가능 여부와 가격대를 알려줘요.'
            : '디자이너에게 시안을 제안하려면\n로그인이 필요해요.'
        }
        actions={
          <>
            {user ? (
              <Button size="sm" onClick={() => navigate(DESIGNER_REQUEST)}>
                디자이너 구하기 →
              </Button>
            ) : (
              <Button
                size="sm"
                disabled={loginBusy}
                onClick={async () => {
                  setLoginBusy(true);
                  setLoginError('');
                  try {
                    await login(DESIGNER_REQUEST);
                    // 카카오는 페이지를 떠났다가 돌아온다. 개발용 로그인은 바로 이어 간다
                    if (mode !== 'kakao') navigate(DESIGNER_REQUEST);
                  } catch (err) {
                    setLoginError((err as Error).message);
                  } finally {
                    setLoginBusy(false);
                  }
                }}
              >
                {loginBusy ? '로그인 중…' : '로그인하러 가기 →'}
              </Button>
            )}
            {loginError && <Notice tone="error">{loginError}</Notice>}
            <Button size="sm" variant="secondary" onClick={() => setAskDesigner(false)}>
              지금은 안할래요
            </Button>
          </>
        }
      />
    </FlowScreen>
  );
}
