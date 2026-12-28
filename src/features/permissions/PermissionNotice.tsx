import { dismissToast } from '@/design/Toast';
import { useNativeVisibility } from '@/navigation/student-visibility';
import { useSelfRoute } from '@/features/self-train/context';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { useEffect, type ComponentProps } from 'react';
import { AppState, Modal, Text, View } from 'react-native';
import { useNotice, type PermissionNoticeKind } from './notice-store';
import { AppButton, font, radius, spacing, useColors } from '@/design';
import { t } from '@/i18n';

const icons: Record<PermissionNoticeKind, ComponentProps<typeof MaterialCommunityIcons>['name'][]> = {
  record: ['video-outline', 'microphone-outline'], photo: ['camera-outline'], gallery: ['image-outline'],
  upload: ['bell-outline'], reminder: ['bell-outline'],
};

export function PermissionNoticeHost() {
  useNativeVisibility(dismissToast);
  const route = useSelfRoute();
  const notice = useNotice(state => state.notice);
  const colors = useColors();
  useEffect(() => {
    const cancel = () => useNotice.getState().notice?.finish(false);
    const sub = AppState.addEventListener('change', state => { if (state === 'background') cancel(); });
    return () => { sub.remove(); cancel(); };
  }, []);
  const hidden = notice && notice.self !== (route === 'self');
  useEffect(() => { if (hidden) notice?.finish(false); }, [hidden, notice]);
  if (!notice || hidden) return null;
  return <Modal visible transparent animationType="fade" onShow={notice.onShown} onRequestClose={() => notice.finish(false)}>
    <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: colors.modalShadow }}>
      <View accessibilityViewIsModal style={{ backgroundColor: colors.surfaceCard, padding: spacing.xl, paddingBottom: spacing.xxl, gap: spacing.md,
        borderTopLeftRadius: radius.card, borderTopRightRadius: radius.card }}>
        <View style={{ flexDirection: 'row', gap: spacing.xs }}>{icons[notice.kind].map(icon =>
          <MaterialCommunityIcons key={icon} name={icon} size={28} color={colors.gold500} />)}</View>
        <Text accessibilityRole="header" style={{ ...font.body(20, 'bold'), color: colors.textPrimary }}>{t(`compliance.${notice.kind}.title`)}</Text>
        <Text style={{ ...font.body(15), color: colors.textSecondary }}>{notice.kind === 'record' && route === 'self' ? t('self.record.body') : t(`compliance.${notice.kind}.body`)}</Text>
        <AppButton label={t('compliance.continue')} onPress={() => notice.finish(true)} />
        <AppButton label={t('compliance.later')} variant="secondary" onPress={() => notice.finish(false)} />
      </View>
    </View>
  </Modal>;
}
