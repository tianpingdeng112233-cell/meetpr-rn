import { createContext, useContext, useLayoutEffect, type PropsWithChildren } from 'react';
import { SelfContext } from "@/features/self-train/context";
import { Alert, Modal as NativeModal, View, type ModalProps } from 'react-native';
import { StartupOverlayContext } from './startup-overlay';

const Covered = createContext(false);
export const useStudentHidden = () => useContext(Covered);

export function StudentSurface({ hidden, children }: PropsWithChildren<{ hidden: boolean }>) {
  const blocked = useContext(StartupOverlayContext);
  return <Covered.Provider value={hidden}>
    <StartupOverlayContext.Provider value={blocked || hidden}>
      <View style={{ flex: 1, display: hidden ? 'none' : 'flex' }} pointerEvents={hidden ? 'none' : 'auto'}
        importantForAccessibility={hidden ? 'no-hide-descendants' : 'auto'} accessibilityElementsHidden={hidden}>
        {children}
      </View>
    </StartupOverlayContext.Provider>
  </Covered.Provider>;
}

// Screens can defer introductions while a descendant owns a visible dialog.
type RegisterModal = () => () => void;
const ModalActivityContext = createContext<RegisterModal | null>(null);

// Imperative alerts (including sync failures) need the same registrar as the focused screen's Modals.
let registerCoachAlert: RegisterModal | null = null;
export function ModalActivityProvider({ register, focused, children }: PropsWithChildren<{ register: RegisterModal; focused: boolean }>) {
  const hidden = useStudentHidden();
  useLayoutEffect(() => {
    if (!focused || hidden) return;
    registerCoachAlert = register;
    return () => {
      if (registerCoachAlert === register) registerCoachAlert = null;
    };
  }, [focused, hidden, register]);
  return <ModalActivityContext.Provider value={register}>{children}</ModalActivityContext.Provider>;
}

// Android dialogs are separate windows and ignore the parent View's visibility.
export function Modal(props: ModalProps) {
  const hidden = useStudentHidden();
  const register = useContext(ModalActivityContext);
  const visible = !hidden && props.visible !== false;
  useLayoutEffect(() => {
    if (visible) return register?.();
  }, [register, visible]);
  return hidden ? null : <NativeModal {...props} />;
}

// Native dialogs outlive React event handlers. Check the live account at presentation.
let visibleSelf = () => false;
export const isSelfVisible = () => visibleSelf();
export function useNativeVisibility(dismissToast: () => void) {
  const store = useContext(SelfContext);
  useLayoutEffect(() => {
    visibleSelf = () => !!store && (store.snapshot().choice || store.snapshot().mode === 'self');
    const unsubscribe = store?.subscribe((next, previous) => {
      if (next.mode !== previous.mode || next.choice !== previous.choice) dismissToast();
    });
    return () => {
      unsubscribe?.();
      visibleSelf = () => false;
    };
  }, [store, dismissToast]);
}
export function coachAlert(...args: Parameters<typeof Alert.alert>) {
  if (isSelfVisible()) return;
  if (!registerCoachAlert) return Alert.alert(...args);

  const [title, message, buttons, options] = args;
  const release = registerCoachAlert();
  let closed = false;
  const close = (callback?: () => void) => {
    if (closed) return;
    closed = true;
    try {
      callback?.();
    } finally {
      release();
    }
  };
  // Android delivers either the button press or onDismiss. Its implicit OK needs a handler too.
  const actions = buttons?.length ? buttons.map(button => ({ ...button, onPress: () => close(button.onPress) })) : [{ onPress: () => close() }];
  try {
    Alert.alert(title, message, actions, { ...options, onDismiss: () => close(options?.onDismiss) });
  } catch (error) {
    close();
    throw error;
  }
}
