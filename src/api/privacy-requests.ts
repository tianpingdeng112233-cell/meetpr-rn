import { BUILD_TRACK } from '@/config/build-track';

// RootLayout holds the app back until initial consent. Withdrawal also has to
// stop work already in flight, including callbacks that outlive logout.
let lifetime = new AbortController();

export function privacySignal() {
  return BUILD_TRACK === 'china' ? lifetime.signal : undefined;
}

export function abortPrivacyRequests() {
  if (BUILD_TRACK === 'china') lifetime.abort();
}

export function resumePrivacyRequests() {
  if (privacySignal()?.aborted) lifetime = new AbortController();
}

export function fetchWithConsent(url: string, init: RequestInit) {
  const consent = privacySignal();
  if (!consent) return fetch(url, init);
  if (consent.aborted) return Promise.reject(new Error('Privacy consent withdrawn'));
  const caller = init.signal;
  if (!caller) return fetch(url, { ...init, signal: consent });

  // Preserve independent caller cancellation on RN versions without AbortSignal.any.
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (caller.aborted) abort();
  caller.addEventListener('abort', abort);
  consent.addEventListener('abort', abort);
  return fetch(url, { ...init, signal: controller.signal }).finally(() => {
    caller.removeEventListener('abort', abort);
    consent.removeEventListener('abort', abort);
  });
}
