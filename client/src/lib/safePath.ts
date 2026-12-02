/**
 * 쿼리·저장값으로 받은 이동 경로가 이 앱 안의 경로인지 확인한다.
 * "/"로 시작해도 "//host"나 "/\host"는 다른 사이트로 해석되므로 거절한다.
 */
export function isInternalPath(path: string | null | undefined): path is string {
  return typeof path === 'string' && path.startsWith('/') && !path.startsWith('//') && !path.startsWith('/\\');
}
