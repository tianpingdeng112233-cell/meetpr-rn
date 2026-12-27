import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Circle, Path } from 'react-native-svg';
import { font, Screen, useColors } from '@/design';
import { calculateE1RM } from '@/domain/e1rm/calculator';
import { effortExplainerFor } from '@/features/training/effort-explainer';
import { ActionButton, Icon, Label, layout, PageHeader, Panel } from '@/features/self-train/views/common';
import catalog from '@/i18n/catalog/RnExtras.json';
import { t, type TranslationKey } from '@/i18n';

export function Glossary({ close }: { close: () => void }) {
  const c = useColors();
  return (
    <Screen>
      <PageHeader title={t('self.profile.terms')} back={close} />
      <ScrollView contentContainerStyle={[layout.page, { paddingTop: 4, gap: 22 }]}>
        {[4, 6, 7].map((count, i) => (
          <View key={i} style={{ gap: 10 }}>
            <View style={layout.row}>
              <Label size={14} color={c.textMuted}>
                {t(`self.terms.${i}` as TranslationKey)}
              </Label>
              <View style={{ flex: 1, height: 1, backgroundColor: c.borderDefault }} />
            </View>
            <Panel style={{ gap: 0, paddingVertical: 2 }}>
              {Array.from({ length: count }, (_, j) => {
                const term = (field: string) => {
                  const key = `self.terms.${i}.${j}.${field}`;
                  return key in catalog ? t(key as TranslationKey) : '';
                };
                return (
                  <View
                    key={j}
                    style={{
                      paddingVertical: 14,
                      gap: 5,
                      borderTopWidth: j ? 1 : 0,
                      borderColor: c.borderHairline,
                    }}
                  >
                    <Text
                      accessibilityRole="header"
                      style={{ ...font.body(16.5, 'semibold'), color: c.textPrimary }}
                    >
                      {term('name')}
                    </Text>
                    {!i && (
                      <Label size={13} color={c.goldText}>
                        {term('full')}
                      </Label>
                    )}
                    <Label style={{ lineHeight: 22.5 }}>{term('text')}</Label>
                    {!!term('example') && (
                      <Label size={13.5} color={c.textSecondary} style={{ lineHeight: 20.25 }}>
                        {term('example')}
                      </Label>
                    )}
                  </View>
                );
              })}
            </Panel>
          </View>
        ))}
      </ScrollView>
    </Screen>
  );
}

type Topic = 'rpe' | 'pr' | 'e1rm' | 'volume';
function explainer(kind: Topic) {
  if (kind === 'rpe') {
    const card = effortExplainerFor('rpe');
    return {
      title: t(card.title),
      sub: t(card.subtitle),
      rows: card.rows.map((row) => [row.value, t(row.copy)]),
      foot: t(card.footer),
    };
  }
  const rows =
    kind === 'e1rm'
      ? [1, 3, 5, 8].map((n) => [
          t('self.trend.repsN', [n]),
          t('self.help.e1rm.row', [Math.round(calculateE1RM(100, n, 10)!)]),
        ])
      : kind === 'pr'
        ? (['before', 'now', 'new'] as const).map((key) => [
            t(`self.help.pr.${key}`),
            t(`self.help.pr.${key}V`),
          ])
        : (['one', 'four'] as const).map((key) => [
            t(`self.help.volume.${key}`),
            t(`self.help.volume.${key}V`),
          ]);
  return {
    title: t(`self.help.${kind}.title`),
    sub: t(`self.help.${kind}.sub`),
    rows,
    foot: t(`self.help.${kind}.foot`),
  };
}

export function Help({ kind }: { kind: Topic }) {
  const c = useColors();
  const [page, show] = useState<'help' | 'terms'>();
  const close = () => show(undefined);
  const card = explainer(kind);
  return (
    <>
      <Pressable
        testID={'help-' + kind}
        accessibilityRole="button"
        accessibilityLabel={kind === 'rpe' ? t('training.explainer.rpe.help') : card.title}
        onPress={() => show('help')}
        style={[layout.middle, { width: 44, height: 44, marginHorizontal: -6 }]}
      >
        <View
          style={[
            layout.middle,
            {
              width: 25,
              height: 25,
              borderWidth: 1.5,
              borderColor: c.textSecondary,
              borderRadius: 13,
              backgroundColor: c.surfaceCard,
            },
          ]}
        >
          <Svg width={20} height={20} viewBox="0 -0.3 24 24" accessible={false}>
            <Path
              d="M8.6 9a3.4 3.4 0 1 1 5.2 2.9c-1.2.75-1.8 1.4-1.8 2.7"
              fill="none"
              stroke={c.textSecondary}
              strokeLinecap="round"
              strokeWidth={kind === 'rpe' ? 2.8 : 2.3}
            />
            <Circle cx={12} cy={17.6} r={kind === 'rpe' ? 1.5 : 1.3} fill={c.textSecondary} />
          </Svg>
        </View>
      </Pressable>
      {page && (
        <Modal transparent={page === 'help'} onRequestClose={close}>
          {page === 'terms' ? (
            <Glossary close={close} />
          ) : (
            <View style={{ flex: 1, backgroundColor: c.numberPadScrim }}>
              <Pressable accessible={false} onPress={close} style={StyleSheet.absoluteFill} />
              <SafeAreaView
                pointerEvents="box-none"
                style={{ flex: 1, justifyContent: 'center', padding: 20 }}
              >
                <ScrollView
                  style={{ flexGrow: 0, backgroundColor: c.surfaceCard, borderRadius: 18 }}
                  contentContainerStyle={{ padding: 20 }}
                >
                  <View style={[layout.row, { alignItems: 'flex-start', marginBottom: 12 }]}>
                    <View style={{ flex: 1, gap: 5 }}>
                      <Label bold size={18}>
                        {card.title}
                      </Label>
                      <Label size={13} color={c.textSecondary}>
                        {card.sub}
                      </Label>
                    </View>
                    <Pressable
                      testID="help-close"
                      accessibilityRole="button"
                      accessibilityLabel={t('training.explainer.close')}
                      style={[layout.middle, { width: 44, height: 44, marginTop: -10, marginRight: -10 }]}
                      onPress={close}
                    >
                      <Icon name="close" size={18} color={c.textSecondary} />
                    </Pressable>
                  </View>
                  {card.rows.map(([key, value]) => (
                    <View
                      key={key}
                      style={[
                        layout.row,
                        { borderTopWidth: 1, borderColor: c.borderDefault, paddingVertical: 10 },
                      ]}
                    >
                      <Label bold size={15} color={c.goldText} style={{ minWidth: 46, maxWidth: '38%' }}>
                        {key}
                      </Label>
                      <Label style={{ flex: 1 }} color={c.textSecondary}>
                        {value}
                      </Label>
                    </View>
                  ))}
                  <Label size={13} color={c.textSecondary} style={{ marginTop: 8, marginBottom: 16 }}>
                    {card.foot}
                  </Label>
                  <ActionButton
                    id="all-terms"
                    title={t('self.help.allTerms')}
                    onPress={() => show('terms')}
                    style={{ minHeight: 44, alignSelf: 'center' }}
                  />
                </ScrollView>
              </SafeAreaView>
            </View>
          )}
        </Modal>
      )}
    </>
  );
}
