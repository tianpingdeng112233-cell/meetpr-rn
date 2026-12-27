import { useIsFocused } from 'expo-router';
import { SelfRoot } from '@/features/self-train/views/SelfRoot';

export default function SelfScreen() {
  return <SelfRoot focused={useIsFocused()} />;
}
