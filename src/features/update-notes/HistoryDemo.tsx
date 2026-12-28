import { Animated, View } from 'react-native';
import Feather from '@expo/vector-icons/Feather';
import { useColors } from '@/design';
import { t } from '@/i18n';
import { center, Finger, Label, row, tween, useTimeline, windowAt } from './Demo';

const lifts = {
  A: ['3×5', '140'],
  B: ['3×10', '190'],
  C: ['3×12', '40'],
  D: ['5×5', '95'],
  E: ['3×8', '80'],
  F: ['3×4', '165'],
  G: ['3×8', '70'],
  H: ['3×12', '—'],
  I: ['4×4', '85'],
  J: ['3×10', '55'],
};
const weeks = [
  ['ABC', '', '', 'DEB', 'FGH', '', 'IJ'],
  ['', 'ABC', 'DE', '', 'FGH', '', 'IJ'],
  ['ABC', '', '', 'DE', 'FG', '', ''],
];
export function HistoryDemo({ active }: { active: boolean }) {
  const c = useColors();
  const p = useTimeline(active, 5600);
  const reset = tween(p, 0.94, 1);
  const expanded = Animated.subtract(tween(p, 0.16, 0.32), reset);
  const detail = Animated.subtract(tween(p, 0.54, 0.7), reset);
  const pill = { ...row, height: 41, borderWidth: 1, borderRadius: 99, paddingHorizontal: 14, gap: 7 } as const;
  return (
    <>
      <View style={{ ...row, paddingLeft: 14, paddingRight: 14, paddingTop: 8, height: 86, gap: 9 }}>
        <Feather name="chevron-left" size={24} color={c.textPrimary} allowFontScaling={false} />
        <View style={{ flex: 1 }}>
          <Label size={13} color={c.textMuted}>
            {t('updates.year')}
          </Label>
          <View style={{ ...row, gap: 6 }}>
            <Label size={27} weight="bold">
              {t('updates.month')}
            </Label>
            <Feather name="chevron-down" size={16} color={c.textPrimary} allowFontScaling={false} />
          </View>
        </View>
        <View style={{ width: 138, height: 41, alignItems: 'flex-end', justifyContent: 'center' }}>
          {(['names', 'exercises', 'details'] as const).map((mode, i) => (
            <Animated.View
              key={mode}
              style={{
                ...pill,
                position: 'absolute',
                right: 0,
                backgroundColor: c.surfaceCard,
                borderColor: c.borderDefault,
                opacity: i === 0 ? Animated.subtract(1, windowAt(p, 0.24, 0.97)) : i === 1 ? windowAt(p, 0.24, 0.62) : windowAt(p, 0.62, 0.97),
              }}
            >
              <View style={{ gap: 3 }}>
                {Array.from({ length: i ? 2 : 1 }, (_, j) => (
                  <View key={j} style={{ height: 6, width: 16, borderWidth: 1.8, borderRadius: i ? 2 : 4, borderColor: c.textPrimary }} />
                ))}
              </View>
              <Label size={15.5} weight="bold">
                {t(`updates.${mode}`)}
              </Label>
              <Feather name="chevron-down" size={13} color={c.textPrimary} allowFontScaling={false} />
            </Animated.View>
          ))}
        </View>
        <View style={{ ...pill, borderWidth: 1.5, borderColor: c.gold500, backgroundColor: c.softGoldButton }}>
          <Feather name="bar-chart" size={19} color={c.calendarInk} allowFontScaling={false} />
          <Label size={15.5} weight="semibold" color={c.calendarInk}>
            {t('updates.stats')}
          </Label>
        </View>
      </View>
      <View style={{ backgroundColor: c.surfaceCard, height: 364, overflow: 'hidden' }}>
        <View style={{ ...row, height: 35 }}>
          {[...t('updates.shortWeek')].map((day, i) => (
            <Label key={i} size={13} weight="semibold" style={{ flex: 1, textAlign: 'center' }}>
              {day}
            </Label>
          ))}
        </View>
        {weeks.map((days, w) => {
          let ordinal = 0;
          // Each opaque week covers the preceding week's unrevealed rows. Only transforms change.
          const offset = Animated.add(Animated.multiply(expanded, [0, 80, 166][w]), Animated.multiply(detail, 46 * w));
          return (
            <Animated.View
              key={w}
              style={{
                position: 'absolute',
                top: 35 + 82 * w,
                width: '100%',
                height: 220,
                flexDirection: 'row',
                borderTopWidth: 1,
                borderColor: c.borderDefault,
                backgroundColor: c.surfaceCard,
                paddingTop: 11,
                transform: [{ translateY: offset }],
              }}
            >
              {days.map((codes, i) => (
                <View key={i} style={{ flex: 1, paddingHorizontal: 2 }}>
                  <Label weight="bold" size={17} color={i > 4 ? c.textMuted : c.textPrimary} style={{ height: 25, textAlign: 'center' }}>
                    {7 + w * 7 + i}
                  </Label>
                  {!!codes && (
                    <>
                      <View style={{ ...center, height: 21, marginTop: 7, backgroundColor: c.calendarLabel, borderRadius: 7 }}>
                        <Label weight="bold" size={12.5} color={c.calendarInk}>
                          W{w + 2}D{++ordinal}
                        </Label>
                      </View>
                      {([...codes] as (keyof typeof lifts)[]).map((code, j) => {
                        const [sets, kg] = lifts[code];
                        const y = Animated.add(Animated.multiply(expanded, 8), Animated.multiply(detail, 14 * j));
                        return (
                          <Animated.View key={code} style={{ opacity: expanded, transform: [{ translateY: y }], marginTop: 4, top: -8 }}>
                            <View
                              style={{
                                backgroundColor: c.calendarMove,
                                borderRadius: 5,
                                height: 20,
                                paddingHorizontal: 3,
                                justifyContent: 'center',
                              }}
                            >
                              <Label size={11} weight="medium">
                                {t(`updates.lift${code}`)}
                              </Label>
                            </View>
                            <Animated.View
                              style={{
                                position: 'absolute',
                                top: 17,
                                width: '100%',
                                height: 17,
                                opacity: detail,
                                borderBottomLeftRadius: 5,
                                borderBottomRightRadius: 5,
                                backgroundColor: c.calendarMove,
                                paddingHorizontal: 3,
                              }}
                            >
                              <Label size={11} color={c.textSecondary}>
                                {sets}{' '}
                                <Label size={11} weight="bold">
                                  {kg}
                                </Label>
                              </Label>
                            </Animated.View>
                          </Animated.View>
                        );
                      })}
                    </>
                  )}
                </View>
              ))}
            </Animated.View>
          );
        })}
      </View>
      {[0.12, 0.5].map((start, i) =>
        [-1, 1].map((d) => (
          <Finger
            key={start + ':' + d}
            x={tween(p, start, start + 0.2, 196 + d * 18, 196 + d * 66)}
            y={tween(p, start, start + 0.2, 250 - d * 16, 250 - d * 68)}
            opacity={Animated.subtract(tween(p, i ? 0.45 : 0.05, i ? 0.49 : 0.1), tween(p, i ? 0.71 : 0.33, i ? 0.77 : 0.39))}
          />
        )),
      )}
    </>
  );
}
