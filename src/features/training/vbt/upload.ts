import { ToastAndroid } from 'react-native';
import { coachFeedback } from '@/navigation/student-feedback';
import { t } from '@/i18n';
import type { VideoUploadRecord } from '../video-upload/model';
import { bindSpeedAttachment, forgetSpeed, saveSpeed, type Measurement, type ReplaySpeed } from './storage';

type CurrentUpload = () => VideoUploadRecord | undefined;

// Keep measurement work and its error reporting outside the upload job.
function deferSpeedWork(work: () => void | Promise<void>) {
  setImmediate(() => {
    void Promise.resolve().then(work).catch(() => coachFeedback.android(t('vbt.localError'), ToastAndroid.LONG));
  });
}

export function attachMeasurement(target: ReplaySpeed, measurement: Measurement | undefined, current: CurrentUpload) {
  deferSpeedWork(() => {
    const record = current();
    if (!record || record.localVideoId !== target.localVideoId) return;
    return measurement && target.localVideoId ? saveSpeed(target, measurement) : forgetSpeed(target);
  });
}

export function deliverMeasurement(target: ReplaySpeed, attachmentId: string, signal: AbortSignal, current: CurrentUpload) {
  deferSpeedWork(() => bindSpeedAttachment(target, attachmentId, signal, () => {
    const record = current();
    return record?.status === 'uploaded' && record.localVideoId === target.localVideoId && record.attachmentId === attachmentId;
  }));
}
