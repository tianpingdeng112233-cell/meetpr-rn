import Feather from '@expo/vector-icons/Feather';
import { Animated, StyleSheet, View } from 'react-native';
import { useColors } from '@/design';
import { t } from '@/i18n';
import { center, Label, row, Tap, useTimeline, windowAt } from './Demo';

export function PickerDemo({ active }: { active: boolean }) {
  const c = useColors();
  const p = useTimeline(active, 5200);
  const on = [windowAt(p, 0.16, 0.96), windowAt(p, 0.36, 0.96)];
  const names = [t('updates.squat'), t('updates.bench'), t('updates.deadlift'), t('updates.row')];
  const bg = { backgroundColor: c.softGoldButton, borderWidth: 1.5, borderColor: c.gold500 };
  const pill = { ...bg, ...row, paddingHorizontal: 14, borderRadius: 99, gap: 7 };
  const bump = (at: number, by: number) =>
    p.interpolate({ inputRange: [at - 0.05, at, at + 0.05], outputRange: [1, 1 + by, 1], extrapolate: 'clamp' });
  return (
    <>
      <View style={{ ...row, justifyContent: 'space-between', paddingHorizontal: 14, paddingTop: 4, height: 64 }}>
        <View style={{ ...center, width: 44, height: 44, borderRadius: 22, backgroundColor: c.surfaceCard }}>
          <Feather name="x" color={c.textPrimary} size={22} allowFontScaling={false} />
        </View>
        <Label size={17} weight="bold">
          {t('updates.add')}
        </Label>
        <View style={{ ...pill, height: 41 }}>
          <Feather name="message-square" color={c.calendarInk} size={19} allowFontScaling={false} />
          <Label size={15.5} weight="semibold" color={c.calendarInk}>
            {t('updates.feedback')}
          </Label>
        </View>
      </View>
      <View
        style={{ ...row, height: 44, backgroundColor: c.surfaceCard, marginHorizontal: 16, paddingHorizontal: 15, gap: 11, borderRadius: 15 }}
      >
        <Feather name="search" size={19} color={c.textMuted} allowFontScaling={false} />
        <Label color={c.textMuted}>{t('updates.search')}</Label>
      </View>
      <View style={{ ...row, height: 52, paddingHorizontal: 16, gap: 8 }}>
        <View style={{ ...pill, height: 34, paddingHorizontal: 12 }}>
          <Feather name="filter" size={15} color={c.calendarInk} allowFontScaling={false} />
          <Label size={14} weight="semibold" color={c.calendarInk}>
            {t('updates.filter')}
          </Label>
        </View>
        {t('updates.equipment')
          .split(' ')
          .map((name) => (
            <View
              key={name}
              style={{
                ...center,
                flexShrink: 1,
                height: 34,
                borderRadius: 99,
                borderColor: c.borderDefault,
                borderWidth: 1,
                backgroundColor: c.surfaceCard,
                paddingHorizontal: 12,
              }}
            >
              <Label size={14} weight="semibold">
                {name}
              </Label>
            </View>
          ))}
      </View>
      <Label size={13} color={c.textMuted} style={{ paddingLeft: 18, height: 27 }}>
        {t('updates.total')}
      </Label>
      <View style={{ flexDirection: 'row' }}>
        <View style={{ width: 126 }}>
          {[t('updates.frequent'), t('updates.all'), t('updates.family')].map((name, i) => (
            <View key={name}>
              {i === 2 && (
                <Label size={12} color={c.textMuted} style={{ paddingTop: 15, paddingHorizontal: 15, paddingBottom: 7 }}>
                  {t('updates.group')}
                </Label>
              )}
              <View
                style={{
                  ...row,
                  height: 53,
                  paddingLeft: i ? 15 : 11,
                  paddingRight: 12,
                  borderBottomWidth: 1,
                  borderBottomColor: c.borderDefault,
                  borderLeftWidth: i ? 0 : 4,
                  borderLeftColor: c.gold500,
                  backgroundColor: i ? undefined : c.surfaceCard,
                }}
              >
                <Label weight={i ? 'regular' : 'bold'} color={i ? c.textPrimary : c.goldText} style={{ flex: 1 }}>
                  {name}
                </Label>
                <Label size={13} color={i ? c.textMuted : c.goldText}>
                  {[13, 1220, 42][i]}
                </Label>
                {i === 2 && (
                  <Animated.View
                    style={{
                      ...center,
                      position: 'absolute',
                      right: 12,
                      opacity: on[0],
                      backgroundColor: c.gold500,
                      width: 18,
                      height: 18,
                      borderRadius: 9,
                    }}
                  >
                    <Label size={12} color={c.inkOnCTAFill}>
                      1
                    </Label>
                  </Animated.View>
                )}
              </View>
            </View>
          ))}
        </View>
        <View style={{ flex: 1, backgroundColor: c.surfaceCard }}>
          {names.map((name, i) => (
            <View key={name} style={{ ...row, height: 62, paddingHorizontal: 14, borderBottomWidth: 1, borderColor: c.borderDefault }}>
              {i < 2 && <Animated.View style={[StyleSheet.absoluteFill, { opacity: on[i], backgroundColor: c.pickerSelected }]} />}
              <View style={{ flex: 1 }}>
                <Label size={16.5} weight="bold">
                  {name}
                </Label>
                <Label size={13} color={c.textMuted}>
                  {t('updates.barbell')} · {t('updates.times')}
                </Label>
              </View>
              <Animated.View
                style={{
                  ...center,
                  width: 25,
                  height: 25,
                  borderRadius: 13,
                  borderWidth: 1.4,
                  borderColor: c.borderStrong,
                  transform: [{ scale: i < 2 ? bump(i ? 0.36 : 0.16, 0.18) : 1 }],
                }}
              >
                {i < 2 && (
                  <Animated.View
                    style={{
                      ...center,
                      position: 'absolute',
                      width: 25,
                      height: 25,
                      borderRadius: 13,
                      opacity: on[i],
                      backgroundColor: c.gold500,
                    }}
                  >
                    <Feather name="check" size={15} color={c.inkOnCTAFill} allowFontScaling={false} />
                  </Animated.View>
                )}
              </Animated.View>
            </View>
          ))}
        </View>
      </View>
      <View
        style={{
          position: 'absolute',
          bottom: 0,
          width: '100%',
          paddingTop: 9,
          paddingHorizontal: 16,
          paddingBottom: 12,
          backgroundColor: c.bgBase,
          borderTopWidth: 1,
          borderColor: c.borderDefault,
        }}
      >
        <View style={{ ...row, height: 30, gap: 7 }}>
          {on.map((opacity, i) => (
            <Animated.View
              key={i}
              style={{ ...center, opacity, flexShrink: 1, backgroundColor: c.goldSoft, borderRadius: 99, paddingHorizontal: 11, height: 30 }}
            >
              <Label weight="semibold" size={13} color={c.goldText}>
                {names[i]} ×
              </Label>
            </Animated.View>
          ))}
        </View>
        <Animated.View style={{ height: 52, marginTop: 9, transform: [{ scale: bump(0.76, -0.03) }] }}>
          {[t('updates.choose'), t('updates.one'), t('updates.two')].map((text, i) => (
            <Animated.View
              key={i}
              style={[
                StyleSheet.absoluteFill,
                center,
                i ? bg : { backgroundColor: c.surfaceRaised },
                { borderRadius: 99, opacity: i === 0 ? Animated.subtract(1, on[0]) : i === 1 ? windowAt(p, 0.16, 0.36) : on[1] },
              ]}
            >
              <Label size={17} weight="bold" color={i ? c.calendarInk : c.textDisabled}>
                {text}
              </Label>
            </Animated.View>
          ))}
        </Animated.View>
      </View>
      <Tap p={p} x={366} y={218} start={0.05} end={0.14} out={0.2} />
      <Tap p={p} x={366} y={280} start={0.27} end={0.34} out={0.4} />
      <Tap p={p} x={196} y={412} start={0.62} end={0.74} out={0.82} />
    </>
  );
}
