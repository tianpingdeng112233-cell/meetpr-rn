import { historyOffline, useHistoryCache } from './history-cache';
import type { PropsWithChildren } from 'react';
import { useRouter } from 'expo-router';
import { useSetLogs } from '@/api/domains/sets';
import { useSessionStore } from '@/api/session';
import { Screen } from '@/design';
import { useUnboundShell } from '@/navigation/unbound-shell';
import { ShellPreview, previewTitle, type HistoryPreview } from '@/navigation/ShellPreview';
import { historySetRange } from './summary-model';
import { growthRowsLocked } from './model';
import { ProgressPageHeader } from './ProgressPageHeader';
import { ProgressLoadState } from './ProgressLoadState';

export function useShellHistoryRecords() {
  const studentId = useSessionStore(state => state.user?.id ?? '');
  return useSetLogs(studentId, historySetRange(new Date()));
}

export function ShellHistoryPage({ page, children }: PropsWithChildren<{ page: HistoryPreview }>) {
  const shell = useUnboundShell();
  return shell ? <PersonalHistory page={page}>{children}</PersonalHistory> : children;
}

function PersonalHistory({ page, children }: PropsWithChildren<{ page: HistoryPreview }>) {
  const records = useShellHistoryRecords();
  const studentId = useSessionStore(state => state.user?.id);
  const router = useRouter();
  const cache = useHistoryCache(studentId ?? '', undefined, page === 'history' && !records.data && historyOffline(records));
  const logs = records.data?.logs ?? (records.isPending || historyOffline(records) ? cache : undefined);
  if (!logs) return <Screen>
    <ProgressPageHeader title={previewTitle(page)} onBack={() => router.back()} />
    <ProgressLoadState failed={records.isError} onRetry={() => void records.refetch()} />
  </Screen>;
  return growthRowsLocked(logs.filter(log => log.student_id === studentId).length) ? <ShellPreview page={page} /> : children;
}
