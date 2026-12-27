import { Redirect } from 'expo-router';
import { BodyWeightScreen } from '@/features/history/BodyWeightScreen';
import { useSelfRoute } from '@/features/self-train/context';

export default function BodyWeightRedirect() {
  return useSelfRoute() === 'self' ? <BodyWeightScreen /> : <Redirect href="/(student)/body-weight" />;
}
