import { router, useGlobalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Modal, Text, View } from 'react-native';

import { isAllowedWebUrl } from '@/analytics/web-url';
import { AppButton, Screen, spacing, useColors } from '@/design';
import { ProgressPageHeader } from '@/features/history/ProgressPageHeader';
import { t } from '@/i18n';
import { BLOCK_WEB_SENSORS } from './block-web-sensors';

function close() {
  if (router.canGoBack()) router.back();
  else router.replace('/');
}

export function WebPageModal() {
  // Load the native component only on this CN route.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { WebView } = require('react-native-webview') as typeof import('react-native-webview');
  const { url } = useGlobalSearchParams();
  const colors = useColors();
  const [failed, setFailed] = useState(false);
  const fail = () => setFailed(true);
  const valid = isAllowedWebUrl(url);
  return <Modal visible statusBarTranslucent onRequestClose={close}>
    <Screen>
      <ProgressPageHeader title={valid ? url.split('/')[2].split(/[?#]/)[0] : 'MeetPR'} onBack={close} />
      {valid && !failed ? <WebView
        source={{ uri: url }}
        // The Android patch registers this for every frame before loading the URL.
        injectedJavaScriptBeforeContentLoaded={BLOCK_WEB_SENSORS}
        injectedJavaScriptBeforeContentLoadedForMainFrameOnly={false}
        startInLoadingState
        // The built-in whitelist sends rejected schemes to Linking.canOpenURL.
        // Handle every scheme here instead, including target="_blank" in this view.
        originWhitelist={['*']}
        setSupportMultipleWindows={false}
        onShouldStartLoadWithRequest={request => isAllowedWebUrl(request.url)}
        onError={fail}
        onRenderProcessGone={fail}
      /> : <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', gap: spacing.base }}>
        <Text accessibilityRole="alert" style={{ color: colors.textPrimary }}>{t('coach.common.loadFailed')}</Text>
        {valid && <AppButton fullWidth={false} label={t('coach.common.retry')} onPress={() => setFailed(false)} />}
      </View>}
    </Screen>
  </Modal>;
}
