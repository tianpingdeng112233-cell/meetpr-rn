import { useUnboundShell } from '@/navigation/unbound-shell';
import { Redirect, Stack } from 'expo-router';
export default function FeedbackLayout() {
  if (useUnboundShell()) return <Redirect href="/(student)/chat" />;
  return <Stack screenOptions={{ headerShown: false }} />;
}
