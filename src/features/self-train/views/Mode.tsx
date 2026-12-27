import { useContext, useState } from 'react';
import { Modal } from '@/navigation/student-visibility';
import { Pressable, ScrollView, View } from 'react-native';
import { MeetPRMark, useColors } from '@/design';
import { t } from '@/i18n';
import { ProgressMenuRow } from '@/features/history/ProgressMenuRow';
import { SelfContext, useSelf, useSelfValue } from '../context';
import { Icon, Label, layout } from './common';

export function Choice() {
  const { store } = useSelf();
  const c = useColors();
  return (
    <ScrollView contentContainerStyle={{ paddingHorizontal: 24, paddingTop: 94, gap: 14 }}>
      <MeetPRMark height={20} />
      <Label size={28} bold style={{ marginBottom: 16 }}>
        {t('self.mode.question')}
      </Label>
      {(['coached', 'self'] as const).map((mode) => {
        const own = mode === 'self';
        return (
          <Pressable
            accessibilityRole="button"
            key={mode}
            testID={'mode-' + mode}
            onPress={() => store.choose(mode)}
            style={[
              layout.row,
              {
                padding: 18,
                gap: 16,
                minHeight: 110,
                borderRadius: 18,
                borderWidth: 1,
                borderColor: c.borderHairline,
                backgroundColor: c.surfaceCard,
              },
            ]}
          >
            <View
              style={[layout.middle, { width: 54, height: 54, borderRadius: 16, backgroundColor: c.surfaceKey }]}
            >
              <Icon name={own ? 'dumbbell' : 'message-outline'} size={24} color={c.gold500} />
            </View>
            <View style={{ flex: 1, gap: 7 }}>
              <Label bold size={19}>
                {t(own ? 'self.mode.self' : 'self.mode.coach')}
              </Label>
              <Label size={14} color={c.textSecondary}>
                {t(own ? 'self.mode.selfHint' : 'self.mode.coachHint')}
              </Label>
            </View>
            <Icon name="chevron-right" size={22} color={c.textMuted} />
          </Pressable>
        );
      })}
    </ScrollView>
  );
}
export function ModeRow() {
  const store = useContext(SelfContext);
  const current = useSelfValue((s) => (s.available ? s.mode : null));
  const [open, set] = useState(false);
  const c = useColors();
  if (!current || !store) return null;
  const name = (mode: string) => t(mode === 'self' ? 'self.mode.nameSelf' : 'self.mode.nameCoach');
  return (
    <>
      <ProgressMenuRow
        title={t('self.mode.rowTitle')}
        value={name(current)}
        icon="swap-horizontal"
        onPress={() => set(true)}
      />
      {open && (
        <Modal transparent onRequestClose={() => set(false)}>
          <Pressable
            style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: c.numberPadScrim }}
            onPress={() => set(false)}
          >
            <View
              style={{
                backgroundColor: c.bgBase,
                padding: 16,
                paddingBottom: 38,
                gap: 8,
                borderTopLeftRadius: 26,
                borderTopRightRadius: 26,
              }}
            >
              <View
                style={{
                  alignSelf: 'center',
                  height: 5,
                  width: 38,
                  borderRadius: 3,
                  backgroundColor: c.borderStrong,
                }}
              />
              {(['coached', 'self'] as const).map((mode) => (
                <Pressable
                  accessibilityRole="button"
                  key={mode}
                  onPress={() => {
                    set(false);
                    if (current !== mode) void store.choose(mode);
                  }}
                  style={[
                    layout.row,
                    { minHeight: 54, padding: 14, borderRadius: 16, backgroundColor: c.surfaceCard },
                  ]}
                >
                  <Label bold style={{ flex: 1 }}>
                    {name(mode)}
                  </Label>
                  {current === mode && <Icon name="check" size={20} color={c.gold500} />}
                </Pressable>
              ))}
            </View>
          </Pressable>
        </Modal>
      )}
    </>
  );
}
