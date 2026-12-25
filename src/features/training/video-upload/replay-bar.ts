import { t, type Locale } from '@/i18n';
import type { setVideoCameraState } from './SetVideoCamera';

type State = Exclude<ReturnType<typeof setVideoCameraState>, 'empty'>;
export type ReplayAction = 'replace' | 'delete' | 'retry';

export function replayBar(state: State, progress: number, original: boolean, editable: boolean, locale: Locale) {
  const rounded = Math.round(progress * 100);
  const percent = state === 'sending' && rounded > 0 ? rounded : null;
  const label = state === 'delivered' ? t('student.videoAttachmentV3Controls.copy006', [], locale)
    : state === 'failed' ? t('student.videoDelivery.notUploaded', [], locale)
    : t(percent ? 'student.videoUpload.sendingProgress' : 'student.videoUpload.sending', [rounded], locale);
  const actions: ReplayAction[] = editable ? ['replace', 'delete'] : [];
  if (editable && state === 'failed') actions.unshift('retry');
  return { label, percent, hint: state === 'failed' && original, actions };
}
