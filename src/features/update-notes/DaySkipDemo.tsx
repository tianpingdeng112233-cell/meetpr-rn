import Feather from '@expo/vector-icons/Feather';
import { Animated, StyleSheet, View } from 'react-native';
import { useColors } from '@/design';
import { t } from '@/i18n';
import { center, Label, row, Tap, useTimeline, windowAt } from './Demo';

export function DaySkipDemo({ active }: { active: boolean }) {
  const c = useColors();
  const p = useTimeline(active, 5600);
  const waiting = windowAt(p, 0.61, 0.96, 0.02);
  const pill = {
    ...row,
    ...center,
    borderRadius: 99,
    gap: 6,
    paddingHorizontal: 14,
    height: 36,
    backgroundColor: c.surfaceCard,
    borderWidth: 1,
    borderColor: c.borderStrong,
  };
  const week = t('updates.week').split(' ');
  return (
    <>
      <View style={{ ...row, margin: 16 }}>
        {week.map((name, i) => (
          <View key={name} style={{ ...center, flex: 1, gap: 8 }}>
            <Label size={12} color={c.textMuted}>
              {name}
            </Label>
            <View
              style={{ ...center, width: 36, height: 36, borderRadius: 18, backgroundColor: i < 5 && i % 2 === 0 ? c.gold200 : undefined }}
            >
              {i === 2 && (
                <>
                  <View style={{ position: 'absolute', width: 44, height: 44, borderRadius: 22, borderWidth: 2, borderColor: c.gold500 }} />
                  <Animated.View
                    style={{
                      ...StyleSheet.absoluteFill,
                      opacity: waiting,
                      borderRadius: 18,
                      backgroundColor: c.surfaceCard,
                      borderWidth: 1.5,
                      borderColor: c.goldMuted,
                    }}
                  >
                    <View
                      style={{
                        ...center,
                        position: 'absolute',
                        bottom: -5,
                        right: -5,
                        width: 17,
                        height: 17,
                        borderRadius: 9,
                        backgroundColor: c.gold500,
                      }}
                    >
                      <Feather name="clock" size={11} color={c.inkOnCTAFill} allowFontScaling={false} />
                    </View>
                  </Animated.View>
                </>
              )}
              <Label size={15} color={c.calendarInk}>
                {21 + i}
              </Label>
            </View>
          </View>
        ))}
      </View>
      <View style={{ height: 64, marginHorizontal: 18 }}>
        <Animated.View
          style={{ ...StyleSheet.absoluteFill, ...row, justifyContent: 'space-between', opacity: Animated.subtract(1, waiting) }}
        >
          <Label weight="semibold">{t('training.allDay.summary', [t('updates.today'), 3])}</Label>
          <View style={pill}>
            <Feather name="skip-forward" color={c.textPrimary} size={15} allowFontScaling={false} />
            <Label size={14}>{t('daySkip.ask')}</Label>
          </View>
        </Animated.View>
        <Animated.View style={{ ...StyleSheet.absoluteFill, ...row, gap: 8, opacity: waiting }}>
          <Label style={{ flex: 1 }} weight="semibold">
            {t('training.allDay.summary', ['D2', 3])}
          </Label>
          <View style={{ ...pill, height: 28, paddingHorizontal: 9, backgroundColor: c.goldSoft, borderWidth: 0 }}>
            <Feather name="clock" color={c.goldText} size={13} allowFontScaling={false} />
            <Label size={13} color={c.goldText}>
              {t('daySkip.waiting')}
            </Label>
          </View>
          <View style={pill}>
            <Label size={14}>{t('daySkip.withdraw')}</Label>
          </View>
        </Animated.View>
      </View>
      <View style={{ margin: 18, borderLeftWidth: 3, borderColor: c.gold200, paddingLeft: 14, gap: 14 }}>
        <Label size={17} weight="semibold">
          {t('updates.bench')}　0/3
        </Label>
        <View style={{ backgroundColor: c.surfaceCard, borderRadius: 12 }}>
          {[1, 2, 3].map((n) => (
            <View
              key={n}
              style={{
                ...row,
                justifyContent: 'space-between',
                paddingHorizontal: 16,
                height: 52,
                borderBottomWidth: 1,
                borderColor: c.borderHairline,
              }}
            >
              <Label color={c.textMuted}>{n}</Label>
              <Label>62.5 kg</Label>
              <Label>× 5</Label>
              <Label>RPE —</Label>
              <Feather name="video" size={18} color={c.textSecondary} allowFontScaling={false} />
            </View>
          ))}
        </View>
        <Label size={17} weight="semibold">
          {t('updates.row')}
        </Label>
      </View>
      <Tap p={p} x={307} y={116} start={0.03} end={0.12} out={0.14} />
      <Animated.View style={{ ...StyleSheet.absoluteFill, backgroundColor: 'rgba(17,24,39,0.38)', opacity: windowAt(p, 0.17, 0.6, 0.02) }}>
        <View style={{ marginHorizontal: 16, marginTop: 90, backgroundColor: c.surfaceCard, borderRadius: 26, padding: 18, gap: 14 }}>
          <Label size={18} weight="semibold">
            {t('daySkip.ask')}　{week[2]} 12/23
          </Label>
          <View style={{ height: 104, borderWidth: 1.5, borderColor: c.gold500, borderRadius: 14, padding: 12 }}>
            <Animated.View style={{ opacity: windowAt(p, 0.33, 0.65, 0.06) }}>
              <Label>{t('updates.daySkipReason')}</Label>
            </Animated.View>
          </View>
          <View style={{ ...row, gap: 10 }}>
            <View style={{ ...pill, height: 52, flex: 1 }}>
              <Label>{t('updates.cancel')}</Label>
            </View>
            <View style={{ ...pill, height: 52, flex: 1, borderWidth: 0, backgroundColor: c.gold500 }}>
              <Label color={c.inkOnCTAFill}>{t('daySkip.send')}</Label>
            </View>
          </View>
        </View>
        <Tap p={p} x={275} y={283} start={0.43} end={0.53} out={0.55} />
      </Animated.View>
    </>
  );
}
