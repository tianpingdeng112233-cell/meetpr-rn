import { StyleSheet, Text, View } from 'react-native';
import { font, radius, useColors } from '@/design';
import { t } from '@/i18n';
import { ease, SquatScene, useDemoProgress } from '../training/video-upload/VideoIllustration';

export function VideoDemo({ active }: { active: boolean }) {
  const c = useColors();
  const p = useDemoProgress(active, 6400);
  const seconds = Math.floor(p < 0.3 ? 117 + (p / 0.3) * 3.99 : 120 + 86 * ease(p, 0.42, 0.9));
  const clock = `0${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  const reps = p < 0.3 ? p * 5 : 1.5 + (Math.max(0, p - 0.42) / 0.58) * 4.5;
  const hold = ease(p, 0.27, 0.3) - ease(p, 0.42, 0.46);
  const remaining = 1 - ease(p, 0.47, 0.54);
  const scale = 1 + 0.07 * Math.max(0, 1 - Math.abs(p - 0.45) / 0.05);
  return <View style={[StyleSheet.absoluteFill, { alignItems: 'center' }]}>
    <SquatScene depth={(1 - Math.cos(2 * Math.PI * reps)) / 2} />
    <View style={[styles.timer, { transform: [{ scale }] }]}>
      <View style={[StyleSheet.absoluteFill, { backgroundColor: c.chatImageBackground, opacity: 0.62 }]} />
      <Text testID="video-demo-clock" allowFontScaling={false}
        style={{ ...font.mono(54, 'bold'), includeFontPadding: false, letterSpacing: -1, color: hold > 0.5 ? c.gold300 : c.inkOnCTAFill }}>
        {clock}
      </Text>
      {remaining > 0 && <View style={{ opacity: remaining, maxHeight: 46 * remaining, marginTop: 6 * remaining }}>
        <Text allowFontScaling={false} style={{ ...font.body(24, 'semibold'), color: c.inkOnCTAFill, opacity: 0.87 }}>
          {t('student.cameraRecorderComponents.copy001', ['02:00'])}
        </Text>
        <View style={[styles.strike, { width: `${108 * ease(p, 0.34, 0.41)}%`, backgroundColor: c.danger }]} />
      </View>}
    </View>
    <View style={[styles.record, { borderColor: c.inkOnCTAFill }]}>
      <View style={{ width: 34, height: 34, borderRadius: radius.micro, backgroundColor: c.danger }} />
    </View>
  </View>;
}

const styles = StyleSheet.create({
  timer: { position: 'absolute', top: 26, alignItems: 'center', borderRadius: radius.modal, paddingVertical: 12, paddingHorizontal: 26, overflow: 'hidden' },
  strike: { position: 'absolute', left: '-4%', top: '50%', height: 4, marginTop: -2, borderRadius: radius.micro },
  record: { position: 'absolute', bottom: 10, width: 82, height: 82, borderRadius: radius.pill, borderWidth: 5, alignItems: 'center', justifyContent: 'center' },
});
