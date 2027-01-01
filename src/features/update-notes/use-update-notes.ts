import { useContext, useEffect, useLayoutEffect, useState } from 'react';
import { isDemoMode, isPhoneBindDemo } from '@/demo/mode';
import { usePhoneConfig } from '@/features/auth/PhoneConfig';
import { StartupOverlayContext } from '@/navigation/startup-overlay';
import { Keyboard } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { isStudentRole } from '@/api/auth';
import { useSessionStore } from '@/api/session';
import { SelfContext, useSelfRoute } from '@/features/self-train/context';
import { updateNotes, type UpdatePage } from './catalog';
import { hasPriorTraining } from './history';
import { UpdateCheck } from './receipts';
import { chooseLaunchPrompt, selectPages } from './selection';
import { updateLaunch, useLaunchFlags } from './launch';

export { updateLaunch };
const checks = new WeakMap<object, UpdateCheck>();

// Also mounted above the binding gate, including accounts that never open coached training.
export function useUpdateCheck() {
  const login = useSessionStore((s) => s.user);
  const client = useQueryClient();
  const self = useContext(SelfContext);
  const route = useSelfRoute();
  const [ready, setReady] = useState<{ login: typeof login; check: UpdateCheck; seen: number | undefined }>();
  const loading = route === 'loading';
  useEffect(() => {
    if (!login || loading || !isStudentRole(login.role)) return;
    const active = () => useSessionStore.getState().user === login;
    let check = checks.get(login);
    if (!check) {
      check = new UpdateCheck(login.id, active, () => hasPriorTraining(login.id, client, active, self));
      checks.set(login, check);
    }
    const current = check;
    let mounted = true;
    void current.prepare().then((seen) => {
      if (mounted && active()) setReady({ login, check: current, seen });
    });
    return () => {
      mounted = false;
    };
  }, [client, login, loading, self]);
  return ready?.login === login ? ready : undefined;
}

type Options = { daySkipEnabled?: boolean; emptyIdle: boolean; idle: boolean; bound: boolean; deferred: boolean; planVisible: boolean };
export function useUpdateNotes({ daySkipEnabled, idle, emptyIdle, bound, deferred, planVisible }: Options) {
  const ready = useUpdateCheck();
  const route = useSelfRoute();
  const coached = route === undefined || route === 'coached';
  const keyboard = useKeyboard();
  const [open, setOpen] = useState<{ check: UpdateCheck; pages: UpdatePage[] }>();
  const safe = idle && coached && !keyboard;
  const visible = open && safe && bound && ready?.check === open.check;
  // Reserve only a committed presentation, never a speculative render.
  useLayoutEffect(() => {
    if (planVisible || visible) updateLaunch.used = true;
  }, [planVisible, visible]);
  if (open && !visible) setOpen(undefined);
  const pages = ready?.seen !== undefined
    ? selectPages(updateNotes, ready.seen, { coached, bound, returning: true, daySkipEnabled }) : [];
  const { choice, phone } = useLaunchChoice((safe || (emptyIdle && coached && !keyboard)) && !deferred, planVisible, !!ready, safe && !!pages.length);
  if (!open && choice === 'updates' && ready) setOpen({ check: ready.check, pages });
  const updates = visible ? {
    pages: open.pages,
    finish: () => {
      setOpen(undefined);
      void open.check.finish(open.pages[0].version);
    },
  } : undefined;
  return { updates, phone };
}

function useKeyboard() {
  const [keyboard, setKeyboard] = useState(() => Keyboard.isVisible());
  useEffect(() => {
    const shown = Keyboard.addListener('keyboardDidShow', () => setKeyboard(true));
    const hidden = Keyboard.addListener('keyboardDidHide', () => setKeyboard(false));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);
  return keyboard;
}

function useLaunchChoice(idle: boolean, planVisible: boolean, checked: boolean, updates: boolean) {
  const { enabled, settled, offline } = usePhoneConfig();
  const login = useSessionStore(s => s.user);
  const account = useSessionStore(s => s.account);
  const registered = useSessionStore(s => s.justRegistered);
  const { used, restIntroShown, phoneDeferred, background } = useLaunchFlags(login);
  const [opened, setOpened] = useState<typeof login>(null);
  const needsPhone = !!login && isStudentRole(login.role) && account?.id === login.id && account.phone === null &&
    enabled && settled && !offline && !registered && !restIntroShown && !phoneDeferred &&
    (!isDemoMode() || isPhoneBindDemo()) && !background;
  const choice = chooseLaunchPrompt({ used, idle, planVisible, checked, updates, needsPhone });
  if (opened && opened !== login) setOpened(null);
  if (!opened && choice === 'phone') setOpened(login);
  useLayoutEffect(() => {
    if (!opened) return;
    updateLaunch.used = true;
    updateLaunch.suppressPlan = true;
  }, [opened]);
  // Once presented the dialog owns the keyboard and does not depend on idle.
  const phone = opened && login === opened && enabled ? { close: () => setOpened(null) } : undefined;
  return { choice, phone };
}

// Self training and the unbound preview have no applicable plan or update pages.
export function useTrainingPhonePrompt(idle: boolean) {
  const blocked = useContext(StartupOverlayContext);
  const keyboard = useKeyboard();
  return useLaunchChoice(idle && !blocked && !keyboard, false, true, false).phone;
}
