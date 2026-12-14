import { studentScope } from '@/analytics/student-action';
import { ApiError } from '@/api/client';
import { uploadsRepository } from '@/api/domains/uploads';
import { flushVideoUploads, updateUploadMaintenance, useVideoUploadStore } from './store';
import { reportUploadCode, uploadErrorCode } from './diagnostics';
import { debugStatus } from './debug';
import { injectResponse } from './upload-runner';

const running = new Map<string, Promise<void>>();
export function cleanAbandoned(studentId: string, active: () => boolean): Promise<void> {
  const pending = running.get(studentId);
  if (pending) return pending;
  const work = (async () => {
    for (const [attachmentId, item] of Object.entries(useVideoUploadStore.getState().abandoned)) {
      if (!active()) return;
      if (item.studentId !== studentId) continue;
      let injected: number | undefined;
      try {
        if (item.remove) await uploadsRepository.remove(attachmentId);
        else {
          if (__DEV__) {
            injected = debugStatus('abort');
            injectResponse('abort', injected);
          }
          await uploadsRepository.abort(attachmentId);
          if (__DEV__) console.log(`[122] abort ${item.uploadId ?? attachmentId} ok`);
        }
      } catch (error) {
        if (__DEV__ && !item.remove)
          console.log(
            `[122] abort ${item.uploadId ?? attachmentId} ${uploadErrorCode('abort', error)}${injected ? ' injected=' + injected : ''}`,
          );
        if (!(
          error instanceof ApiError &&
          ((error.status === 404 && error.code === 'ATTACHMENT_NOT_FOUND') ||
            (error.status === 409 && error.envelope?.status === 'aborted'))
        )) {
          const code = uploadErrorCode('abort', error);
          const state = useVideoUploadStore.getState();
          const record = state.records[`${studentId}:${item.stableSetId}`];
          const same = record && record.createdAt === item.createdAt;
          const siblings = Object.entries(state.abandoned).filter(
            ([, old]) =>
              old.studentId === studentId &&
              old.stableSetId === item.stableSetId &&
              old.createdAt === item.createdAt,
          );
          if (
            studentScope() && !siblings.some(([, old]) => old.reportedCodes.includes(code)) &&
            !(same && record.reportedCodes?.includes(code))
          ) {
            if (same) state.dispatch(studentId, item.stableSetId, { type: 'diagnostic', code });
            const abandoned = { ...state.abandoned };
            for (const [key, old] of siblings)
              abandoned[key] = { ...old, reportedCodes: [...old.reportedCodes, code] };
            updateUploadMaintenance({ abandoned });
            reportUploadCode(code, item.stableSetId);
          }
          // The server rejects abort on a finalized failed attachment. Delete that failed object.
          if (!(
            active() &&
            error instanceof ApiError &&
            error.status === 409 &&
            error.envelope?.status === 'failed'
          ))
            continue;
          try {
            await uploadsRepository.remove(attachmentId);
          } catch {
            continue;
          }
        }
      }
      const abandoned = { ...useVideoUploadStore.getState().abandoned };
      delete abandoned[attachmentId];
      updateUploadMaintenance({ abandoned });
    }
    await flushVideoUploads();
  })().finally(() => running.delete(studentId));
  running.set(studentId, work);
  return work;
}
