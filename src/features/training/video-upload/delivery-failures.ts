import type { VideoUploadRecord } from './model';

export function hasVideoDeliveryFailure(record: VideoUploadRecord): boolean {
  return record.status === 'failed';
}

export function videoDeliveryFailures(rows: readonly { stableSetId: string; exerciseId: string; upload: VideoUploadRecord }[]) {
  const failed = rows.filter(row => hasVideoDeliveryFailure(row.upload));
  const setIds = [...new Set(failed.map(row => row.stableSetId))];
  return { count: setIds.length, setIds, exerciseIds: [...new Set(failed.map(row => row.exerciseId))] };
}
