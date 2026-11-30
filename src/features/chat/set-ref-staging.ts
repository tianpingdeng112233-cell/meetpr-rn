import { create } from 'zustand';
import { chatRepository, type ChatSetRef } from '@/api/domains/chat';
import type { SetRefVideo } from './set-ref';
import { useVideoUploadStore } from '@/features/training/video-upload/store';

export type SetRefSendIntent = {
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
  stage: intent => set(state => ({ intents: { ...state.intents, [intent.conversationId]: intent } })),
  discard: (conversationId, clientId) => set(state => {
    if (clientId && state.intents[conversationId]?.clientId !== clientId) return state;
    const intents = { ...state.intents };
    delete intents[conversationId];
    return { intents };
  }),
}));

// A remounted conversation observes the same POST, including its resolved video.
const inFlight = new Map<string, { videoId?: string; receipt: ReturnType<typeof chatRepository.sendSetRef> }>();

export async function sendStagedSetRef(intent: SetRefSendIntent, signal?: AbortSignal) {
  const active = inFlight.get(intent.clientId);
  const videoId = active ? active.videoId : await waitForSetRefVideo(intent.video, signal);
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
