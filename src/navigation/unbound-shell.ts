import { createContext, useContext, useEffect, useState } from 'react';
import { useSelfRoute } from '@/features/self-train/context';
import { useStudentHidden } from './student-visibility';
import type { BindRequest } from '@/api/domains/bind';
import { t } from '@/i18n';

export const UnboundShellContext = createContext<{
  pending: BindRequest | null;
  detailsOpen?: boolean;
  openDetails: () => void;
} | null>(null);

export function useUnboundShell() {
  const shell = useContext(UnboundShellContext);
  const covered = useStudentHidden();
  return useSelfRoute() === 'self' && !covered ? null : shell;
}

export function shellCoachName(request: BindRequest) {
  return request.coach_display_name?.trim() || t('student.firstRun.coach');
}

export function useWaitingTime(waiting: boolean) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, [waiting]);
  return now;
}

export function elapsedLabel(submittedAt: string, now: number): string {
  const minutes = Math.max(0, Math.floor((now - Date.parse(submittedAt)) / 60_000));
  const days = Math.floor(minutes / (24 * 60));
  const hours = Math.floor((minutes % (24 * 60)) / 60);
  const remainingMinutes = minutes % 60;
  if (days > 0) return t('student.pendingBindViewModel.copy002', [days, hours]);
  if (hours > 0) return t('student.pendingBindViewModel.copy003', [hours, remainingMinutes]);
  return t(remainingMinutes === 1 ? 'student.pendingBindViewModel.copy004.one' : 'student.pendingBindViewModel.copy004', [remainingMinutes]);
}

