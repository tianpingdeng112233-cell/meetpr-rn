import { useRouter } from 'expo-router';
import { useState, useEffect, useRef } from 'react';
import { Pressable, TextInput, View, useWindowDimensions } from 'react-native';
import { font, useColors } from '@/design';
import type { LiftFamily } from '@/domain/e1rm/types';
import { t } from '@/i18n';
import { useSelf } from '../context';
import { lifts, type Metric } from '../metrics';
import { Icon, Label, layout, Panel } from './common';

function Field({ lift, value, focus }: { lift: LiftFamily; value: number | null; focus: boolean }) {
  const { store } = useSelf();
  const c = useColors();
  const [draft, write] = useState<string>();
  // A native modal may be dismissed before Android sends its blur event.
  const unsaved = useRef<number | undefined>(undefined);
  useEffect(
    () => () => {
      if (unsaved.current !== undefined) void store.setPR(lift, unsaved.current);
    },
    [store, lift],
  );
  const { fontScale, width } = useWindowDimensions();
  const compact = width / fontScale < 348;
  const name = t(`self.dayName.${lift}`);
  const text = draft ?? (value ? String(value) : '');
  const kg = Number(text.replace(',', '.'));
  function save(n: number) {
    unsaved.current = undefined;
    write(undefined);
    if (Number.isFinite(n) && n !== (value ?? 0)) return store.setPR(lift, n);
  }
  function step(add: boolean) {
    return (
      <Pressable
        testID={(add ? 'plus-' : 'minus-') + lift}
        disabled={!add && !kg}
        accessibilityRole="button"
        accessibilityLabel={name + (add ? ' +2.5 kg' : ' −2.5 kg')}
        style={[layout.middle, { backgroundColor: c.surfaceRaised, width: 48, height: 48, borderRadius: 14 }]}
        onPress={() => {
          const typed = unsaved.current;
          unsaved.current = undefined;
          write(undefined);
          return store.setPR(lift, current => {
            const base = typed ?? current;
            return !base && add ? 20 : Math.max(0, base + (add ? 2.5 : -2.5));
          });
        }}
      >
        <Icon name={add ? 'plus' : 'minus'} size={22} color={!kg && !add ? c.textDisabled : c.textPrimary} />
      </Pressable>
    );
  }
  return (
    <View
      style={{
        flexDirection: compact ? 'column' : 'row',
        gap: 8,
        alignItems: compact ? 'stretch' : 'center',
        paddingVertical: 8,
        borderTopWidth: lift === 'squat' ? 0 : 1,
        borderColor: c.borderHairline,
      }}
    >
      <Label bold size={17} style={{ minWidth: 48 }}>
        {name}
      </Label>
      <View style={[layout.row, { flex: compact ? undefined : 1 }]}>
        {step(false)}
        <View
          style={[
            layout.row,
            {
              flex: 1,
              minHeight: 48,
              borderRadius: 14,
              borderColor: c.borderDefault,
              borderWidth: 1,
              paddingHorizontal: 6,
              gap: 2,
            },
          ]}
        >
          <TextInput
            testID={'pr-' + lift}
            accessibilityLabel={name + ' PR kg'}
            autoFocus={focus}
            keyboardType="decimal-pad"
            selectTextOnFocus
            value={text}
            placeholder={t('self.trend.fill')}
            placeholderTextColor={c.textMuted}
            style={{
              flex: 1,
              textAlign: 'center',
              color: c.textPrimary,
              ...font.mono(text ? 22 : 16, 'bold'),
            }}
            onChangeText={(v) => {
              if (/^\d{0,3}([.,]\d{0,2})?$/.test(v)) {
                const n = Number(v.replace(',', '.'));
                unsaved.current = Number.isFinite(n) && n !== (value ?? 0) ? n : undefined;
                write(v);
              }
            }}
            onBlur={() => unsaved.current !== undefined ? save(unsaved.current) : write(undefined)}
          />
          {!!text && (
            <Label size={12} color={c.textSecondary}>
              kg
            </Label>
          )}
        </View>
        {step(true)}
      </View>
    </View>
  );
}
export function PrEditor({
  values,
  initial,
  back,
}: {
  values: Record<LiftFamily, number | null>;
  initial: Metric;
  back: () => void;
}) {
  const router = useRouter();
  const c = useColors();
  return (
    <>
      <Panel style={{ gap: 0, paddingVertical: 4 }}>
        {lifts.map((lift) => (
          <Field key={lift} lift={lift} value={values[lift]} focus={initial === lift} />
        ))}
      </Panel>
      <Pressable
        testID="pr-convert"
        onPress={() => {
          back();
          router.push('/progress/calculator');
        }}
        style={[
          layout.row,
          { backgroundColor: c.surfaceCard, minHeight: 56, paddingHorizontal: 18, borderRadius: 16 },
        ]}
      >
        <Label bold style={{ flex: 1 }}>
          {t('self.trend.convert')}
        </Label>
        <Icon name="chevron-right" size={18} color={c.textSecondary} />
      </Pressable>
    </>
  );
}
