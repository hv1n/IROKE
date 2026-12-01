import type { ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { useAuth } from '../account/AuthProvider';
import { KakaoButton } from '../account/KakaoButton';
import { AppScreen, Button, ScreenTitle } from '../ui';
import { PlainHeader } from './parts';

/** 로그인해야 쓰는 화면 (디자이너 구하기·요청내역·마이·디자이너 모드). 로그인 뒤 같은 화면으로 돌아온다 */
export function RequireLogin({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  if (user) return children;
  const isPro = location.pathname.startsWith('/pro');
  const here = location.pathname + location.search;
  return (
    <AppScreen
      tone="white"
      header={<PlainHeader onBack={() => navigate(isPro ? '/pro' : '/')} />}
      bottom={
        <div className="login-actions">
          <KakaoButton returnTo={here} />
          <Button variant="secondary" onClick={() => navigate(isPro ? '/pro' : '/')}>
            {isPro ? '디자이너 홈으로' : '홈으로'}
          </Button>
        </div>
      }
    >
      <ScreenTitle
        title={'로그인이 필요해요.'}
        sub={
          isPro
            ? '디자이너 등록·요청 게시판·응답 내역은\n카카오 로그인 뒤에 쓸 수 있어요.'
            : '디자이너 구하기·요청내역·마이는\n카카오 로그인 뒤에 쓸 수 있어요. AI 시안은 로그인 없이 만들 수 있어요.'
        }
      />
    </AppScreen>
  );
}
