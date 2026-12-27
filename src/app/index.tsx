import { useSelfRoute } from '@/features/self-train/context';
import { Redirect } from 'expo-router';

import { canUseCoachApp, isStudentRole } from '@/api/auth';
import { useSessionStore } from '@/api/session';

export default function SessionRouter() {
  const route = useSelfRoute();
  const status = useSessionStore((state) => state.status);
  const user = useSessionStore((state) => state.user);
  const bootstrapped = useSessionStore((state) => state.bootstrapped);

  // Cold start: stay on the loading route until bootstrap settles so the login
  // screen never flashes for a user with a valid cached session.
  if (!bootstrapped || status === 'authenticating') {
    return <Redirect href="/validating" />;
  }

  if (status === 'anonymous' || !user) {
    return <Redirect href="/login" />;
  }

  if (!isStudentRole(user.role)) {
    return <Redirect href={canUseCoachApp(user.role) ? '/(coach)/(tabs)/today' : '/login'} />;
  }

  if (route === 'loading') return null;
  if (route === 'self') return <Redirect href="/(self-train)/self" />;
  return <Redirect href="/(student)/training" />;
}
