import { uploadsRepository } from '@/api/domains/uploads';
import { readSpeed } from './storage';

// The video list only covers the newest 100. A measurement survives media cleanup,
// but a cached log alone cannot prove its attachment still exists.
export const videoListLimit = 100;
export async function measuredAttachment(studentId: string, stableSetId: string, readyVideoId?: string | null) {
  if (readyVideoId === null) return;
  const result = await readSpeed({ studentId, stableSetId, attachmentId: readyVideoId });
  if (!result?.attachmentId) return;
  try {
    await uploadsRepository.url(result.attachmentId);
    return result.attachmentId;
  } catch { return; }
}
