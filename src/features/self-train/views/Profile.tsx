import { Help, Glossary } from '@/features/glossary';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Modal, Pressable, View, useWindowDimensions } from 'react-native';
import { useSessionStore } from '@/api/session';
import { useColors } from '@/design';
import { localDateText } from '@/domain/plan/workout-date-policy';
import { ExportDataSheet } from '@/features/account/AccountSecuritySection';
import { profileIdentity } from '@/features/profile/model';
import { t } from '@/i18n';
import { weekStreak, workoutDate } from '../calculations';
import { useSelf } from '../context';
import type { Workout } from '../engine';
import { strength, lifts, summary, type Metric } from '../metrics';
import { Icon, Label, layout, Panel } from './common';
import { ModeRow } from './Mode';
import { Trend } from './Trend';

const links = [
  ['bodyWeight', 'weight-kilogram', '/progress/body-weight'],
  ['meets', 'trophy-outline', '/progress/meets'],
  ['convert', 'calculator-variant-outline', '/progress/calculator'],
  ['rpeTable', 'table-large', '/progress/rpe-table'],
  ['export', 'tray-arrow-up', null],
  ['settings', 'tune-variant', '/profile/settings'],
] as const;
export function Profile({ list }: { list: Workout[] }) {
  const {
    store,
    state: { catalog, entries },
  } = useSelf();
  const router = useRouter();
  const user = useSessionStore((s) => s.user);
  const c = useColors();
  const [editing, edit] = useState<Metric>();
  const [terms, showTerms] = useState(false);
  const [exporting, showExport] = useState(false);
  const { width, fontScale } = useWindowDimensions();
  const stacked = width / fontScale < 335;
  const today = workoutDate();
  const pr = strength(list, catalog, entries, true).at(localDateText(new Date()));
  const stats = [
    list.length,
    weekStreak(
      list.map((w) => w.workout_date),
      today,
    ),
    summary(list).volume,
  ];
  return (
    <>
      <Panel style={{ gap: 16, padding: 18 }}>
        <View style={[layout.row, { gap: 12 }]}>
          <View
            style={[
              layout.middle,
              { width: 50, height: 50, borderRadius: 25, backgroundColor: c.surfaceRaised },
            ]}
          >
            <Icon name="account-outline" size={24} color={c.goldText} />
          </View>
          <Label bold size={18}>
            {profileIdentity(user ?? null, user?.name)}
          </Label>
        </View>
        <View
          style={{
            borderTopWidth: 1,
            borderColor: c.borderHairline,
            paddingTop: 16,
            flexDirection: stacked ? 'column' : 'row',
            gap: 8,
          }}
        >
          {(['workouts', 'weeks', 'weight'] as const).map((key, i) => (
            <View key={key} style={{ flex: stacked ? undefined : i === 2 ? 1.3 : 1, gap: 4 }}>
              <Label size={26} fit mono bold style={{ letterSpacing: -1 }}>
                {stats[i]}
              </Label>
              <Label size={12.5} color={c.textSecondary}>
                {t(`self.profile.${key}`)}
              </Label>
            </View>
          ))}
        </View>
      </Panel>
      <Pressable
        testID="profile-pr"
        onPress={() => edit('total')}
        style={{ borderRadius: 16, padding: 16, backgroundColor: c.surfaceCard, gap: 10 }}
      >
        <View style={layout.row}>
          <Label bold>PR</Label>
          <Help kind="pr" />
          <View style={{ flex: 1 }} />
          <Icon name="chevron-right" size={20} color={c.textSecondary} />
        </View>
        <View style={{ flexDirection: stacked ? 'column' : 'row' }}>
          {lifts.map((lift, i) => (
            <Pressable
              key={lift}
              testID={'profile-' + lift}
              onPress={() => edit(lift)}
              style={{
                flex: stacked ? undefined : 1,
                paddingLeft: i && !stacked ? 14 : 0,
                borderLeftWidth: i && !stacked ? 1 : 0,
                borderColor: c.borderDefault,
                minHeight: 48,
                gap: 4,
              }}
            >
              <Label size={13} color={c.textSecondary}>
                {t(`self.dayName.${lift}`)}
              </Label>
              {pr[lift] ? (
                <View style={[layout.row, { gap: 2, flexWrap: 'wrap' }]}>
                  <Label size={24} fit mono bold>
                    {pr[lift]}
                  </Label>
                  <Label size={12}>kg</Label>
                </View>
              ) : (
                <Label size={16} color={c.goldText}>
                  {t('self.trend.fill')}
                </Label>
              )}
            </Pressable>
          ))}
        </View>
      </Pressable>
      <Panel
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          gap: 0,
          rowGap: 22,
          paddingVertical: 22,
          paddingHorizontal: 6,
        }}
      >
        {links.map(([key, icon, route]) => (
          <Pressable
            key={key}
            testID={'profile-' + key}
            accessibilityRole="button"
            onPress={() => (route ? router.push(route) : showExport(true))}
            style={[layout.middle, { gap: 10, width: stacked ? '50%' : '33.33%' }]}
          >
            <View
              style={[
                layout.middle,
                { width: 44, height: 44, borderRadius: 12, backgroundColor: c.surfaceRaised },
              ]}
            >
              <Icon name={icon} color={c.goldText} size={21} />
            </View>
            <Label bold size={13.5} style={{ textAlign: 'center' }}>
              {t(key === 'convert' ? 'self.trend.convert' : `self.profile.${key}`)}
            </Label>
          </Pressable>
        ))}
      </Panel>
      <Pressable
        testID="profile-terms"
        onPress={() => showTerms(true)}
        style={[
          layout.row,
          { borderRadius: 16, backgroundColor: c.surfaceCard, minHeight: 56, paddingHorizontal: 18 },
        ]}
      >
        <Label bold style={{ flex: 1 }}>
          {t('self.profile.terms')}
        </Label>
        <Icon name="chevron-right" size={18} color={c.textSecondary} />
      </Pressable>
      {terms && (
        <Modal onRequestClose={() => showTerms(false)}>
          <Glossary close={() => showTerms(false)} />
        </Modal>
      )}
      <ModeRow />
      {editing && (
        <Modal onRequestClose={() => edit(undefined)}>
          <Trend list={list} pr initial={editing} back={() => edit(undefined)} />
        </Modal>
      )}
      {exporting && <ExportDataSheet studentId={store.owner} onClose={() => showExport(false)} />}
    </>
  );
}
