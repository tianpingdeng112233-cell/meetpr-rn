import { recordedReps } from '@/domain/plan/failure-reps';
import { studentScope, studentAction } from '@/analytics/student-action';
import { create } from 'zustand';
import { chatRepository, type ChatSetRef } from '@/api/domains/chat';
import { canonicalBody, ChatSetCardPresentation, normalizeSetRef, setRefBodyAllowed, type SetRefVideo } from './set-ref';
import { useVideoUploadStore } from '@/features/training/video-upload/store';

export type SetRefSendIntent = {
  visitId?:string;
  tracking?:{owner:string; clientId:string; confirmed?:boolean; received?:boolean; failed?:boolean};
  context?:import('@/analytics/student-action').StudentContext;
  autoSend?: boolean;
  pickerQuestion?: string;
  resendStatus?: 'sending' | 'failed';
  conversationId: string;
  clientId: string;
  setRef: ChatSetRef;
  body: string;
  displayExerciseName?: string;
  video: Exclude<SetRefVideo, { state: 'failed' }> | null;
};
export const useSetRefStagingStore = create<{
  intents: Record<string, SetRefSendIntent>;
  blockedNotices: { conversationId: string; clientId: string }[];
  notifyBlocked: (conversationId: string, clientId: string) => void;
  consumeBlocked: (clientId: string) => boolean;
  stage: (intent: SetRefSendIntent) => void;
  discard: (conversationId: string, clientId?: string) => void;
}>((set, get) => ({
  intents: {},
  blockedNotices: [],
  notifyBlocked: (conversationId, clientId) => set(state => ({ blockedNotices: [...state.blockedNotices, { conversationId, clientId }] })),
  consumeBlocked: clientId => {
    const notices = get().blockedNotices;
    if (!notices.some(notice => notice.clientId === clientId)) return false;
    set({ blockedNotices: notices.filter(notice => notice.clientId !== clientId) });
    return true;
  },
  stage: intent => {
    const owner = studentScope();
    const tracking = intent.tracking?.clientId === intent.clientId ? intent.tracking :
      owner ? {owner,clientId:intent.clientId} : undefined;
    set(state => ({ intents: { ...state.intents, [intent.conversationId]: tracking ? {...intent,tracking} : intent } }));
  },
  discard: (conversationId, clientId) => set(state => {
    if (clientId && state.intents[conversationId]?.clientId !== clientId) return state;
    const intents = { ...state.intents };
    delete intents[conversationId];
    return { intents };
  }),
}));

// Remounts and the poller can observe the same HTTP receipt. The send intent
// owns one tracker shared by those observers, never the text or attachment URL.
export function reportShare(intent:SetRefSendIntent,stage:'confirm'|'retry'|'accepted'|'failed',messageId?:string,attachmentFailed=false) {
  const receipt = intent.tracking;
  if (!receipt || receipt.owner !== studentScope() || receipt.received) return;
  if (stage === 'confirm' && receipt.confirmed || stage === 'failed' && receipt.failed) return;
  if (stage === 'accepted') receipt.received = true;
  if (stage === 'confirm') receipt.confirmed = true;
  receipt.failed = stage === 'failed';
  studentAction('message',{...intent.context,kind:'share',stage,visit_id:intent.visitId,client_id:intent.clientId,
    message_id:messageId,set_log_id:intent.setRef.setLogId ?? undefined,is_logged:intent.setRef.source==='logged',
    attachment:attachmentFailed?'failed':!intent.video?'none':stage==='accepted'||intent.video.state==='ready'?'included':'pending',
    offset_min:-new Date().getTimezoneOffset()},receipt.owner);
}

// A remounted conversation observes the same POST, including its resolved video.
const inFlight = new Map<string, { videoId?: string; receipt: ReturnType<typeof chatRepository.sendSetRef> }>();

export async function retryShareVideo(video: Exclude<SetRefVideo, {state:'ready'}>) {
  const split = video.recordKey.indexOf(':');
  const identity = { studentId: video.recordKey.slice(0, split), stableSetId: video.recordKey.slice(split + 1) };
  // Load native video dependencies only when a manual retry is requested.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { videoUploadManager } = require('@/features/training/video-upload/manager') as typeof import('@/features/training/video-upload/manager');
  const record = useVideoUploadStore.getState().records[video.recordKey];
  if (!record || record.createdAt !== video.createdAt) throw new Error('chat.videoUnavailable');
  if (record.status !== 'failed') return;
  if (videoUploadManager.needsReselection(identity)) throw new Error('chat.videoMissing');
  await videoUploadManager.retry(identity);
}

export async function sendStagedSetRef(intent: SetRefSendIntent, signal?: AbortSignal, retry = false) {
  if (retry && intent.video?.state === 'uploading' && !signal?.aborted) await retryShareVideo(intent.video);
  const active = inFlight.get(intent.clientId);
  const videoId = active ? active.videoId : await waitForSetRefVideo(intent.video, signal);
  if (videoId && intent.setRef.source === 'planned') {
    // A local upload may create the set log after the picker loaded. The API requires
    // a logged snapshot for a video. Never relabel the prescription as actual data.
    const video = intent.video;
    if (!video || video.state !== 'uploading') throw new Error('chat.videoUnavailable');
    const record = useVideoUploadStore.getState().records[video.recordKey];
    const request = record?.logRequest;
    if (!record || record.createdAt !== video.createdAt || record.attachmentId !== videoId ||
        !record.setLogId || !request || request.set_index + 1 !== intent.setRef.setNumber) throw new Error('chat.videoUnavailable');
    const snapshot = ChatSetCardPresentation({kind:'set_ref',set_ref:intent.setRef,body:intent.body});
    if (!snapshot) throw new Error('chat.videoUnavailable');
    const logged = normalizeSetRef({...intent.setRef,source:'logged',planSetId:null,setLogId:record.setLogId,
      weightKg:request.weight_kg,reps:recordedReps(intent.setRef.reps === null, request.reps),repsMax:null,rpe:request.rpe ?? null,dayDate:request.logged_date ?? intent.setRef.dayDate});
    const body = canonicalBody(logged,snapshot.note);
    if (!setRefBodyAllowed(body)) throw new Error('chat.videoUnavailable');
    intent.body = body;
    intent.setRef = logged;
  }
  // Freeze the attachment on the bubble so a network retry sends the original payload.
  intent.video = videoId ? { state: 'ready', videoId } : null;
  const existing = inFlight.get(intent.clientId);
  if (existing) return existing.receipt;
  if (signal?.aborted) throw new Error('chat.videoUnavailable');
  const receipt = chatRepository.sendSetRef(intent.conversationId, {
    body: intent.body, clientID: intent.clientId, setRef: intent.setRef, ...(videoId ? { videoId } : {}),
  });
  inFlight.set(intent.clientId, { videoId, receipt });
  try { return await receipt; }
  finally { inFlight.delete(intent.clientId); }
}

/** Subscribe before reading, and retain local identity until the remote attachment exists. */
export function waitForSetRefVideo(video: SetRefSendIntent['video'], signal?: AbortSignal): Promise<string | undefined> {
  if (signal?.aborted) return Promise.reject(new Error('chat.videoUnavailable'));
  if (!video) return Promise.resolve(undefined);
  if (video.state === 'ready') return Promise.resolve(video.videoId);
  // attachmentId belongs to a renewable server upload session; createdAt identifies the local selection.
  return new Promise((resolve, reject) => {
    const finish = (id?: string, error?: string) => {
      unsubscribe(); signal?.removeEventListener('abort', aborted);
      if (error) reject(new Error(error)); else resolve(id);
    };
    const aborted = () => finish(undefined, 'chat.videoUnavailable');
    const check = () => {
      const record = useVideoUploadStore.getState().records[video.recordKey];
      if (!record || record.createdAt !== video.createdAt || record.status === 'none') finish(undefined, 'chat.videoUnavailable');
      else if (record.status === 'failed') finish(undefined, 'chat.videoFailed');
      else if (record.status === 'uploaded') finish(record.attachmentId ?? undefined, record.attachmentId ? undefined : 'chat.videoUnavailable');
    };
    const unsubscribe = useVideoUploadStore.subscribe(check);
    signal?.addEventListener('abort', aborted, { once: true });
    check();
  });
}
