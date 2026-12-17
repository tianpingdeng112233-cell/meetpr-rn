import { useMemo, useState } from 'react';
import { BackHandler, Modal, ScrollView, StyleSheet, Text, View } from 'react-native';

import { t, startupLocale, type TranslationKey } from '@/i18n';
import { BUILD_TRACK } from '@/config/build-track';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MeetPRMark } from '@/design/MeetPRMark';
import { AppButton } from '@/design/AppButton';
import { useColors } from '@/design/theme';
import { type Colors, radius, spacing, typography } from '@/design/tokens';

import { persistPrivacyNoticeConfirmation } from './storage';
import { OfflineDocument } from './OfflineDocument';
import { legalDocuments, openLegalDocument } from './legal';

export { PRIVACY_POLICY_URL, TERMS_URL } from './legal';

export type PrivacyNoticeSheetProps = {
  visible: boolean;
  startup?: 'first' | 'update';
  onConfirmed?: () => void;
};

export function PrivacyNoticeSheet({
  visible,
  startup,
  onConfirmed,
}: PrivacyNoticeSheetProps) {
  const colors = useColors();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [declined, setDeclined] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const [document, setDocument] = useState<'terms' | 'privacy' | null>(null);
  const [failed, setFailed] = useState(false);
  const first = startup === 'first';
  const locale = startup ? startupLocale() : undefined;
  const copy = (key: TranslationKey) => t(key, [], locale);
  const terms = copy(first ? 'appShell.privacy.firstTerms' : 'appShell.privacy.terms');
  const handleConfirm = async () => {
    if (confirming) {
      return;
    }
    setConfirming(true);
    try {
      if (startup) await persistPrivacyNoticeConfirmation();
      else {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const { confirmPrivacyNotice } = require('./client') as typeof import('./client');
        await confirmPrivacyNotice();
      }
      onConfirmed?.();
    } catch (error) {
      if (!startup) throw error;
      setFailed(true);
    } finally {
      setConfirming(false);
    }
  };

  const documents = legalDocuments(BUILD_TRACK);
  const open = (name: keyof typeof documents) => {
    if (startup) setDocument(name);
    else void openLegalDocument(documents[name]);
  };
  if (document) return <OfflineDocument name={document} onClose={() => setDocument(null)} />;

  // On short screens and at large font scales the whole first notice can scroll.
  const Body = first ? View : ScrollView;
  const sheet = (
    <View style={[styles.sheet, !first && styles.limitedHeight]}>
      <Text style={styles.title}>{copy(first ? 'appShell.privacy.firstTitle' : 'appShell.privacy.title')}</Text>
      {declined ? <>
        <Text style={styles.body}>{copy('appShell.privacy.declined')}</Text>
        <AppButton key="review" label={copy(first ? 'appShell.privacy.firstReview' : 'appShell.privacy.review')} onPress={() => setDeclined(false)} style={styles.button} variant="secondary" />
        {!first && <AppButton key="exit" label={copy('appShell.privacy.exit')} onPress={() => BackHandler.exitApp()} style={styles.button} variant="secondary" />}
      </> : <>
        <Body style={first ? undefined : styles.bodyScroll}>
          <Text style={styles.body}>
            {copy(first ? 'appShell.privacy.firstIntro' : 'appShell.privacy.intro')}
            <Text accessibilityRole="link" accessibilityLabel={terms} onPress={() => open('terms')} style={styles.link}>{terms}</Text>
            {copy('appShell.privacy.and')}
            <Text accessibilityRole="link" accessibilityLabel={copy('appShell.privacy.policy')} onPress={() => open('privacy')} style={styles.link}>{copy('appShell.privacy.policy')}</Text>
            {copy('appShell.privacy.protection')}
          </Text>
          {!first && <Text style={styles.body}>{copy(BUILD_TRACK === 'china'
            ? 'appShell.privacy.analytics.bodyChina'
            : 'appShell.privacy.analytics.body')}</Text>}
          {failed && <Text accessibilityRole="alert" style={styles.body}>{copy('appShell.privacy.writeFailed')}</Text>}
        </Body>
        <AppButton
          key="agree"
          disabled={confirming}
          label={copy(first ? 'appShell.privacy.firstAgree' : 'appShell.privacy.agree')}
          onPress={() => void handleConfirm()}
          style={styles.button}
          variant="primary"
        />
        <AppButton
          key="disagree"
          disabled={confirming}
          label={copy('appShell.privacy.disagree')}
          onPress={() => setDeclined(true)}
          style={styles.button}
          variant="secondary"
        />
      </>}
    </View>
  );
  return (
    <Modal
      animationType="fade"
      onRequestClose={() => undefined}
      statusBarTranslucent
      transparent={!first}
      visible={visible}>
      {first ? <SafeAreaView accessibilityViewIsModal style={styles.page}>
        <ScrollView style={styles.page} contentContainerStyle={styles.startup}>
          <View style={styles.brand}>
            <MeetPRMark height={144 * 605 / 2443} variant="onLight" accessibilityLabel="MeetPR" />
          </View>
          {sheet}
        </ScrollView>
      </SafeAreaView> : <View accessibilityViewIsModal style={styles.backdrop}>{sheet}</View>}
    </Modal>
  );
}

const createStyles = (colors: Colors) => StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0,0,0,0.72)',
  },
  page: { flex: 1, backgroundColor: colors.bgBase },
  startup: { flexGrow: 1 },
  brand: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: spacing.xxl },
  limitedHeight: { maxHeight: '90%' },
  sheet: {
    backgroundColor: colors.bgInset,
    borderColor: colors.borderDefault,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    borderWidth: 1,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.xl,
    paddingTop: spacing.lg,
  },
  title: {
    color: colors.textPrimary,
    ...typography.headline,
  },
  bodyScroll: {
    flexGrow: 0,
    flexShrink: 1,
  },
  body: {
    color: colors.textSecondary,
    marginTop: spacing.md,
    ...typography.body,
  },
  link: {
    color: colors.textPrimary,
    textDecorationLine: 'underline',
    ...typography.bodyEmphasis,
  },
  button: {
    marginTop: spacing.lg,
  },
});
