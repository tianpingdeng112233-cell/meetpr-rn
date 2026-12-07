// Loaded exclusively by the __DEV__ native intent hook and the debug upload manager.
import { isStudentRole } from '@/api/auth';
import { useSessionStore } from '@/api/session';
import type { Stage } from './debug';

type Controls = {
  fault(stage: Stage, status: number, part?: number, times?: number): void;
  clear(stage?: Stage): void;
  advance(minutes: number): void;
  tier(value?: 'failed' | 'unavailable'): void;
  slow(enabled: boolean): void;
  wake(): void;
  weak(): void;
  legacy(networkSet: string, failedSet?: string): Promise<void>;
  state(): unknown;
  reminder(): Promise<string>;
};

let active: Controls | undefined;
const pending: URLSearchParams[] = [];
if (__DEV__)
  useSessionStore.subscribe((state, previous) => {
    if (
      (previous.user && previous.user.id !== state.user?.id) ||
      (state.bootstrapped && !isStudentRole(state.user?.role))
    ) {
      pending.length = 0;
      active = undefined;
    }
  });

function stage(value: string | null): Stage {
  if (value === 'initiate' || value === 'part' || value === 'complete' || value === 'abort')
    return value;
  throw new Error('Invalid stage');
}

function positiveInteger(params: URLSearchParams, key: string) {
  const value = params.get(key);
  if (value === null) return undefined;
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < 1) throw new Error('Invalid ' + key);
  return number;
}

async function execute(controls: Controls, params: URLSearchParams) {
  try {
    switch (params.get('cmd')) {
      case 'fault': {
        const status = positiveInteger(params, 'status');
        if (!status || status < 400 || status > 599) throw new Error('Invalid fault status');
        return controls.fault(
          stage(params.get('stage')),
          status,
          positiveInteger(params, 'part'),
          positiveInteger(params, 'times'),
        );
      }
      case 'clear':
        return controls.clear(params.has('stage') ? stage(params.get('stage')) : undefined);
      case 'advance': {
        const minutes = Number(params.get('minutes'));
        if (!params.get('minutes') || !Number.isFinite(minutes) || minutes < 0)
          throw new Error('Invalid minutes');
        return controls.advance(minutes);
      }
      case 'tier': {
        const value = params.get('value') || undefined;
        if (value !== undefined && value !== 'failed' && value !== 'unavailable')
          throw new Error('Invalid tier');
        return controls.tier(value);
      }
      case 'slow': {
        const value = params.get('value');
        if (value !== 'on' && value !== 'off') throw new Error('Invalid slow value');
        return controls.slow(value === 'on');
      }
      case 'wake':
        return controls.wake();
      case 'weak':
        return controls.weak();
      case 'state':
        return console.log('[122] state', JSON.stringify(controls.state()));
      case 'legacy': {
        const networkSet = params.get('networkSet');
        if (!networkSet) throw new Error('Missing networkSet');
        await controls.legacy(networkSet, params.get('failedSet') || undefined);
        return;
      }
      case 'reminder':
        console.log('[122] reminder', await controls.reminder());
        return;
      default:
        throw new Error('Unknown command');
    }
  } catch (error) {
    console.log('[122] command failed', error instanceof Error ? error.message : 'unknown');
  }
}

export function receiveUploadCommand(path: string) {
  if (!__DEV__) return;
  const params = new URL(path).searchParams;
  console.log('[122] cmd', params.toString());
  if (active) void execute(active, params);
  else {
    const session = useSessionStore.getState();
    if (!session.bootstrapped || isStudentRole(session.user?.role)) pending.push(params);
    else console.log('[122] command requires a student session');
  }
}

export function registerUploadControls(controls: Controls) {
  if (__DEV__) {
    active = controls;
    for (const params of pending.splice(0)) void execute(controls, params);
  }
  return () => {
    if (active === controls) active = undefined;
  };
}
