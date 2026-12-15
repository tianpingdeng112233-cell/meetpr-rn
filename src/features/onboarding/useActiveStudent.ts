import { useCallback, useLayoutEffect, useRef } from 'react';
import { useSessionStore } from '@/api/session';

import { isSameStudent } from './injury-consent';

// authenticatedRequest protects a single request. Check ownership between requests too.
export function useActiveStudent(studentId: string, visible = true) {
  const active = useRef(false);
  useLayoutEffect(() => {
    active.current = visible;
    return () => { active.current = false; };
  }, [studentId, visible]);
  const sameAccount = useCallback(
    () => isSameStudent(studentId, useSessionStore.getState().user?.id),
    [studentId],
  );
  const current = useCallback(() => active.current && sameAccount(), [sameAccount]);
  return { sameAccount, current };
}
