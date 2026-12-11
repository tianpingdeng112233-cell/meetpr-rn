import { AppState } from 'react-native';
import { create } from 'zustand';

export type PermissionNoticeKind = 'record' | 'photo' | 'gallery' | 'upload' | 'reminder';
type Notice = { kind: PermissionNoticeKind; finish: (accepted: boolean) => void; onShown?: () => void };
export const useNotice = create<{ notice: Notice | null }>(() => ({ notice: null }));
export function showPermissionNotice(kind: PermissionNoticeKind, onShown?: () => void): Promise<boolean> {
  if (AppState.currentState !== 'active' || useNotice.getState().notice) return Promise.resolve(false);
  return new Promise(resolve => {
    const notice = { kind, onShown, finish(accepted: boolean) {
      if (useNotice.getState().notice !== notice) return;
      useNotice.setState({ notice: null });
      resolve(accepted && AppState.currentState === 'active');
    } };
    useNotice.setState({ notice });
  });
}
