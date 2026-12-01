import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import type { BoardDetail as Detail } from '@iroke/shared';
import { PlainHeader } from '../customer/parts';
import { historyKinds, profileSummary } from '../flow/lib/labels';
import { AppScreen, Button, Notice, PillButton, ScreenTitle } from '../ui';
import { DIFFICULTY_LABELS } from './labels';
import { useAuth } from '../account/AuthProvider';
import { boardCondition, designerApi } from './api';
import { VerifyNotice } from './VerifyNotice';

/** 요청 상세 (Figma 547:5611). 손님 6/6 카드와 같은 모양, 어두운 화면 */
export function BoardDetail() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const [b, setB] = useState<Detail | null>(null);
  const [error, setError] = useState('');
  const [retryTick, setRetryTick] = useState(0);
  const verified = useAuth().user?.designer?.verifyStatus === 'verified';

  useEffect(() => {
    let alive = true;
    setError('');
    designerApi
      .getBoard(id)
      .then((res) => {
        if (alive) setB(res);
      })
      .catch((e: Error) => {
        if (alive) setError(e.message);
      });
    return () => {
      alive = false;
    };
  }, [id, retryTick]);

  const cells: [string, string][] = b ? [...profileSummary(b.card.profile), ['시술 이력', historyKinds(b.card.profile)]] : [];
  const goBack = () => {
    if (window.history.length > 1) navigate(-1);
    else navigate('/pro/board');
  };
  const ctaLabel = b?.myResponse
    ? '이미 응답했어요'
    : b && b.status !== 'open'
      ? '마감된 요청이에요'
      : !verified
        ? '면허 인증 후 응답 가능'
        : '응답보내기';

  return (
    <AppScreen
      tone="dark"
      header={<PlainHeader light onBack={goBack} />}
      bottom={
        <div className="button-row">
          <Button variant="glass" onClick={goBack}>
            뒤로가기
          </Button>
          <Button disabled={!b || !verified || Boolean(b.myResponse) || b.status !== 'open'} onClick={() => navigate(`/pro/board/${id}/respond`)}>
            {ctaLabel}
          </Button>
        </div>
      }
    >
      <ScreenTitle
        title={'고객님의 모발정보가 담긴\n전달카드 내용이에요.'}
        sub={b ? `${boardCondition(b)} · 난이도 ${DIFFICULTY_LABELS[b.difficulty]}` : '시안과 모발 상태, 요청 사항을 한 장에 담았어요.'}
      />
      {!verified && <VerifyNotice />}
      {error && (
        <>
          <Notice tone="error">{error}</Notice>
          <div className="retry-row">
            <PillButton onClick={() => setRetryTick((n) => n + 1)}>다시 불러오기</PillButton>
          </div>
        </>
      )}
      {!b && !error && (
        <p className="flow-loading" role="status">
          <span className="u-spinner" aria-hidden="true" />
          전달카드를 불러오고 있어요
        </p>
      )}
      {b && (
        <div className="hair-card">
          <div className="hair-card__photo">
            {b.designImageUrl ? (
              <img src={b.designImageUrl} alt={`${b.styleTag} AI 시안 (얼굴 가림)`} />
            ) : (
              <span className="hair-card__placeholder">{verified ? '시안 이미지를 불러오지 못했어요' : '얼굴을 가린 시안은\n인증된 디자이너만 볼 수 있어요'}</span>
            )}
            <div className="hair-card__info">
              <p className="hair-card__style">{b.styleTag}</p>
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
          <div className="hair-card__note">
            <p className="hair-card__note-title">요청사항</p>
            <p className="hair-card__note-text">{b.card.requestText}</p>
            {b.card.riskWarnings.length > 0 && <p className="hair-card__warn">주의: {b.card.riskWarnings.join(' · ')}</p>}
          </div>
        </div>
      )}
    </AppScreen>
  );
}
