import { useSessionStore } from '@/api/session';
import type { SelfStore } from '@/features/self-train/store';

let latest = 0;

// Check the account again after the stack updates.
export async function openStudentNotification(self: SelfStore | null, owner: string, navigate: () => void) {
  const turn = ++latest;
  await self?.recorderClosed();
  if (turn !== latest) return false;
  if (self && (self.snapshot().mode === 'self' || self.snapshot().choice)) {
    await self.choose('coached');
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    if (self.snapshot().mode !== 'coached' || self.snapshot().choice) return false;
  }
  const { status, user } = useSessionStore.getState();
  if (status !== 'authenticated' || user?.id !== owner) return false;
  navigate();
  return true;
}
