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
export const ModalActivityContext = createContext<(() => () => void) | null>(null);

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
  if (!isSelfVisible()) Alert.alert(...args);
}
