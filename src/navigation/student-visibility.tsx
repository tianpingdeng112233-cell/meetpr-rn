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

// Android dialogs are separate windows and ignore the parent View's visibility.
export function Modal(props: ModalProps) {
  return useStudentHidden() ? null : <NativeModal {...props} />;
}

// Native dialogs outlive React event handlers. Check the live account at presentation.
let visibleSelf = () => false;
export const isSelfVisible = () => visibleSelf();
export function useNativeVisibility() {
  const store = useContext(SelfContext);
  useLayoutEffect(() => {
    visibleSelf = () => !!store && (store.snapshot().choice || store.snapshot().mode === 'self');
    return () => { visibleSelf = () => false; };
  }, [store]);
}
export function coachAlert(...args: Parameters<typeof Alert.alert>) {
  if (!isSelfVisible()) Alert.alert(...args);
}
