import type { FeedbackVisit } from '@/features/feedback/feedback-visit';
import { useState, useEffect } from 'react';
import { AppState, ActivityIndicator, Image, StyleSheet } from 'react-native';
import { FeedbackPressable as Pressable } from '@/design/FeedbackPressable';
import { t } from '@/i18n';

/** Mounted per selection: a late image event cannot change the next frame's spinner. */
export function FeedbackVideoAnnotationOverlay({ url, close, loadFailed, visit, markerId }: {
  visit?: FeedbackVisit; markerId?: string;
  url: string;
  close: () => void;
  loadFailed: () => void;
}) {
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    if (loading || !visit || !markerId) return;
    let start:number|undefined;
    let duration = 0;
    const focus = (state:string) => {
      if (state === 'active') {
        visit.event('annotation','displayed',markerId);
        start ??= Date.now();
      } else if (start !== undefined) {
        duration += Math.max(0,Date.now()-start);
        start = undefined;
      }
    };
    focus(AppState.currentState);
    const subscription = AppState.addEventListener('change',focus);
    return () => {
      subscription.remove();
      focus('background');
      if (duration) visit.event('annotation','dwell',markerId,duration);
    };
  },[loading,visit,markerId]);
  return <Pressable feedback="none" testID="feedback.video.annotationOverlay" accessibilityRole="button" accessibilityLabel={t('chat.closeAnnotation')}
    onPress={close} style={[StyleSheet.absoluteFill, styles.overlay]}>
    <Image source={{ uri: url }} resizeMode="contain" style={StyleSheet.absoluteFill}
      onLoad={() => setLoading(false)} onError={loadFailed} />
    {loading ? <ActivityIndicator color="white" accessibilityLabel={t('chat.refreshing')} /> : null}
  </Pressable>;
}
const styles = StyleSheet.create({
  overlay: { backgroundColor: 'black', justifyContent: 'center', alignItems: 'center' },
});
