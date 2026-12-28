import { cacheDirectory, copyAsync } from 'expo-file-system/legacy';
import { Image } from 'react-native';
import { UploadInitiateRequestSchema, type Attachment } from '@/api/domains/uploads';
import { CreateVideoMarkerSchema, type VideoMarker } from '@/api/domains/video-markers';
import type { SetLog } from '@/api/domains/sets';
import type { Exercise } from '@/api/domains/exercises';
import { UploadCancelledError, type MultipartOptions } from '@/features/training/video-upload/multipart';
import { Directory, File, Paths } from 'expo-file-system';
import { createUUID } from '@/analytics/uuid';

type DemoUpload = { attachment: Attachment; localUri?: string; ready: boolean };
const uploads = new Map<string, DemoUpload>();
let markers: VideoMarker[] = [];
export function demoVideoUrl(id: string): string | null {
  const upload = uploads.get(id);
  return upload?.ready ? upload.localUri ?? null : null;
}
function removeDemoCopy(upload: DemoUpload) {
  if (upload.attachment.kind !== 'chat_video' || !upload.localUri) return;
  try { const file = new File(upload.localUri); if (file.exists) file.delete(); } catch { /* demo cache cleanup */ }
}
export function resetDemoUploads() { uploads.forEach(removeDemoCopy); uploads.clear(); markers = []; }

export async function uploadDemoParts(fileUri: string, partUrls: readonly { part_number: number; url: string }[], options: MultipartOptions) {
  const results = [...(options.completedParts ?? [])];
  for (const part of partUrls) {
    if (options.signal.aborted) throw new UploadCancelledError();
    const attachmentId = new URL(part.url).pathname.split('/')[1];
    const upload = uploads.get(attachmentId);
    if (!upload) throw new Error('Unknown demo upload');
    if (upload.attachment.kind === 'chat_video') {
      // Model a remote copy: the real outbox deletes its own source on success.
      if (!upload.localUri) {
        const folder = new Directory(Paths.cache, 'demo-chat-videos');
        folder.create({ intermediates: true, idempotent: true });
        const target = new File(folder, `${attachmentId}-${createUUID()}.${upload.attachment.content_type === 'video/quicktime' ? 'mov' : 'mp4'}`);
        try {
          await new File(fileUri).copy(target);
          if (options.signal.aborted || uploads.get(attachmentId) !== upload) throw new UploadCancelledError();
        } catch (error) {
          try { if (target.exists) target.delete(); } catch { /* best-effort partial-copy cleanup */ }
          throw error;
        }
        upload.localUri = target.uri;
      }
    } else upload.localUri = fileUri;
    if (!results.some(done => done.part_number === part.part_number)) {
      const completed = { part_number: part.part_number, etag: `"demo-${part.part_number}"` };
      await options.onPart?.(completed);
      results.push(completed);
    }
  }
  if (options.signal.aborted) throw new UploadCancelledError();
  options.onProgress(1);
  return results.sort((a, b) => a.part_number - b.part_number);
}

export function seedDemoVideos(logs: readonly SetLog[]) {
  for (const { ready_video_id: id, id: set_log_id, logged_at, student_id } of logs) {
    if (!id) continue;
    uploads.set(id, { ready: true, attachment: { id, kind: 'set_video', owner_id: student_id, set_log_id, oss_key: 'demo/' + id,
      filename: 'base.mp4', part_count: 1, content_type: 'video/mp4', size_bytes: 66897, actual_size_bytes: 66897, source_plan_id: null,
      source_coach_id: null, is_unlinked_explicit: false, status: 'ready', created_at: logged_at, updated_at: logged_at } });
  }
}

export function demoVideos(logs: readonly SetLog[], exercises: readonly Exercise[]) {
  return [...uploads.values()].filter(upload => upload.ready && upload.attachment.kind === 'set_video').map(({ attachment }) => {
    const log = logs.find(log => log.id === attachment.set_log_id);
    const exercise = exercises.find(exercise => exercise.id === log?.exercise_id);
    return { id: attachment.id, set_log_id: attachment.set_log_id, plan_exercise_id: log?.plan_exercise_id ?? null,
      exercise_name: exercise?.name_en ?? exercise?.name ?? null, set_index: log?.set_index ?? null, weight_kg: log?.weight_kg ?? null,
      reps: log?.reps ?? null, rpe: log?.rpe ?? null, content_type: attachment.content_type, size_bytes: attachment.size_bytes,
      filename: attachment.filename, created_at: attachment.created_at, logged_at: log?.logged_at ?? null };
  });
}

/** Undefined means the method/path is not implemented; the caller emits its normal 404. */
export async function uploadRoute(route: string, method: string, body: unknown, studentId: string, coachId: string, nextId: () => string) {
  const now = new Date().toISOString();
  if (route === '/uploads/initiate' && method === 'POST') {
    const input = UploadInitiateRequestSchema.parse(body);
    const id = nextId();
    uploads.set(id, { ready: false, attachment: { ...input, id, owner_id: studentId, oss_key: `demo/${id}`, filename: input.filename ?? null,
      set_log_id: input.set_log_id ?? null, source_plan_id: null, source_coach_id: null, is_unlinked_explicit: false,
      actual_size_bytes: input.size_bytes, status: 'ready', created_at: now, updated_at: now } });
    return { status: 200, payload: { attachment_id: id, upload_id: `demo-${id}`, part_urls: Array.from({ length: input.part_count }, (_, i) => ({ part_number: i + 1, url: `demo://upload/${id}/${i + 1}` })) } };
  }
  const match = route.match(/^\/uploads\/([^/]+)(?:\/(complete|abort|url))?$/);
  if (match) {
    const [, id, action] = match;
    const upload = uploads.get(id);
    if (!upload) return { status: 404, payload: { error: 'ATTACHMENT_NOT_FOUND' } };
    if ((!action && method === 'DELETE') || (action === 'abort' && method === 'POST')) {
      removeDemoCopy(upload);
      uploads.delete(id); markers = markers.filter(marker => marker.video_id !== id);
      return { status: 200, payload: {} };
    }
    if (action === 'complete' && method === 'POST') {
      if (!upload.localUri) return { status: 409, payload: { error: 'ATTACHMENT_NOT_READY' } };
      upload.ready = true;
      return { status: 200, payload: upload.attachment };
    }
    if (action === 'url' && method === 'GET' && upload.ready && !upload.localUri) {
      const clip = process.env.EXPO_PUBLIC_DEMO_MODE === '1' ? require('../../modules/training-video/android/src/test/resources/base.mp4') : null;
      if (clip == null) return { status: 409, payload: { error: 'ATTACHMENT_NOT_READY' } };
      const uri = Image.resolveAssetSource(clip).uri;
      // Metro supplies a URL. An installed Android package supplies a raw resource name.
      if (uri.includes('://')) upload.localUri = uri;
      else {
        const to = cacheDirectory + 'demo-training.mp4';
        await copyAsync({ from: uri, to });
        upload.localUri = to;
      }
    }
    if (action === 'url' && method === 'GET') return upload.ready && upload.localUri
      ? { status: 200, payload: { url: upload.localUri, expires_in: 900 } }
      : { status: 409, payload: { error: 'ATTACHMENT_NOT_READY' } };
  }
  const markerMatch = route.match(/^\/videos\/([^/]+)\/markers(?:\/([^/]+))?$/);
  if (markerMatch) {
    const [, videoId, markerId] = markerMatch;
    if (!uploads.get(videoId)?.ready) return { status: 404, payload: { error: 'ATTACHMENT_NOT_FOUND' } };
    if (method === 'GET' && !markerId) return { status: 200, payload: { markers: markers.filter(marker => marker.video_id === videoId) } };
    if (method === 'POST' && !markerId) {
      const marker: VideoMarker = { ...CreateVideoMarkerSchema.parse(body), id: nextId(), video_id: videoId, coach_id: coachId, created_at: now };
      markers.push(marker);
      return { status: 200, payload: marker };
    }
    if (method === 'DELETE' && markerId) { markers = markers.filter(marker => marker.video_id !== videoId || marker.id !== markerId); return { status: 200, payload: {} }; }
  }
}
