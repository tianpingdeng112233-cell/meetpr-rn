import type { PropsWithChildren } from 'react';
import { useRouter } from 'expo-router';
import { useSetLogs } from '@/api/domains/sets';
import { useSessionStore } from '@/api/session';
import { Screen } from '@/design';
import { useUnboundShell } from '@/navigation/unbound-shell';
import { ShellPreview, previewTitle, type HistoryPreview } from '@/navigation/ShellPreview';
import { dashboardE1RMRange, utcDateText } from './summary-model';
import { growthRowsLocked } from './model';
import { ProgressPageHeader } from './ProgressPageHeader';
import { ProgressLoadState } from './ProgressLoadState';

export function useShellHistoryRecords() {
  const studentId = useSessionStore(state => state.user?.id ?? '');
  return useSetLogs(studentId, { ...dashboardE1RMRange(utcDateText(new Date())), scope: 'all' });
}

export function ShellHistoryPage({ page, children }: PropsWithChildren<{ page: HistoryPreview }>) {
  const shell = useUnboundShell();
  return shell ? <PersonalHistory page={page}>{children}</PersonalHistory> : children;
}

function PersonalHistory({ page, children }: PropsWithChildren<{ page: HistoryPreview }>) {
  const records = useShellHistoryRecords();
  const router = useRouter();
  if (!records.data) return <Screen>
    <ProgressPageHeader title={previewTitle(page)} onBack={() => router.back()} />
    <ProgressLoadState failed={records.isError} onRetry={() => void records.refetch()} />
  </Screen>;
  return growthRowsLocked(records.data.logs.length) ? <ShellPreview page={page} /> : children;
}
