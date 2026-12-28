import { Animated, StyleSheet, View } from 'react-native';
import Feather from '@expo/vector-icons/Feather';
import { useColors } from '@/design';
import { t } from '@/i18n';
import { center, Label, row, Tap, tween, useTimeline, windowAt } from './Demo';

const scheduled = [14, 16, 18, 21, 23, 25, 28, 30, 32];
const cell = 361 / 7;

function Day({ n, strip = false }: { n: number; strip?: boolean }) {
  const c = useColors();
  const gold = scheduled.includes(n) && (strip || n !== 18);
  const size = strip ? 40 : 44;
  return (
    <View
      style={{
        ...center,
        width: size,
        height: size,
        borderRadius: 22,
        backgroundColor: gold ? c.gold200 : undefined,
        borderWidth: strip && n === 18 ? 2.5 : 0,
        borderColor: c.gold500,
      }}
    >
      {n === 32 && (
        <Label size={10} color={c.gold900}>
          {t('updates.january')}
        </Label>
      )}
      <Label size={strip ? 16 : 18} weight={gold ? 'semibold' : 'medium'} color={gold ? c.gold900 : c.textPrimary}>
        {n > 31 ? n - 31 : n}
      </Label>
      {!strip && n === 18 && (
        <Label size={10} color={c.goldText}>
          {t('updates.today')}
        </Label>
      )}
      {(n === 14 || n === 16) && (
        <View
          style={{
            ...center,
            position: 'absolute',
            right: -3,
            bottom: -2,
            width: 19,
            height: 19,
            borderRadius: 10,
            backgroundColor: c.success,
            borderWidth: 2,
            borderColor: c.surfaceCard,
          }}
        >
          <Feather name="check" size={11} color={c.inkOnCTAFill} allowFontScaling={false} />
        </View>
      )}
    </View>
  );
}

function Training({ p }: { p: Animated.Value }) {
  const c = useColors();
  const press = Animated.subtract(tween(p, 0.1, 0.17), tween(p, 0.22, 0.26));
  return (
    <View style={{ paddingHorizontal: 20, paddingTop: 18 }}>
      <View style={{ ...row, gap: 11, height: 40 }}>
        <Label size={31} weight="bold">
          W2
        </Label>
        <Label
          size={14}
          weight="semibold"
          color={c.goldText}
          style={{ backgroundColor: c.goldSoft, borderRadius: 99, paddingHorizontal: 12, paddingVertical: 6 }}
        >
          {t('updates.cycle')} ›
        </Label>
      </View>
      <View style={{ ...row, marginTop: 22, marginBottom: 26, alignItems: 'flex-end' }}>
        <Label size={22} color={c.textMuted} style={{ width: 14, height: 36 }}>
          ‹
        </Label>
        {t('updates.week')
          .split(' ')
          .map((name, i) => (
            <View key={i} style={{ ...center, flex: 1, gap: 7 }}>
              <Label size={12} color={c.textMuted}>
                {name}
              </Label>
              <Animated.View style={{ transform: [{ scale: i === 4 ? Animated.add(1, Animated.multiply(press, 0.15)) : 1 }] }}>
                <Day n={14 + i} strip />
              </Animated.View>
            </View>
          ))}
        <Label size={22} color={c.textMuted} style={{ width: 14, height: 36, textAlign: 'right' }}>
          ›
        </Label>
      </View>
      <Label size={18} weight="bold">
        {t('updates.count')}
      </Label>
      <View style={{ borderLeftWidth: 4, borderColor: c.gold200, marginTop: 14, paddingLeft: 14 }}>
        <View style={{ ...row, gap: 8, marginBottom: 10 }}>
          <Label size={20} weight="bold">
            {t('updates.liftA')}
          </Label>
          <Label size={14} color={c.goldText}>
            0/3
          </Label>
        </View>
        {[1, 2, 3].map((n) => (
          <View
            key={n}
            style={{
              ...row,
              backgroundColor: c.surfaceCard,
              borderColor: c.borderDefault,
              borderBottomWidth: 1,
              height: 54,
              paddingLeft: 13,
              gap: 13,
              borderTopLeftRadius: n === 1 ? 12 : 0,
              borderTopRightRadius: n === 1 ? 12 : 0,
            }}
          >
            <View style={{ ...center, height: 29, width: 29, borderRadius: 15, borderWidth: 1.6, borderColor: c.textMuted }}>
              <Label size={13}>{n}</Label>
            </View>
            <Label size={18} weight="semibold">
              140 kg × 5
            </Label>
          </View>
        ))}
      </View>
    </View>
  );
}

export function DateDemo({ active }: { active: boolean }) {
  const c = useColors();
  const p = useTimeline(active, 6200);
  const open = Animated.subtract(tween(p, 0.2, 0.25), tween(p, 0.9, 0.94));
  const picked = windowAt(p, 0.45, 1);
  const landed = tween(p, 0.541, 0.543);
  const circle = { ...center, position: 'absolute', width: 44, height: 44, borderRadius: 22 } as const;
  const button = { ...center, height: 54, borderRadius: 99, flex: 1 } as const;
  return (
    <>
      <Training p={p} />
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: open, backgroundColor: 'rgba(10,14,22,.22)' }]} />
      <Animated.View
        style={{
          position: 'absolute',
          left: 8,
          right: 8,
          top: 8,
          paddingHorizontal: 8,
          paddingTop: 12,
          paddingBottom: 14,
          backgroundColor: c.surfaceCard,
          borderRadius: 26,
          boxShadow: '0px 16px 34px rgba(10,14,22,.2)',
          opacity: open,
          transformOrigin: '64% 90px',
          transform: [{ scale: Animated.add(0.86, Animated.multiply(open, 0.14)) }],
        }}
      >
        <View style={{ ...row, height: 46, paddingLeft: 14, gap: 9 }}>
          <Label size={17} weight="bold">
            W2D3
          </Label>
          <View style={{ flex: 1, justifyContent: 'center' }}>
            <Animated.View style={{ opacity: Animated.subtract(1, picked), position: 'absolute' }}>
              <Label size={17} color={c.textMuted}>
                {t('updates.from')}
              </Label>
            </Animated.View>
            <Animated.View style={{ ...row, opacity: picked, paddingRight: 4 }}>
              <Label size={17} color={c.textMuted}>
                12/18{' '}
              </Label>
              <Label size={17} style={{ flexShrink: 1 }} weight="bold" color={c.goldText}>
                {t('updates.to')}
              </Label>
            </Animated.View>
          </View>
          <Animated.View
            style={{
              ...row,
              opacity: picked,
              gap: 5,
              backgroundColor: c.goldSoft,
              borderRadius: 99,
              height: 40,
              paddingHorizontal: 13,
              marginRight: 4,
            }}
          >
            <Feather allowFontScaling={false} name="corner-up-left" size={18} color={c.goldText} />
            <Label weight="semibold" color={c.goldText}>
              {t('updates.reset')}
            </Label>
          </Animated.View>
        </View>
        <View style={{ ...row, height: 26 }}>
          {t('updates.week')
            .split(' ')
            .map((day) => (
              <Label key={day} style={{ flex: 1, textAlign: 'center' }} size={13} color={c.textMuted}>
                {day}
              </Label>
            ))}
        </View>
        <View>
          {[14, 21, 28].map((first) => (
            <View key={first} style={{ ...row, height: 56 }}>
              {Array.from({ length: 7 }, (_, i) => (
                <View key={i} style={{ ...center, flex: 1 }}>
                  <Day n={first + i} />
                  {first + i === 18 && <Animated.View style={{ ...circle, borderColor: c.textGhost, borderWidth: 1.5, opacity: picked }} />}
                </View>
              ))}
            </View>
          ))}
          <Animated.View
            style={{
              ...circle,
              left: 4.5 * cell - 22,
              top: 6,
              backgroundColor: c.gold200,
              borderWidth: 2.5,
              borderColor: c.gold500,
              boxShadow: '0px 5px 9px rgba(92,54,16,.3)',
              transform: [{ translateX: tween(p, 0.46, 0.55, 0, 2 * cell) }],
            }}
          >
            <Animated.View style={{ ...center, opacity: Animated.subtract(1, tween(p, 0.467, 0.469)) }}>
              <Label size={18} weight="semibold" color={c.gold900}>
                18
              </Label>
              <Label size={10} color={c.gold900}>
                {t('updates.today')}
              </Label>
            </Animated.View>
            <Animated.View style={{ position: 'absolute', opacity: windowAt(p, 0.469, 0.542) }}>
              <Label size={18} weight="semibold" color={c.gold900}>
                18
              </Label>
            </Animated.View>
            <Animated.View style={{ position: 'absolute', opacity: landed }}>
              <Label size={18} weight="semibold" color={c.gold900}>
                20
              </Label>
            </Animated.View>
          </Animated.View>
        </View>
        <View
          style={{
            ...row,
            justifyContent: 'space-between',
            marginTop: 4,
            marginHorizontal: 6,
            height: 52,
            paddingHorizontal: 8,
            borderTopWidth: 1,
            borderColor: c.borderDefault,
          }}
        >
          <Label size={17} weight="semibold">
            {t('updates.shift')}
          </Label>
          <View style={{ backgroundColor: c.borderStrong, width: 50, height: 30, borderRadius: 15, padding: 2 }}>
            <View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: c.inkOnCTAFill }} />
          </View>
        </View>
        <View style={{ ...row, gap: 10, marginHorizontal: 6, marginTop: 6 }}>
          <View style={{ ...button, borderWidth: 1.5, borderColor: c.textGhost }}>
            <Label size={17} weight="semibold">
              {t('updates.cancel')}
            </Label>
          </View>
          <View style={{ ...button, backgroundColor: c.borderDefault }}>
            <Label size={17} color={c.textDisabled}>
              {t('updates.confirm')}
            </Label>
            <Animated.View style={[StyleSheet.absoluteFill, button, { backgroundColor: c.gold500, opacity: picked }]}>
              <Label size={17} weight="semibold" color={c.inkOnCTAFill}>
                {t('updates.confirm')}
              </Label>
            </Animated.View>
          </View>
        </View>
      </Animated.View>
      <Tap p={p} x={243} y={123} start={0.02} end={0.09} out={0.21} />
      <Tap p={p} x={351} y={120} start={0.34} end={0.43} out={0.5} />
      <Tap p={p} x={286} y={349} start={0.68} end={0.77} out={0.86} />
    </>
  );
}
