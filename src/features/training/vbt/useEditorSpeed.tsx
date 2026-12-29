import { useState } from 'react';
import type { VideoBadgeInfo } from '@/features/video-player/types';
import type { TrimSelection } from '../video-upload/trim-selection';
import { SpeedAction } from './SpeedAction';
import type { Measurement, SpeedSet } from './storage';

export function useEditorSpeed(target: SpeedSet | undefined, badge: VideoBadgeInfo | null | undefined, uri: string | null,
  { startSeconds, endSeconds }: TrimSelection, pause: () => void, disabled: boolean) {
  const [draft, setDraft] = useState<{ uri: string; measurement: Measurement }>();
  const current = draft?.uri === uri && draft?.measurement.startSeconds === startSeconds &&
    draft.measurement.endSeconds === endSeconds ? draft.measurement : undefined;
  const clip = target && uri && endSeconds > startSeconds ? { uri, startSeconds, endSeconds } : undefined;
  const action = target && badge && clip && <SpeedAction target={target} badge={badge} clip={clip} pause={pause}
    disabled={disabled} measurement={current} onMeasured={measurement => setDraft({ uri: clip.uri, measurement })} />;
  return { action, measurement: target && current };
}
