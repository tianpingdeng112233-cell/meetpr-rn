import { receiveInvitation } from '@/features/self-train/invitation';
import { BUILD_TRACK } from '@/config/build-track';

export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }): string | null {
  if (receiveInvitation(path)) return '/';
  if (__DEV__ && /^meetpr:\/\/dev-122\/?(?:\?|$)/.test(path)) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { receiveUploadCommand } = require('@/features/training/video-upload/debug-intent') as typeof import('@/features/training/video-upload/debug-intent');
    receiveUploadCommand(path);
    return initial ? '/' : null;
  }
  // AuthSession listens to this same native URL event and validates OAuth state.
  // Keep Router on the form instead of opening an unmatched callback route.
  if (BUILD_TRACK === 'global' && /^com\.googleusercontent\.apps\.[\w-]+:\/oauth2redirect(?:[?#]|$)/.test(path)) {
    return initial ? '/' : null;
  }
  return path;
}
