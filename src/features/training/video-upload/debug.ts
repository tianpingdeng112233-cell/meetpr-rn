// JS controls shared by the native intent hook and DevTools. All entry points are guarded by __DEV__.
export type Stage = 'initiate' | 'part' | 'complete' | 'abort';
type Fault = { status: number; part?: number; times?: number };
const faults = new Map<Stage, Fault>();
let offsetMs = 0;
let tierFault: 'failed' | 'unavailable' | undefined;
let bandwidthLimit: AbortController | undefined;

export const debugBandwidth = __DEV__ ? {
  get active() { return !!bandwidthLimit; },
  waitBeforePut(signal: AbortSignal) {
    const limit = bandwidthLimit?.signal;
    if (!limit || signal.aborted) return;
    return new Promise<void>(resolve => {
      const finish = () => {
        clearTimeout(timer);
        signal.removeEventListener('abort', finish);
        limit.removeEventListener('abort', finish);
        resolve();
      };
      const timer = setTimeout(finish, 20_000);
      signal.addEventListener('abort', finish);
      limit.addEventListener('abort', finish);
    });
  },
} : undefined;

export function uploadNow() {
  return Date.now() + (__DEV__ ? offsetMs : 0);
}
export function debugStatus(stage: Stage, part?: number) {
  if (!__DEV__) return;
  const fault = faults.get(stage);
  if (!fault || (fault.part !== undefined && fault.part !== part)) return;
  if (fault.times !== undefined && --fault.times <= 0) faults.delete(stage);
  return fault.status;
}
export function debugTierFault() {
  return __DEV__ ? tierFault : undefined;
}
export function installUploadDebug(
  resume: (immediate: boolean) => void,
  legacy: (networkSet: string, failedSet?: string) => Promise<void>,
  weak: () => void,
  state: () => unknown,
  reminder: () => Promise<string>,
) {
  if (!__DEV__) return;
  const controls = {
    fault(stage: Stage, status: number, part?: number, times?: number) {
      faults.set(stage, { status, part, times });
    },
    clear(stage?: Stage) {
      if (stage) faults.delete(stage);
      else {
        faults.clear();
        tierFault = undefined;
        controls.slow(false);
        offsetMs = 0;
      }
    },
    advance(minutes: number) {
      offsetMs += minutes * 60_000;
      resume(false);
    },
    tier(value?: typeof tierFault) {
      tierFault = value;
    },
    slow(enabled: boolean) {
      if (enabled) bandwidthLimit ??= new AbortController();
      else {
        bandwidthLimit?.abort();
        bandwidthLimit = undefined;
      }
    },
    wake: () => resume(true),
    legacy,
    weak,
    state,
    reminder,
  };
  Object.assign(globalThis, { meetpr122: controls });
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { registerUploadControls } = require('./debug-intent') as typeof import('./debug-intent');
  const disconnect = registerUploadControls(controls);
  return () => {
    disconnect();
    const scope = globalThis as typeof globalThis & { meetpr122?: typeof controls };
    if (scope.meetpr122 === controls) delete scope.meetpr122;
  };
}
