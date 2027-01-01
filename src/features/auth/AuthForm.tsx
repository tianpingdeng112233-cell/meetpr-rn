import { HeaderHeightContext } from 'expo-router/react-navigation';
import { use, useRef, useState, type ReactNode, type PropsWithChildren } from 'react';
import { KeyboardAvoidingView, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';

import { BUILD_TRACK } from '@/config/build-track';
import { t } from '@/i18n';
import { MeetPRMark, Screen, font, typography, useColors } from '@/design';

import { GlobalAuthBackground } from './GlobalAuthBackground';
import { GlobalAuthField } from './GlobalAuthField';
import { isValidEmail } from './validation';
import { authTypography } from './auth-typography';

// Card padding and border under the input, plus a little air above the keyboard.
const FIELD_BOTTOM_SPACE = 26;

export function AuthForm({ children, title, subtitle, login = false, footer }: PropsWithChildren<{ title?: string; subtitle?: string; login?: boolean; footer?: ReactNode }>) {
  const colors = useColors();
  const { height } = useWindowDimensions();
  // KeyboardAvoidingView measures from its parent, so a header above it has to be added back.
  const headerHeight = use(HeaderHeightContext) ?? 0;
  const scroll = useRef<ScrollView>(null);
  const content = useRef<View>(null);
  const offset = useRef(0);
  // Android scrolls to the focused input once, but a password keyboard then grows a number row over it.
  const revealFocusedField = (viewportHeight: number) => {
    if (!content.current) return;
    TextInput.State.currentlyFocusedInput()?.measureLayout(content.current, (_x, y, _width, inputHeight) => {
      const target = y + inputHeight + FIELD_BOTTOM_SPACE - viewportHeight;
      if (target > offset.current) scroll.current?.scrollTo({ y: target, animated: true });
    });
  };
  // Scale the reference 198dp top inset down on screens shorter than 844dp.
  const china = BUILD_TRACK === 'china';
  const top = china ? 156 : 198;
  const loginTop = Math.min(top, height * top / (china ? 886 : 844));
  return <Screen edges={['left', 'right', 'bottom']}>
    <GlobalAuthBackground />
    <KeyboardAvoidingView style={styles.fill} behavior="height" keyboardVerticalOffset={headerHeight}>
      <ScrollView ref={scroll} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}
        scrollEventThrottle={16} onScroll={event => { offset.current = event.nativeEvent.contentOffset.y; }}
        onLayout={event => revealFocusedField(event.nativeEvent.layout.height)}>
        <View ref={content} style={[styles.form, china && { paddingTop: 20 }, footer ? { flexGrow: 1 } : undefined, login && { paddingTop: loginTop, paddingBottom: 0 }]}>
          {login ? <View style={{ alignItems: 'center', marginBottom: china ? 46 : 44 }}>
            <MeetPRMark height={144 * 605 / 2443} accessibilityLabel="MeetPR" />
          </View> : <View style={styles.heading}>
            <MeetPRMark height={23} />
            <View>
              <Text style={{ ...font.display(44, 'extraBold'), letterSpacing: -1.1, lineHeight: 44 * 0.95, color: colors.textPrimary, ...authTypography('title') }}>{title}</Text>
              <View style={{ width: 44, height: 3, borderRadius: 2, backgroundColor: colors.gold500, marginTop: 16 }} />
            </View>
          </View>}
          <View style={login ? undefined : styles.fields}>
            {subtitle ? <Text style={{ ...font.body(13), ...authTypography(), color: colors.textTertiary }}>{subtitle}</Text> : null}
            {children}
          </View>
          {footer ? <View style={{ marginTop: 'auto', paddingTop: 14 }}>{footer}</View> : null}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  </Screen>;
}

export function EmailField({ value, onChangeText, editable = true, login = false }: { login?: boolean; value: string; onChangeText: (value: string) => void; editable?: boolean }) {
  const [blurred, setBlurred] = useState(false);
  return <GlobalAuthField login={login} label={t('auth.email')}
    placeholder={t(BUILD_TRACK === 'china' ? 'phone.email' : 'auth.emailPlaceholder')} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email"
    value={value} onChangeText={onChangeText} onBlur={() => setBlurred(true)} editable={editable}
    error={blurred && !isValidEmail(value) ? t('auth.invalidEmail') : undefined} />;
}

export function AuthNotice({ message, success = false }: { message: string | null; success?: boolean }) {
  const colors = useColors();
  return message ? <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={{ ...typography.footnote, ...authTypography(), color: success ? colors.success : colors.danger }}>{message}</Text> : null;
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { flexGrow: 1, alignItems: 'center' },
  form: { width: '100%', maxWidth: 520, paddingHorizontal: 24, paddingTop: 44, paddingBottom: 26 },
  heading: { gap: 18, alignItems: 'flex-start' },
  fields: { gap: 14, marginTop: 24 },
});
