import { AccessibilityInfo, Alert, ToastAndroid } from 'react-native';
import { showToast } from '@/design/Toast';
import { useSelfRoute } from '@/features/self-train/context';
import { isSelfVisible, useStudentHidden } from './student-visibility';

// Capture the originating surface, then recheck the live mode when an async result arrives.
function feedbackFor(self: boolean) {
  const visible = () => isSelfVisible() === self;
  function guard<T extends unknown[]>(present: (...args: T) => void) {
    return (...args: T) => {
      if (visible()) present(...args);
    };
  }
  return {
    visible,
    toast: guard((...args: Parameters<typeof showToast>) => showToast(...args)),
    android: guard((...args: Parameters<typeof ToastAndroid.show>) => ToastAndroid.show(...args)),
    announce: guard((text: string) => AccessibilityInfo.announceForAccessibility(text)),
    alert: guard((...args: Parameters<typeof Alert.alert>) => Alert.alert(...args)),
  };
}

export const coachFeedback = feedbackFor(false);
const selfFeedback = feedbackFor(true);

export function useStudentFeedback() {
  const route = useSelfRoute();
  const hidden = useStudentHidden();
  return !hidden && route === 'self' ? selfFeedback : coachFeedback;
}
