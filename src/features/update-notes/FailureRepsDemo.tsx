import Feather from '@expo/vector-icons/Feather';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { Animated, StyleSheet, View } from 'react-native';
import { useColors } from '@/design';
import { t } from '@/i18n';
import { FailurePill, FailureReps } from '../training/FailureReps';
import { center, Label, row, tween, useTimeline, windowAt } from './Demo';

function Check({ index, done }: { index: number; done: boolean }) {
  const c = useColors();
  return <View style={{ width: 48, ...center }}>
    <View style={{ ...center, width: 28, height: 28, borderRadius: 14, borderWidth: 1.5,
      borderColor: done ? c.success : c.textSecondary, backgroundColor: done ? c.success : undefined }}>
      {done ? <Feather name="check" size={16} color={c.inkOnCTAFill} /> : <Label size={13}>{index}</Label>}
    </View>
  </View>;
}

function DemoRows({ active, checked, editing, value }: { active: boolean; checked: boolean; editing: boolean; value: string }) {
  const c = useColors();
  return <View style={{ paddingHorizontal: 16, paddingVertical: 18 }}>
    <View style={{ ...row, gap: 8, height: 24, marginBottom: 14 }}>
      <Label size={20} weight="semibold">{t('shell.pullUp')}</Label>
      <Label size={14} color={c.goldText}>{checked ? '1/3' : '0/3'}</Label>
    </View>
    <View style={{ backgroundColor: c.surfaceCard, borderRadius: 12, overflow: 'hidden' }}>
      {[1, 2, 3].map(index => {
        const done = checked && index === 1;
        return <View key={index} style={{ ...row, minHeight: 54, backgroundColor: editing && done ? c.goldSoft : undefined,
          borderTopWidth: index === 1 ? 0 : 1, borderColor: c.borderDefault }}>
          <Check index={index} done={done} />
          {editing && done ? <View style={{ ...row, flex: 1, paddingVertical: 8, paddingRight: 8, gap: 8 }}>
            {[t('loadTypes.extraWeight', ['kg']), t('student.accessory.pad.reps'), 'RPE'].map((title, i) =>
              <View key={title} style={{ flex: i === 0 ? 1.5 : 1 }}>
                <View style={{ ...row, height: 18, gap: 4 }}>
                  <Label size={11} color={c.textSecondary}>{title}</Label>
                  {i === 1 && <FailurePill small />}
                </View>
                <View style={{ height: 38, backgroundColor: c.surfaceCard, borderWidth: 1.5, borderRadius: 8,
                  borderColor: i === 1 ? c.gold500 : c.borderDefault, paddingHorizontal: 8, justifyContent: 'center' }}>
                  {i === 1 && !value ? <View style={{ backgroundColor: c.gold500, height: 20, width: 2 }} /> :
                    <Label weight={i === 1 ? 'semibold' : 'regular'} color={i === 1 ? c.textPrimary : c.textMuted}>
                      {i === 0 ? t('loadTypes.bodyweightShort') : i === 1 ? value : '—'}
                    </Label>}
                </View>
              </View>)}
          </View> : <>
            <View style={{ ...row, flex: 1, gap: 8 }}>
              <Label size={15} weight="semibold">{t('loadTypes.bodyweightShort')}</Label>
              {!done && <View style={{ ...center, height: 28, paddingHorizontal: 11, borderRadius: 14, borderWidth: 1, borderColor: c.gold500 }}>
                <Label size={13} color={c.goldText}>＋ kg</Label>
              </View>}
            </View>
            <View style={{ width: 78 }}>
              <FailureReps narrow={false} value={done ? value : ''} current={active && !editing && index === (checked ? 2 : 1)} done={done} />
            </View>
            <Label size={13} color={c.textSecondary} style={{ width: 60 }}>RPE —</Label>
          </>}
          <View style={{ ...center, width: 56 }}>
            <View style={{ ...center, backgroundColor: c.setCameraBackground, width: 40, height: 40, borderRadius: 20 }}>
              <Feather name="video" size={22} color={c.textSecondary} />
            </View>
          </View>
        </View>;
      })}
    </View>
  </View>;
}

export function FailureRepsDemo({ active }: { active: boolean }) {
  const c = useColors();
  const p = useTimeline(active, 6000);
  const open = Animated.subtract(tween(p, .24, .29), tween(p, .78, .83));
  const tap = (start: number, end: number) => (
    <Animated.View style={[styles.tap, { backgroundColor: c.gold500,
      opacity: Animated.multiply(windowAt(p, start, end, .015), .35) }]} />
  );
  const fill = t('training.pad.fill');
  const actions = [[t('training.pad.addSet')], [fill, t('training.pad.up')], [fill, t('training.pad.down')], ['✓ ' + t('training.allDay.done')]];
  return <>
    <Animated.View style={{ height: 260, transform: [{ translateY: Animated.multiply(open, -56) }] }}>
      {([0, .2, .24, .42, .52, .78] as const).map((start, i, frames) =>
        <Animated.View key={i} style={{ position: 'absolute', left: 0, right: 0, opacity: windowAt(p, start, frames[i + 1] ?? 1) }}>
          <DemoRows active={active} checked={i > 0} editing={i >= 2 && i < 5} value={i >= 4 ? '12' : i === 3 ? '1' : ''} />
        </Animated.View>)}
    </Animated.View>
    <Animated.View style={{ position: 'absolute', bottom: 0, left: 0, right: 0, padding: 16, gap: 10,
      backgroundColor: c.surfaceCard, borderTopLeftRadius: 22, borderTopRightRadius: 22, elevation: 5,
      transform: [{ translateY: Animated.multiply(Animated.subtract(1, open), 394) }] }}>
      <View style={{ ...center, position: 'absolute', right: 16, top: -44, width: 48, height: 44, borderRadius: 12, backgroundColor: c.surfaceRaised }}>
        <MaterialCommunityIcons name="keyboard-close" size={24} color={c.textSecondary} />
      </View>
      <View style={{ ...row, justifyContent: 'space-between' }}>
        <Label weight="semibold" size={14}>RPE</Label>
        <Label size={12} color={c.textSecondary}>{t('shell.pullUp')} · {t('loadTypes.set', [1])}</Label>
      </View>
      <View style={{ ...row, gap: 4 }}>
        {[6, 6.5, 7, 7.5, 8, 8.5, 9, 9.5, 10].map(n =>
          <View key={n} style={{ ...center, flex: 1, height: 42, borderRadius: 10, backgroundColor: c.surfaceKey }}>
            <Label size={12}>{n}</Label>
          </View>)}
      </View>
      <View style={{ gap: 8 }}>
        {[[1,2,3], [4,5,6], [7,8,9], ['.',0,'⌫']].map((digits, i) =>
          <View key={i} style={{ ...row, gap: 8 }}>
            {digits.map(digit => <View key={digit} style={{ ...center, flex: 1, height: 48, borderRadius: 12, backgroundColor: c.surfaceKey, opacity: digit === '.' ? .28 : 1 }}>
              <Label size={20} weight="bold">{digit}</Label>
              {digit === 1 ? tap(.39, .45) : digit === 2 ? tap(.49, .55) : null}
            </View>)}
            <View style={{ ...center, flex: 1, height: 48, borderRadius: 12, backgroundColor: i === 3 ? c.success : c.surfaceRaised }}>
              <Label size={i === 3 ? 14 : 12} weight="semibold" color={i === 3 ? c.inkOnCTAFill : c.textPrimary}>{actions[i][0]}</Label>
              {actions[i][1] && <Label size={10} color={c.textSecondary}>{actions[i][1]}</Label>}
              {i === 3 && tap(.72, .78)}
            </View>
          </View>)}
      </View>
    </Animated.View>
    <View style={{ position: 'absolute', left: 40, top: 83, ...center }}>{tap(.14, .22)}</View>
  </>;
}

const styles = StyleSheet.create({ tap: { position: 'absolute', zIndex: 6, elevation: 6, width: 34, height: 34, borderRadius: 17 } });
