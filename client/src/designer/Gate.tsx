import type { ReactNode } from 'react';
import { Navigate } from 'react-router';
import { useAuth } from '../account/AuthProvider';
import { RequireLogin } from '../customer/RequireLogin';

/** 로그인 + 디자이너 등록이 필요한 화면. 미등록이면 디자이너 홈에서 안내 팝업 */
export function RequireDesigner({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  return <RequireLogin>{user?.designer ? children : <Navigate to="/pro?needRegister=1" replace />}</RequireLogin>;
}

/** 이미 등록한 디자이너가 /pro/register에 들어오면 디자이너 마이로 보낸다 */
export function RequireUnregisteredDesigner({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  return <RequireLogin>{user?.designer ? <Navigate to="/pro/my" replace /> : children}</RequireLogin>;
}
