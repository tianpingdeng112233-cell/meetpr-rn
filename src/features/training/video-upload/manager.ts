import { VBT_ENABLED } from '../constants';
import { privacySignal } from '@/api/privacy-requests';
import { beginDelivery, deliveryEvent } from './telemetry';
import { studentScope, type StudentContext } from '@/analytics/student-action';
import { aliasRecordingSource, beginUploadPreparation, uploadPreparationFinished } from './recording-gallery';
import { holdPickerVideo } from './picker-cache';
import { cleanAbandoned } from './abandoned';
import { debugTierFault, uploadNow } from './debug';
import { selectUploadTier, WEAK_PART_BYTES } from './tier';
import { ZodError } from 'zod';
import { reportUploadCode, uploadErrorCode, reportVideoProcessingFailure } from './diagnostics';
import { ensureVideoSet } from '../set-sync/runtime';
import { t } from '@/i18n';
import { hasVideoDeliveryFailure } from './delivery-failures';
import { SerialTaskQueue } from '../serial-task-queue';
import { type SetLogUpsertRequest } from '@/api/domains/sets';
import { deliveredOriginal, originalCopyInProgress, pendingReceipt, recoverOriginals, retainOriginal, retireTranscodedSource, sweepOriginals } from './speed-originals';
import { bindSpeedAttachment, forgetSpeed, type SpeedHandoff } from '../vbt/storage';
import { coachFeedback } from '@/navigation/student-feedback';
import { AppState, ToastAndroid } from 'react-native';
import { listenForNetwork } from '@/api/network';
import { AnalyticsEvent, track } from '@/analytics';
import { ApiError } from '@/api/client';
import { uploadsRepository } from '@/api/domains/uploads';
import type {
  SelectedVideo,
  VideoUploadEvent,
  VideoUploadRecord,
} from './model';
import { sameVideo, VIDEO_PART_SIZE_BYTES, VIDEO_UPLOAD_ERRORS } from './model';
import {
  cancelVideoCompression,
  deleteLocalVideo,
  prepareTrainingVideo, prepareLowVideo, FrameRateUnavailable,
  retainVideoSource, holdLocalVideo,
  localVideoSize,
  cleanOrphanVideos,
  VideoNativeError,
} from './native';
import {
  MultipartDataError, PartUploadError, SwitchToLowVideo,
  UploadCancelledError,
  cleanInterruptedParts,
} from './multipart';
import {
  RestartPreparedUpload, sessionCannotComplete, partInvalidatesSession, hasAllVideoParts, runPreparedVideoUpload,
} from './upload-runner';
import { updateUploadMaintenance, useVideoUploadStore, flushVideoUploads, originalsLoaded, preserveVideoAttachment } from './store';
import {
  UploadRetryScheduler,
  type UploadFailure,
} from './retry-scheduler';
import { localRetentionRemovals, removedVideoUris } from './local-retention';
import { cancelLegacyUploadReminder, notifyUploadFailures } from './failure-notifier';

type UploadIdentity = { studentId: string; stableSetId: string };
type EnsureSetLog = () => Promise<string>;
type ActiveJob = {
  controller: AbortController;
  compressionId: string | null;
  networkChanged: boolean;
  done: Promise<void>;
};
const attachments = new Map<
  string,
  { sourceUri: string; done: Promise<void> }
>();
const pendingPhotoSaves = new Map<string, Promise<boolean>>();
const mutations = new Map<string, SerialTaskQueue>();
const jobs = new Map<string, ActiveJob>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();
const ensureCallbacks = new Map<string, EnsureSetLog>();
let activeStudent: string | null = null;
let activeSession: symbol | null = null;
const keyFor = (id: UploadIdentity) => `${id.studentId}:${id.stableSetId}`;
const recordFor = (id: UploadIdentity) =>
  useVideoUploadStore.getState().records[keyFor(id)];
function dispatch(
  id: UploadIdentity,
  event: VideoUploadEvent,
): VideoUploadRecord {
  return useVideoUploadStore
    .getState()
    .dispatch(id.studentId, id.stableSetId, event);
}
function isKnownNonNetworkFailure(error: unknown): boolean {
  if (error instanceof MultipartDataError || error instanceof ZodError) return true;
  const detail = error as { code?: unknown; message?: unknown } | null;
  if (detail?.code === 'VIDEO_PROCESSING_TIMEOUT') return true;
  // Android file APIs can supply an errno only in their message.
  const fileError = /\b(?:ENOSPC|ERR_FILE_(?:READ|WRITE)|ERR_UNABLE_TO_(?:READ|WRITE)_HANDLE|no space left(?: on device)?)\b/i;
  return (typeof detail?.code === 'string' && fileError.test(detail.code)) ||
    (typeof detail?.message === 'string' && fileError.test(detail.message));
}
export function classifyUploadFailure(error: unknown): UploadFailure {
  if (error instanceof ApiError && error.status === 409 && error.envelope?.status === 'completing') return 'network';
  if (error instanceof ApiError && error.status === 400 && error.code === 'UPLOAD_INVALID_PARTS') return 'session';
  if (partInvalidatesSession(error) || sessionCannotComplete(error)) return 'session';
  if (error instanceof ApiError || error instanceof PartUploadError) {
    const status = error.status ?? 0;
    if (status === 408 || status === 429 || status >= 500) return 'network';
    if (status >= 400 && status < 500) return 'deterministic';
  }
  const cause = error instanceof ApiError || error instanceof VideoNativeError ? error.cause : undefined;
  if (isKnownNonNetworkFailure(error) || isKnownNonNetworkFailure(cause)) return 'unknown';
  if (error instanceof VideoNativeError && error.deterministic) return 'deterministic';
  // Transport rejections can contain arbitrary localized text. Keep retrying by default.
  return 'network';
}
function notify(studentId: string) {
  notifyUploadFailures(() =>
    activeStudent === studentId
      ? Object.entries(useVideoUploadStore.getState().records).filter(
          ([key, record]) =>
            key.startsWith(`${studentId}:`) && record.status === 'failed',
        ).length
      : 0,
    studentId,
  );
}
function terminal(
  id: UploadIdentity,
  message = VIDEO_UPLOAD_ERRORS.processing,
) {
  dispatch(id, { type: 'failed', message });
  notify(id.studentId);
}
function resume(id: UploadIdentity, networkRestored = false): void {
  const key = keyFor(id);
  clearTimeout(timers.get(key));
  timers.delete(key);
  const record = recordFor(id);
  if (
    !record ||
    ['none', 'uploaded', 'failed'].includes(record.status) ||
    // attach starts this upload itself once its own snapshot is durable.
    (VBT_ENABLED && record.status === 'pending' && record.pendingOriginal && attachments.has(key)) ||
    id.studentId !== activeStudent ||
    jobs.has(key)
  )
    return;
  if (record.retry) {
    const decision = UploadRetryScheduler({
      ...record.retry,
      now: uploadNow(),
      networkRestored: networkRestored && record.retry.failure !== 'session',
    });
    if (decision.kind === 'terminal') {
      terminal(id);
      return;
    }
    if (decision.kind === 'scheduled') {
      timers.set(
        key,
        setTimeout(
          () => resume(id),
          Math.max(0, decision.retryAt - uploadNow()),
        ),
      );
      return;
    }
  }
  const ensure =
    ensureCallbacks.get(key) ??
    (async () => {
      const setLogId = recordFor(id)?.setLogId;
      if (setLogId) return setLogId;
      const request = recordFor(id)?.logRequest;
      if (!request)
        throw new VideoNativeError(VIDEO_UPLOAD_ERRORS.processing, {
          deterministic: true,
        });
      return ensureVideoSet(id.studentId, id.stableSetId, request);
    });
  void execute(id, ensure).catch(() => terminal(id));
}
function waitForSetLog(promise: Promise<string>, signal: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    const abort = () => reject(new UploadCancelledError());
    signal.addEventListener('abort', abort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
    if (signal.aborted) abort();
  });
}

function hasUsableLocalVideo(record: VideoUploadRecord): boolean {
  const uri = record.prepared ? record.lowFile?.uri ?? record.localUri : record.source?.uri;
  const bytes = uri ? localVideoSize(uri) : 0;
  return bytes > 0 && (!record.prepared || bytes === (record.lowFile?.sizeBytes ?? record.sizeBytes));
}

function canRegenerateLow(record: VideoUploadRecord) {
  return Boolean(record.lowFile && record.localUri && record.sizeBytes && localVideoSize(record.localUri) === record.sizeBytes);
}

export function hasRetryVideo(record: VideoUploadRecord): boolean {
  return canRegenerateLow(record) || hasUsableLocalVideo(record);
}

function requiresNewVideoFile(record: VideoUploadRecord): boolean {
  return !hasRetryVideo(record) && !hasAllVideoParts(record.session, record.parts);
}

function missingVideoError(): VideoNativeError {
  reportVideoProcessingFailure('source_file', { code: 'SOURCE_UNAVAILABLE' });
  return new VideoNativeError(t('student.videoDelivery.missingBody'), { deterministic: true });
}

function diagnostic(id: UploadIdentity, code: string) {
  if (!studentScope() || recordFor(id)?.reportedCodes?.includes(code)) return;
  dispatch(id, { type: 'diagnostic', code });
  reportUploadCode(code, id.stableSetId);
}

function rememberWeak(studentId: string) {
  updateUploadMaintenance({
    lastWeakAt: { ...useVideoUploadStore.getState().lastWeakAt, [studentId]: uploadNow() },
  });
}

function cleanup(studentId: string) {
  return cleanAbandoned(studentId, () => activeStudent === studentId);
}

async function transfer(
  id: UploadIdentity,
  setLogId: string,
  signal: AbortSignal,
): Promise<string> {
  for (;;) {
    if (signal.aborted) throw new UploadCancelledError();
    let record = recordFor(id)!;
    if (
      record.lowFile &&
      !hasUsableLocalVideo(record) &&
      !hasAllVideoParts(record.session, record.parts) &&
      canRegenerateLow(record)
    ) {
      record = dispatch(id, { type: 'lowFileMissing' });
      await flushVideoUploads();
    }
    if (record.tierDecision === 'requested') {
      try {
        if (__DEV__ && debugTierFault() === 'unavailable') throw new FrameRateUnavailable();
        if (__DEV__ && debugTierFault() === 'failed')
          throw new Error('Injected low export failure');
        const file = await prepareLowVideo(record.localUri!, signal);
        if (signal.aborted) {
          if (file.uri !== record.localUri) deleteLocalVideo(file.uri);
          throw new UploadCancelledError();
        }
        record = dispatch(id, { type: 'lowPrepared', file });
        diagnostic(id, 'video.upload.tier_low');
      } catch (error) {
        if (signal.aborted) throw error;
        record = dispatch(id, { type: 'tierFallback' });
        diagnostic(
          id,
          error instanceof FrameRateUnavailable
            ? 'video.upload.tier_low_unavailable'
            : 'video.upload.tier_low_failed',
        );
      }
      await flushVideoUploads();
    }
    if (!record.session && Object.keys(useVideoUploadStore.getState().abandoned).length)
      await cleanup(id.studentId);
    if (record.session)
      dispatch(id, { type: 'uploadStarted', attachmentId: record.session.attachment_id });
    try {
      return await runPreparedVideoUpload({
        videoId: id.stableSetId,
        localUri: record.lowFile?.uri ?? record.localUri!,
        sizeBytes: record.lowFile?.sizeBytes ?? record.sizeBytes!,
        setLogId,
        signal,
        session: record.session,
        parts: record.parts,
        sessionPartBytes: record.sessionPartBytes,
        newPartBytes:
          record.lowFile || record.hadNetworkFailure ? WEAK_PART_BYTES : VIDEO_PART_SIZE_BYTES,
        sampleSpeed: !record.tierDecision,
        onSession: async (session, partBytes) => {
          if (session) dispatch(id, { type: 'uploadSession', session, partBytes });
          await flushVideoUploads();
        },
        onExpired: async () => {
          const exhausted = (recordFor(id)?.restarts ?? 0) >= 3;
          dispatch(id, { type: 'sessionExpired', restart: !exhausted, exhausted });
          if (!exhausted) diagnostic(id, 'video.upload.session_restart');
          await flushVideoUploads();
          await cleanup(id.studentId);
          if (requiresNewVideoFile(recordFor(id)!)) throw missingVideoError();
          if (exhausted)
            throw new VideoNativeError(VIDEO_UPLOAD_ERRORS.processing, { deterministic: true });
        },
        onInvalidParts: async () => {
          const updated = dispatch(id, { type: 'invalidParts' });
          await flushVideoUploads();
          return updated.invalidPartsCount! > 3;
        },
        onPart: async (part) => {
          if (signal.aborted) throw new UploadCancelledError();
          dispatch(id, { type: 'partCompleted', part });
          await flushVideoUploads();
        },
        onError: (stage, error) => diagnostic(id, uploadErrorCode(stage, error)),
        onInitiated: () => {},
        onProgress: (progress) => {
          if (!signal.aborted) dispatch(id, { type: 'progress', progress });
        },
      });
    } catch (error) {
      if (error instanceof RestartPreparedUpload) continue;
      if (!(error instanceof SwitchToLowVideo) || signal.aborted) throw error;
      rememberWeak(id.studentId);
      dispatch(id, { type: 'tierRequested' });
      await flushVideoUploads();
    }
  }
}

async function run(
  id: UploadIdentity,
  ensureSetLog: EnsureSetLog,
  job: ActiveJob,
): Promise<void> {
  const signal = job.controller.signal;
  const check = () => {
    if (signal.aborted) throw new UploadCancelledError();
  };
  try {
    let record = recordFor(id);
    if (!record) return;
    if (requiresNewVideoFile(record)) throw missingVideoError();
    let setLogId = record.setLogId;
    if (!setLogId) {
      try {
        setLogId = await waitForSetLog(ensureSetLog(), signal);
      } catch (cause) {
        // These are local validation failures from the sheet's save queue.
        // API/transport errors keep their original retry classification.
        if (
          cause instanceof Error &&
          [
            'Set log unavailable',
            'Invalid set input',
            'Selected day is no longer current',
          ].includes(cause.message)
        ) {
          throw new VideoNativeError(
            t(
              cause.message === 'Selected day is no longer current'
                ? 'student.todayWorkoutScreen.copy024'
                : 'student.todayWorkoutViewModelRecordingError.copy004',
            ),
            { cause, deterministic: true },
          );
        }
        throw cause;
      } finally {
        ensureCallbacks.delete(keyFor(id));
      }
    }
    setLogId = await waitForSetLog(ensureVideoSet(id.studentId, id.stableSetId, record.logRequest, setLogId), signal);
    check();
    dispatch(id, { type: 'setLogReady', setLogId });
    await flushVideoUploads();
    check();
    record = recordFor(id)!;
    if (record.attachmentId && !record.session) {
      // An explicit replacement may still need to retire its previous remote attachment.
      await uploadsRepository.remove(record.attachmentId).catch(error => {
        if (!(error instanceof ApiError && error.status === 404)) throw error;
      });
      check();
      record = dispatch(id, { type: 'sessionExpired' });
      await flushVideoUploads();
    }
    if (!record.prepared || !record.localUri || !record.sizeBytes) {
      if (!record.source)
        throw new VideoNativeError(VIDEO_UPLOAD_ERRORS.processing, {
          deterministic: true,
        });
      const prepared = await prepareTrainingVideo(record.source, {
        signal,
        setCompressionCancellationId: (value) => {
          job.compressionId = value;
          if (signal.aborted) cancelVideoCompression(value);
        },
      });
      if (signal.aborted) {
        if (prepared.localUri !== record.source.uri)
          deleteLocalVideo(prepared.localUri);
        check();
      }
      const sourceUri = record.source.uri;
      aliasRecordingSource(sourceUri, prepared.localUri);
      uploadPreparationFinished(sourceUri);
      record = dispatch(id, { type: 'prepared', ...prepared });
      await flushVideoUploads();
      if (sourceUri !== prepared.localUri) {
        if (VBT_ENABLED && record.localVideoId) retireTranscodedSource(keyFor(id), sourceUri);
        else deleteLocalVideo(sourceUri);
      }
    }
    check();
    const attachmentId = await transfer(id, setLogId, signal);
    check();
    record = recordFor(id)!;
    const localFileUsable = hasUsableLocalVideo(record) || canRegenerateLow(record);
    const original = record.source?.uri;
    aliasRecordingSource(record.localUri!, attachmentId);
    if (VBT_ENABLED && record.localVideoId) pendingReceipt(record.localVideoId);
    dispatch(id, { type: 'succeeded', attachmentId });
    if (!localFileUsable) dispatch(id, { type: 'localCleared', keepOriginal: VBT_ENABLED });
    notify(id.studentId);
    try { await flushVideoUploads(); }
    catch (error) {
      // Delivery is final. Keep files referenced by the last durable snapshot.
      if (VBT_ENABLED && record.localVideoId) return;
      throw error;
    }
    if (!localFileUsable) deleteLocalVideo(record.localUri);
    if (original && original !== record.localUri) deleteLocalVideo(original);
    void track(AnalyticsEvent.MediaUpload, {
      stage: 'succeeded',
      context: 'set_log',
    });
    // Only a durable delivery can bind a result. Never wait for it in the upload job.
    if (VBT_ENABLED && record.localVideoId) {
      const { localVideoId } = record;
      deliveredOriginal(localVideoId);
      const stillDelivered = () => {
        const current = recordFor(id);
        return current?.status === 'uploaded' &&
          current.localVideoId === localVideoId && current.attachmentId === attachmentId;
      };
      void bindSpeedAttachment({ ...id, localVideoId }, attachmentId, signal, stillDelivered)
        .catch(() => coachFeedback.android(t('vbt.localError'), ToastAndroid.LONG));
    }
  } catch (error) {
    if (!job.networkChanged && (signal.aborted || error instanceof UploadCancelledError)) return;
    const record = recordFor(id);
    if (!record) return;
    const now = uploadNow();
    const failure = job.networkChanged ? 'network' : classifyUploadFailure(error);
    const retry = {
      firstFailureAt: record.retry?.firstFailureAt ?? now,
      lastFailureAt: now,
      failureCount: error instanceof ApiError && error.status === 400 && error.code === 'UPLOAD_INVALID_PARTS'
        ? record.invalidPartsCount ?? 1 : (record.retry?.failure === failure ? record.retry.failureCount : 0) + 1,
      failure,
    };
    if (
      (failure === 'network' || failure === 'unknown') &&
      error instanceof Error &&
      !(error instanceof ApiError) &&
      !(error instanceof PartUploadError) &&
      !['AbortError', 'TimeoutError'].includes(error.name)
    ) {
      // Keep native/JS rejection diagnostics; the waiting dispatch below persists them
      // with the unchanged retry classification, without a transient failed status.
      useVideoUploadStore.setState((state) => ({
        records: {
          ...state.records,
          [keyFor(id)]: { ...record, errorMessage: error.message },
        },
      }));
    }
    if (error instanceof ApiError && error.status === 429) await cleanup(id.studentId);
    dispatch(id, { type: 'waiting', retry });
    if (UploadRetryScheduler({ ...retry, now }).kind === 'terminal') {
      terminal(id, error instanceof VideoNativeError ? error.copy : undefined);
      void track(AnalyticsEvent.MediaUpload, { stage: 'failed', context: 'set_log' });
    }
    await flushVideoUploads();
  }
}
async function execute(
  id: UploadIdentity,
  ensure: EnsureSetLog,
): Promise<void> {
  const key = keyFor(id);
  if (jobs.has(key)) return jobs.get(key)!.done;
  if (privacySignal()?.aborted) return;
  const job: ActiveJob = {
    controller: new AbortController(),
    compressionId: null,
    networkChanged: false,
    done: Promise.resolve(),
  };
  jobs.set(key, job);
  job.done = run(id, ensure, job);
  try {
    await job.done;
  } finally {
    if (jobs.get(key) === job) jobs.delete(key);
    if (VBT_ENABLED && (recordFor(id)?.status !== 'uploaded' || !recordFor(id)?.localVideoId)) sweepOriginals();
    if (!job.controller.signal.aborted || job.networkChanged) resume(id, job.networkChanged);
  }
}
async function stop(id: UploadIdentity): Promise<void> {
  const key = keyFor(id);
  clearTimeout(timers.get(key));
  timers.delete(key);
  const job = jobs.get(key);
  // Explicit removal/replacement takes precedence over a pending network retry.
  if (job) job.networkChanged = false;
  job?.controller.abort();
  cancelVideoCompression(job?.compressionId ?? null);
  await job?.done;
}
async function removeRecord(id: UploadIdentity, confirmed?: VideoUploadRecord): Promise<void> {
  const checkedRecord = () => {
    const current = recordFor(id);
    if (confirmed && !sameVideo(confirmed, current)) throw new Error('Video changed');
    return current;
  };
  // A replacement queued ahead of us must not even have its upload stopped.
  checkedRecord();
  await stop(id);
  const record = checkedRecord();
  if (!record) return;
  if (record.attachmentId && !record.session)
    await uploadsRepository.remove(record.attachmentId).catch((error) => {
      if (!(error instanceof ApiError && error.status === 404)) throw error;
    });
  removedVideoUris(record).forEach(deleteLocalVideo);
  const current = recordFor(id);
  if (current && !sameVideo(record, current)) return;
  pendingPhotoSaves.delete(keyFor(id));
  dispatch(id, { type: 'remove' });
  if (VBT_ENABLED && record.localVideoId) {
    try { forgetSpeed(id); } catch { /* A removed attachment no longer matches a new recording. */ }
  }
  notify(id.studentId);
  ensureCallbacks.delete(keyFor(id));
  await flushVideoUploads();
  if (record.session) await cleanup(id.studentId);
}
async function sweep(): Promise<void> {
  const entries = Object.entries(useVideoUploadStore.getState().records);
  // Only the formal files can put pressure on the ordinary video cache.
  function uploadUris(row: VideoUploadRecord) {
    if (!VBT_ENABLED) return removedVideoUris(row);
    const uris = removedVideoUris({ localUri: row.localUri, source: row.source, lowFile: row.lowFile });
    if (!row.localVideoId || row.status !== 'uploaded') return uris;
    // A direct upload may still name the same file as its retained original.
    // Until the independent index arrives, this ownership is unknown.
    if (!originalsLoaded()) return [];
    return uris.filter(uri => uri !== row.speedOriginal?.uri && uri !== row.pendingOriginal?.uri);
  }
  const files = entries.map(([key, record]) => {
    const sizeBytes = uploadUris(record).reduce((sum, uri) => sum + localVideoSize(uri), 0);
    return {
      key, sizeBytes, createdAt: record.createdAt,
      uploaded: record.status === 'uploaded',
      prepared: record.prepared && (!VBT_ENABLED || !record.localVideoId || sizeBytes > 0),
    };
  });
  for (const key of localRetentionRemovals(files, Date.now())) {
    const separator = key.indexOf(':');
    const id = {
      studentId: key.slice(0, separator),
      stableSetId: key.slice(separator + 1),
    };
    const record = recordFor(id);
    // Delivered files need no cancellation. Do not yield between eligibility and deletion.
    if (!record || record.status !== 'uploaded') continue;
    uploadUris(record).forEach(deleteLocalVideo);
    dispatch(id, { type: 'localCleared', keepOriginal: VBT_ENABLED });
  }
  await flushVideoUploads();
}
function mutate<T>(
  id: UploadIdentity,
  operation: () => Promise<T>,
): Promise<T> {
  const key = keyFor(id);
  let queue = mutations.get(key);
  if (!queue) {
    queue = new SerialTaskQueue();
    mutations.set(key, queue);
  }
  return queue.enqueue(operation);
}
const remove = (id: UploadIdentity, confirmed?: VideoUploadRecord) => mutate(id, () => removeRecord(id, confirmed));

export const videoUploadManager = {
  needsReselection(id: UploadIdentity): boolean {
    const record = recordFor(id);
    if (!record || record.status === 'none' || record.status === 'uploaded') return false;
    return requiresNewVideoFile(record);
  },
  async replaceMissing(id: UploadIdentity, source: SelectedVideo & { speed?: SpeedHandoff }, ensure?: EnsureSetLog): Promise<void> {
    const record = recordFor(id);
    if (!record || !videoUploadManager.needsReselection(id)) return;
    const setLogId = record.setLogId;
    const request = record.logRequest;
    await videoUploadManager.attach(id, source, async () => {
      if (setLogId) return setLogId;
      if (ensure) return ensure();
      if (request) return ensureVideoSet(id.studentId, id.stableSetId, request);
      throw new Error('Set log unavailable');
    }, () => request ?? undefined);
  },
  async retryAll(studentId: string, stableSetIds?: readonly string[]): Promise<void> {
    await useVideoUploadStore.getState().hydrate();
    const ids = stableSetIds ?? Object.entries(useVideoUploadStore.getState().records)
      .filter(([key, record]) => key.startsWith(`${studentId}:`) && hasVideoDeliveryFailure(record))
      .map(([key]) => key.slice(studentId.length + 1));
    await Promise.all(ids.map(stableSetId => videoUploadManager.retry({ studentId, stableSetId })));
  },
  attach(
    id: UploadIdentity,
    selection: SelectedVideo & { photoSave?: Promise<boolean>; speed?: SpeedHandoff },
    ensure: EnsureSetLog,
    buildLogRequest?: () => SetLogUpsertRequest | undefined,
    confirmed?: ReturnType<typeof beginDelivery> | null,
  ): Promise<void> {
    const key = keyFor(id);
    const { photoSave, speed: handoff, ...source } = selection;
    const speed = VBT_ENABLED ? handoff : undefined;
    const pending = attachments.get(key);
    if (pending?.sourceUri === source.uri) return pending.done;
    const target = buildLogRequest?.();
    const context: StudentContext = {
      set_id:id.stableSetId,offset_min:-new Date().getTimezoneOffset(),set_index:target?.set_index,
      plan_exercise_id:target && 'plan_exercise_id' in target ? target.plan_exercise_id : undefined,
      exercise_id:target && 'exercise_id' in target ? target.exercise_id : undefined,
      plan_day_id:target && 'plan_day_id' in target ? target.plan_day_id : undefined,
      set_log_id:recordFor(id)?.setLogId ?? undefined,
    };
    const delivery = confirmed === null ? undefined : confirmed ?? beginDelivery(context);
    const releaseEdit = preserveVideoAttachment(id.studentId, id.stableSetId, target);
    const selectedAt = uploadNow();
    const finishPreparation = beginUploadPreparation(source.uri);
    const releasePicker = holdPickerVideo(source.uri);
    const separate = !!speed && speed.original.uri !== source.uri;
    let releaseOriginal = separate ? holdLocalVideo(speed.original.uri) : undefined;
    const done = (async () => {
      const retainedUri = await mutate(id, async () => {
        await useVideoUploadStore.getState().hydrate();
        const logRequest = buildLogRequest?.();
        const retained = await retainVideoSource(source, () => releasePicker(false));
        aliasRecordingSource(source.uri, retained.uri);
        await stop(id);
        const previous = recordFor(id);
        // Publish the new durable copy before retiring the explicitly replaced local file.
        // Remote deletion is retryable work; it must never discard this new recording.
        const startLow = selectUploadTier({ newVideo: true, now: selectedAt,
          lastWeakAt: useVideoUploadStore.getState().lastWeakAt[id.studentId],
          sentBytes: 0, elapsedMs: 0, remainingBytes: 0 }) === 'low';
        // The unique retained filename survives preparation and retries, even
        // if the process dies before the previous measurement is retired.
        const localVideoId = speed ? retained.uri.split('/').pop() : undefined;
        // The first durable snapshot must identify the original even before its copy starts.
        const pendingOriginal = speed && (separate ? speed.original : { ...speed.original, uri: retained.uri, retained: true });
        dispatch(id, { type: 'attach', delivery, source: retained, localVideoId, pendingOriginal, logRequest, startLow,
          previousAttachmentId: previous?.session ? null : previous?.attachmentId });
        pendingPhotoSaves.delete(key);
        if (photoSave) {
          pendingPhotoSaves.set(key, photoSave);
          void photoSave.then(saved => {
            if (pendingPhotoSaves.get(key) !== photoSave) return;
            pendingPhotoSaves.delete(key);
            if (saved && recordFor(id)) dispatch(id, { type: 'savedToPhotos' });
          });
        }
        ensureCallbacks.set(keyFor(id), ensure);
        await flushVideoUploads();
        if (previous) removedVideoUris(previous).filter(uri => uri !== retained.uri).forEach(deleteLocalVideo);
        if (pendingOriginal && localVideoId) {
          retainOriginal({ ...id, localVideoId }, pendingOriginal, retained.uri, speed?.measurement, releaseOriginal);
          releaseOriginal = undefined;
        }
        return retained.uri;
      });
      void track(AnalyticsEvent.MediaUpload, {
        stage: 'started',
        context: 'set_log',
      });
      await sweep();
      if (
        recordFor(id)?.source?.uri === retainedUri &&
        recordFor(id)?.status !== 'failed'
      )
        await execute(id, ensure);
    })().catch(error => {
      if (recordFor(id)?.delivery?.id !== delivery?.id) deliveryEvent({delivery,setLogId:null,attachmentId:null},'failed');
      throw error;
    }).finally(() => {
      releaseOriginal?.();
      releasePicker(false);
      finishPreparation();
      if (attachments.get(key)?.done === done) attachments.delete(key);
      releaseEdit();
    });
    attachments.set(key, { sourceUri: source.uri, done });
    return done;
  },
  async retry(id: UploadIdentity, ensure?: EnsureSetLog, buildLogRequest?: () => SetLogUpsertRequest, manual = true): Promise<void> {
    const record = recordFor(id);
    if (!record || (record.status !== 'waiting' && !hasVideoDeliveryFailure(record))) return;
    // Do not restart an active retry; waiting jobs can jump their backoff timer.
    if (jobs.has(keyFor(id)) && record.status !== 'failed') return;
    clearTimeout(timers.get(keyFor(id)));
    timers.delete(keyFor(id));
    // A prefill update may request retry while the failed attach is still settling.
    await attachments.get(keyFor(id))?.done;
    await jobs.get(keyFor(id))?.done;
    if (recordFor(id) !== record) return;
    if (manual) deliveryEvent(record,'retry');
    const logRequest = buildLogRequest?.();
    if (record.status === 'failed') dispatch(id, { type: 'retry', logRequest });
    else if (record.retry?.failure === 'session') { resume(id); return; }
    const ensureLog = ensure ?? (async () => {
      const current = recordFor(id);
      if (current?.setLogId) return current.setLogId;
      if (current?.logRequest) return ensureVideoSet(id.studentId, id.stableSetId, current.logRequest);
      throw new Error('Set log unavailable');
    });
    ensureCallbacks.set(keyFor(id), ensureLog);
    await execute(id, ensureLog);
  },
  remove,
  cancel: remove,
  start(studentId: string, ready?: () => void): () => void {
    const consent = privacySignal();
    if (consent?.aborted) return () => {};
    const session = Symbol(studentId);
    activeSession = session;
    activeStudent = studentId;
    let disposed = false;
    let initialized = false;
    let uninstallControls: (() => void) | undefined;
    let cleanupTimer: ReturnType<typeof setTimeout> | undefined;
    const drain = async () => {
      clearTimeout(cleanupTimer);
      await cleanup(studentId);
      clearTimeout(cleanupTimer);
      cleanupTimer = undefined;
      if (!disposed && Object.values(useVideoUploadStore.getState().abandoned).some(item => item.studentId === studentId))
        cleanupTimer = setTimeout(() => void drain(), 60_000);
    };
    const watchAbandoned = useVideoUploadStore.subscribe((state, previous) => {
      if (state.abandoned !== previous.abandoned && !cleanupTimer && !disposed)
        cleanupTimer = setTimeout(() => void drain(), 60_000);
    });
    const resumeAll = (restored = false, interrupt = false) => {
      if (disposed || !initialized || activeSession !== session) return;
      void drain().catch(() => undefined);
      for (const key of Object.keys(useVideoUploadStore.getState().records)) {
        if (!key.startsWith(`${studentId}:`)) continue;
        const id = { studentId, stableSetId: key.slice(studentId.length + 1) };
        const job = jobs.get(key);
        if (interrupt && job && recordFor(id)?.status === 'uploading') {
          job.networkChanged = true;
          job.controller.abort();
        } else resume(id, restored);
      }
    };
    void (async () => {
      await useVideoUploadStore.getState().hydrate();
      if (disposed || activeSession !== session) return;
      // A missing original index is not evidence that its files are orphans.
      const cleanOrphans = () => {
        if (disposed || activeSession !== session || jobs.size || attachments.size ||
            (VBT_ENABLED && originalCopyInProgress())) return;
        cleanInterruptedParts();
        const rows = Object.values(useVideoUploadStore.getState().records);
        cleanOrphanVideos([
          ...useVideoUploadStore.getState().protectedUris,
          ...rows.flatMap(row => VBT_ENABLED && row.pendingOriginal ? [row.pendingOriginal.uri] : []),
          ...rows.flatMap(removedVideoUris),
        ]);
      };
      if (VBT_ENABLED) recoverOriginals(studentId, cleanOrphans);
      else cleanOrphans();
      await sweep();
      const hasFailures = Object.entries(useVideoUploadStore.getState().records).some(([key, r]) =>
        key.startsWith(studentId + ':') && r.status === 'failed');
      await cancelLegacyUploadReminder?.(studentId, hasFailures).catch(() => undefined);
      if (disposed || activeSession !== session) return;
      initialized = true;
      ready?.();
      if (__DEV__) {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const { installAcceptanceControls } = require('./debug-fixtures') as typeof import('./debug-fixtures');
        uninstallControls = installAcceptanceControls(studentId, resumeAll, () => rememberWeak(studentId), async () => {
          if (jobs.size || attachments.size) throw new Error('Wait for uploads to settle before creating a legacy snapshot');
          activeStudent = null; // Hold queued retries until the fixture is read on reload.
          await cleanup(studentId);
        }, () => {
          if (!disposed) { activeStudent = studentId; resumeAll(); }
        });
      }
      if (hasFailures) notify(studentId);
      resumeAll(true);
    })().catch(() => undefined);
    let connected: boolean | null = null;
    let networkType: string | null = null;
    let reachable: boolean | null = null;
    const unsubscribe = listenForNetwork((state) => {
      const reconnected = connected === false;
      const switched = networkType !== null && networkType !== state.type;
      const probeRecovered = reachable === false && state.isInternetReachable === true;
      if (state.isConnected && (reconnected || switched || probeRecovered)) resumeAll(true, true);
      connected = state.isConnected;
      reachable = state.isInternetReachable;
      networkType = state.type;
    });
    let previousAppState = AppState.currentState;
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active' && previousAppState !== 'active') resumeAll(true);
      previousAppState = state;
    });
    const stopSession = () => {
      if (disposed) return;
      disposed = true;
      consent?.removeEventListener('abort', stopSession);
      if (__DEV__) uninstallControls?.();
      clearTimeout(cleanupTimer);
      watchAbandoned();
      unsubscribe();
      subscription.remove();
      if (activeSession !== session) return;
      activeSession = null;
      activeStudent = null;
      for (const [key, timer] of timers) {
        clearTimeout(timer);
        timers.delete(key);
      }
      for (const job of jobs.values()) {
        job.controller.abort();
        cancelVideoCompression(job.compressionId);
      }
      ensureCallbacks.clear();
    };
    consent?.addEventListener('abort', stopSession);
    return stopSession;
  },
};
