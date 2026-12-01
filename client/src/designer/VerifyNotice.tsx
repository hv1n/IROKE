import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { useAuth } from '../account/AuthProvider';
import { Notice } from '../ui';
import { designerApi } from './api';

/**
 * 면허 인증 대기·반려 안내 (디자인 없음).
 * 승인·반려는 관리자 화면 없이 DB에서 바꾼다 (IROKE_backend README '면허 승인'). 바뀐 상태는 새로고침이나 앱 재진입 시 반영된다.
 */
export function VerifyNotice() {
  const { user, refreshUser } = useAuth();
  const navigate = useNavigate();
  const status = user?.designer?.verifyStatus;
  const [reason, setReason] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    if (status !== 'rejected') return;
    let alive = true;
    designerApi
      .verification()
      .then((v) => {
        if (alive) setReason(v.rejectReason);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [status]);

  if (!status || status === 'verified') return null;

  const refresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await refreshUser();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div className="verify-notice">
      <Notice tone={status === 'rejected' ? 'error' : 'info'}>
        <span>
          {status === 'pending'
            ? '면허를 확인하고 있어요. 인증이 끝나면 응답할 수 있어요.'
            : reason
              ? `인증이 반려됐어요. (${reason}) 프로필 수정에서 다시 올려 주세요.`
              : '인증이 반려됐어요. 프로필 수정에서 다시 올려 주세요.'}
        </span>{' '}
        {status === 'rejected' ? (
          <button type="button" className="link-button" onClick={() => navigate('/pro/profile/edit')}>
            프로필 수정 →
          </button>
        ) : (
          <button type="button" className="link-button" disabled={refreshing} onClick={refresh}>
            {refreshing ? '확인 중…' : '상태 새로고침'}
          </button>
        )}
      </Notice>
    </div>
  );
}
