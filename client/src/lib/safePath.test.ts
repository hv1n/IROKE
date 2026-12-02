import { describe, expect, it } from 'vitest';
import { isInternalPath } from './safePath';

describe('isInternalPath', () => {
  it('앱 안 경로만 허용한다', () => {
    expect(isInternalPath('/my')).toBe(true);
    expect(isInternalPath('/requests/1?tab=a')).toBe(true);
    expect(isInternalPath('//example.com')).toBe(false);
    expect(isInternalPath('/\\example.com')).toBe(false);
    expect(isInternalPath('https://example.com')).toBe(false);
    expect(isInternalPath('my')).toBe(false);
    expect(isInternalPath('')).toBe(false);
    expect(isInternalPath(null)).toBe(false);
  });
});
