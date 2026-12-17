import { fnv1a64 } from './sampling';
import { isDemoMode } from '@/demo/mode';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { abortPrivacyRequests, privacySignal, resumePrivacyRequests } from '@/api/privacy-requests';
import { listenForNetwork } from '@/api/network';
import { AppState, type AppStateStatus } from 'react-native';

import { API_BASE_URL } from '@/api/client';
import { getAccessToken } from '@/api/token-store';

import { LEGAL_VERSION } from './legal';
import { registerStudentTelemetry } from './student-action';
import { EventFlusher } from './flusher';
import {
  AnalyticsQueue,
  clearPrivacyNoticeAndAnalytics,
  type AnalyticsInstallationStorage,
  type AnalyticsStorage,
  getOrCreateAnonId,
  isPrivacyNoticeConfirmed,
  persistPrivacyNoticeConfirmation,
} from './storage';
import {
  AnalyticsEvent,
  type AnalyticsEventEnvelope,
  type AnalyticsProperties,
  AnalyticsScreen,
} from './types';
import { createUUID, type UUIDFactory } from './uuid';

type Fetch = typeof globalThis.fetch;

export type AnalyticsConfigureOptions = {
  baseUrl?: string;
  owner?: () => string | null;
  accessTokenProvider?: () => Promise<string | null | undefined>;
  storage?: AnalyticsInstallationStorage;
  fetch?: Fetch;
  uuidFactory?: UUIDFactory;
  now?: () => Date;
  appVersion?: string;
  build?: string;
  retryDelaysMs?: readonly number[];
  sleep?: (milliseconds: number) => Promise<void>;
};

export type AnalyticsConfigureResult = {
  anonId: string;
  privacyNoticeConfirmed: boolean;
  enabled: boolean;
};

type AnalyticsRuntime = {
  state: AnalyticsRuntimeState;
  owner: string | null;
  flusher: EventFlusher;
  appStateSubscription: { remove: () => void };
  networkSubscription: () => void;
};

type AnalyticsRuntimeState = {
  queue: AnalyticsQueue;
  storage: AnalyticsStorage;
  sessionId: string;
  uuidFactory: UUIDFactory;
  now: () => Date;
  seq: number;
  lastScreen: AnalyticsScreen;
  appState: AppStateStatus;
  backgroundedAt: number | null;
};

export const ANALYTICS_SESSION_TIMEOUT_MS = 30 * 60 * 1_000;

let runtime: AnalyticsRuntime | null = null;
let configured: AnalyticsConfigureOptions | null = null;
let consentGranted = false;
let rotation: Promise<void> = Promise.resolve();

function closeRuntime() {
  runtime?.flusher.setPrivacyGate(false);
  runtime?.flusher.stop();
  runtime?.appStateSubscription.remove();
  runtime?.networkSubscription();
  runtime = null;
}

function scopedStorage(storage: AnalyticsStorage, scope: string): AnalyticsStorage {
  const consent = privacySignal();
  return {
    getItem: key => storage.getItem(key + scope),
    setItem: (key, value) => consent?.aborted ? Promise.resolve() : storage.setItem(key + scope, value),
    removeItem: key => storage.removeItem(key + scope),
  };
}

export function analyticsActive() {
  if (!configured || !consentGranted || isDemoMode()) return false;
  // Sampling is per owner. After a switch, currentRuntime must evaluate the new
  // installation's configuration before deciding whether to enqueue its action.
  return !runtime || runtime.owner !== (configured.owner?.() ?? null) || runtime.flusher.isCollectionEnabled();
}

export function analyticsScope(): string | undefined {
  if (!analyticsActive()) return;
  if (!configured) return;
  return fnv1a64(JSON.stringify([2,configured.baseUrl ?? API_BASE_URL,LEGAL_VERSION,configured.owner?.() ?? null])).toString(16);
}


function appConstants() {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return (require('expo-constants') as typeof import('expo-constants')).default;
}

function resolveAppVersion(): string {
  const Constants = appConstants();
  return Constants.expoConfig?.version ?? 'unknown';
}

function resolveBuild(): string {
  const Constants = appConstants();
  const configuredVersionCode = Constants.expoConfig?.android?.versionCode;
  const embeddedVersionCode = Constants.platform?.android?.versionCode;
  return String(embeddedVersionCode ?? configuredVersionCode ?? 'unknown');
}

function nextEnvelope(
  current: AnalyticsRuntimeState,
  name: AnalyticsEvent,
  props: AnalyticsProperties,
): AnalyticsEventEnvelope {
  const event: AnalyticsEventEnvelope = {
    event_id: current.uuidFactory(),
    session_id: current.sessionId,
    seq: current.seq,
    name,
    props,
    schema_version: name === AnalyticsEvent.StudentAction ? 2 : 1,
    ts_client: current.now().toISOString(),
  };
  current.seq += 1;
  return event;
}

export async function configure(
  options: AnalyticsConfigureOptions = {},
): Promise<AnalyticsConfigureResult> {
  closeRuntime();
  consentGranted = false;
  configured = { ...options };
  return initialize(configured);
}

async function initialize(options: AnalyticsConfigureOptions): Promise<AnalyticsConfigureResult> {
  if (isDemoMode()) {
    runtime = null;
    return { anonId: 'demo', privacyNoticeConfirmed: true, enabled: false };
  }

  const consent = privacySignal();
  if (consent?.aborted) return { anonId: '', privacyNoticeConfirmed: false, enabled: false };
  const storage = options.storage ?? AsyncStorage;
  const uuidFactory = options.uuidFactory ?? createUUID;
  const now = options.now ?? (() => new Date());
  const privacyNoticeConfirmed = await isPrivacyNoticeConfirmed(storage);
  const disabled = { anonId: '', privacyNoticeConfirmed, enabled: false };
  if (!privacyNoticeConfirmed || options !== configured) return disabled;
  consentGranted = true;
  const owner = options.owner?.() ?? null;
  const baseUrl = options.baseUrl ?? API_BASE_URL;
  const appVersion = options.appVersion ?? resolveAppVersion();
  const build = options.build ?? resolveBuild();
  // Legacy rows without an origin are never opened. Scope includes the consent revision.
  const scope = JSON.stringify([2, baseUrl, LEGAL_VERSION, owner]);
  const queue = new AnalyticsQueue(scopedStorage(storage, scope),{appVersion,build});
  const anonId = await getOrCreateAnonId(scopedStorage(storage, scope), uuidFactory);
  if (options !== configured || consent?.aborted) return disabled;
  const runtimeWithoutSubscription: AnalyticsRuntimeState = {
    queue,
    storage,
    sessionId: uuidFactory(),
    uuidFactory,
    now,
    seq: 0,
    lastScreen: AnalyticsScreen.Dashboard,
    appState: AppState.currentState,
    backgroundedAt: null,
  };

  const send = options.fetch ?? globalThis.fetch;
  const flusher = new EventFlusher({
    queue,
    baseUrl,
    anonId,
    appVersion, build,
    privacyGateOpen: privacyNoticeConfirmed,
    fetch: consent ? (url, init) => {
      if (consent.aborted) return Promise.reject(new Error('Privacy consent withdrawn'));
      return send(url, { ...init, signal: consent });
    } : options.fetch,
    accessTokenProvider: owner ? async () => {
      const token = await (options.accessTokenProvider ?? getAccessToken)();
      if (!token) throw new Error('Authentication required');
      return token;
    } : undefined,
    canSend: async () => (await isPrivacyNoticeConfirmed(storage)) && runtime?.state === runtimeWithoutSubscription &&
      (options.owner?.() ?? null) === owner && configured === options,
    retryDelaysMs: options.retryDelaysMs,
    sleep: options.sleep,
    makeClientError: (code) =>
      nextEnvelope(runtimeWithoutSubscription, AnalyticsEvent.ClientError, {
        domain: 'network',
        code,
        screen: runtimeWithoutSubscription.lastScreen,
      }),
  });

  const onAppStateChange = (state: AppStateStatus) => {
    const previousState = runtimeWithoutSubscription.appState;
    runtimeWithoutSubscription.appState = state;

    if (previousState === 'active' && state !== 'active') {
      runtimeWithoutSubscription.backgroundedAt = now().getTime();
      return;
    }

    if (previousState !== 'active' && state === 'active') {
      const backgroundedAt = runtimeWithoutSubscription.backgroundedAt;
      runtimeWithoutSubscription.backgroundedAt = null;
      if (
        backgroundedAt !== null &&
        now().getTime() - backgroundedAt >= ANALYTICS_SESSION_TIMEOUT_MS
      ) {
        runtimeWithoutSubscription.sessionId = uuidFactory();
        runtimeWithoutSubscription.seq = 0;
      }
      void flusher.flush();
    }
  };
  const appStateSubscription = AppState.addEventListener('change', onAppStateChange);
  let previousReachable: boolean | null = null;
  const networkSubscription = listenForNetwork((state) => {
    const reachable = state.isInternetReachable ?? state.isConnected;
    if (previousReachable === false && reachable === true) {
      void flusher.flush();
    }
    if (reachable !== null) {
      previousReachable = reachable;
    }
  });
  runtime = {
    state: runtimeWithoutSubscription, owner,
    flusher,
    appStateSubscription,
    networkSubscription,
  };

  const config = await flusher.fetchConfig();
  if (runtime?.flusher !== flusher) return disabled;
  flusher.start();
  return {
    anonId,
    privacyNoticeConfirmed,
    enabled: config.enabled && flusher.isCollectionEnabled(),
  };
}

// Capture identity synchronously. A switch while reading consent or awaiting a receipt
// can only quarantine the original queue, never relabel it with the next session.
async function currentRuntime(options: AnalyticsConfigureOptions, owner: string | null) {
  if (configured !== options || !consentGranted) return;
  if (!(await isPrivacyNoticeConfirmed(options.storage ?? AsyncStorage))) {
    if (configured === options) { consentGranted = false; closeRuntime(); }
    return;
  }
  if (configured !== options || (options.owner?.() ?? null) !== owner) return;
  if (runtime && runtime.owner !== owner) {
    closeRuntime();
    await initialize(options);
  }
  if (runtime?.owner === owner && configured === options && (options.owner?.() ?? null) === owner) return runtime;
}

export async function track(
  name: AnalyticsEvent | AnalyticsScreen,
  props: AnalyticsProperties = {},
  occurredAt?:number,
): Promise<void> {
  const options = configured;
  if (!options || !analyticsActive()) return;
  const owner = options.owner?.() ?? null;
  const timestamp = (occurredAt == null ? options.now?.() ?? new Date() : new Date(occurredAt)).toISOString();
  rotation = rotation.then(async () => {
    const current = await currentRuntime(options, owner);
    if (!current?.flusher.isCollectionEnabled()) return;
    let eventName = name as AnalyticsEvent;
    let eventProps = props;
    if (Object.values(AnalyticsScreen).includes(name as AnalyticsScreen)) {
      current.state.lastScreen = name as AnalyticsScreen;
      eventName = AnalyticsEvent.ScreenView;
      eventProps = { screen: name as AnalyticsScreen };
    }
    const event = nextEnvelope(current.state, eventName, eventProps);
    event.ts_client = timestamp;
    await current.state.queue.enqueue(event);
  }).catch(() => undefined);
  return rotation;
}

export function screen(name: AnalyticsScreen): Promise<void> {
  return track(name);
}

/**
 * Persists the confirmation and opens the privacy gate. iOS unblocks the UI as
 * soon as the confirmation is stored; the first flush is best-effort and must
 * never hold the sheet open on a slow network, so callers only wait for it when
 * they ask to (tests).
 */
export async function confirmPrivacyNotice(
  options: { waitForFlush?: boolean } = {},
): Promise<void> {
  const optionsAtConfirmation = configured;
  await persistPrivacyNoticeConfirmation(optionsAtConfirmation?.storage ?? AsyncStorage);
  if (!optionsAtConfirmation || optionsAtConfirmation !== configured) return;
  if (!runtime && !isDemoMode()) {
    // Consent is durable. Invalidate any old startup read, then put initialization
    // ahead of new events without making authentication wait for analytics work.
    const next = { ...optionsAtConfirmation };
    configured = next;
    consentGranted = true;
    rotation = rotation.then(async () => {
      if (configured !== next) return;
      const result = await initialize(next);
      if (configured === next && !result.privacyNoticeConfirmed) consentGranted = false;
    }).catch(() => {
      if (configured === next) { consentGranted = false; closeRuntime(); }
    });
  }
  const task = flushNow().catch(() => undefined);
  if (options.waitForFlush) await task;
}

export async function flushNow(): Promise<void> {
  const options = configured;
  if (!options || !consentGranted) return;
  const owner = options.owner?.() ?? null;
  // Serialize only the owner selection. Sending a batch must not stall enqueue.
  const selected = rotation.then(() => currentRuntime(options, owner)).catch(() => undefined);
  rotation = selected.then(() => undefined);
  const current = await selected;
  await current?.flusher.flush();
}

export async function withdrawPrivacyNotice(): Promise<void> {
  const storage = configured?.storage;
  abortPrivacyRequests();
  configured = null;
  consentGranted = false;
  closeRuntime();
  rotation = Promise.resolve();
  await clearPrivacyNoticeAndAnalytics(storage);
}

export function resetAnalyticsForTests(): void {
  resumePrivacyRequests();
  configured = null;
  consentGranted = false;
  closeRuntime();
  rotation = Promise.resolve();
}

registerStudentTelemetry({ scope: analyticsScope, emit: (props,occurredAt) => { void track(AnalyticsEvent.StudentAction, props, occurredAt); } });
