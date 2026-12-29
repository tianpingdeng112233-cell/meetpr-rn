import { useLayoutEffect, useState } from 'react';
import { StatusBar } from 'expo-status-bar';
import { Modal } from '@/navigation/student-visibility';
import { ColorSchemeProvider } from '@/design/theme';
import storage from '@/demo/storage';
import { t } from '@/i18n';
import type { VideoBadgeInfo } from '@/features/video-player/types';
import { holdLocalVideo } from '../video-upload/native';
import { Pill } from './Controls';
import type { Clip } from './engine';
import { Guide } from './Guide';
import { PlateSelector } from './PlateSelector';
import { speedEngine } from './speed-engine';
import { SpeedReplay } from './SpeedReplay';
import type { Measurement, SpeedSet } from './storage';

type Props = {
  target: SpeedSet; badge: VideoBadgeInfo; clip: Clip; pause: () => void;
  measurement?: Measurement; onMeasured: (value: Measurement) => void; disabled?: boolean; uploaded?: boolean;
};

export function SpeedAction({ target, badge, clip, pause, measurement, onMeasured, disabled, uploaded }: Props) {
  const [page, show] = useState<'guide' | 'circle' | 'replay' | null>(null);
  const key = 'training.vbt.skipGuide.v1.' + target.studentId;
  const dismiss = () => show(null);
  const active = !!page;
  useLayoutEffect(() => active ? holdLocalVideo(clip.uri) : undefined, [active, clip.uri]);
  async function open() {
    pause();
    if (measurement) return show('replay');
    const skip = await storage.getItem(key).catch(() => null);
    show(skip === '1' ? 'circle' : 'guide');
  }
  return <>
    <Pill label={t(measurement ? 'vbt.results' : 'vbt.start')} icon="speedometer" small
      onPress={() => void open()} disabled={disabled} />
    {page && <Modal visible transparent={page === 'guide'} statusBarTranslucent navigationBarTranslucent onRequestClose={dismiss}>
      <ColorSchemeProvider scheme="dark">
        {page === 'guide' ? <Guide dismiss={dismiss} proceed={skip => {
          if (skip) void storage.setItem(key, '1').catch(() => {});
          show('circle');
        }} /> : <>
          <StatusBar style="light" />
          {page === 'circle' && <PlateSelector engine={speedEngine} target={target} clip={clip} badge={badge}
            dismiss={dismiss} measured={data => {
              onMeasured(data);
              show(uploaded ? null : 'replay');
            }} />}
          {page === 'replay' && measurement && <SpeedReplay editor uri={clip.uri} badge={badge} measurement={measurement}
            refreshURL={async () => clip.uri} onClose={dismiss} />}
        </>}
      </ColorSchemeProvider>
    </Modal>}
  </>;
}
