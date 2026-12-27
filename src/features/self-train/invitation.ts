// The OS may deliver an invitation before sign-in or while a workout is open.
let pending = false;
let handler: (() => void) | undefined;
export function receiveInvitation(path: string) {
  if (!/(?:\/|^)i\/[A-HJ-NP-Z2-9]{10}(?:[/?#]|$)/i.test(path)) return false;
  if (handler) handler();
  else pending = true;
  return true;
}
export function onInvitation(handle: () => void) {
  handler = handle;
  if (pending) {
    pending = false;
    handle();
  }
  return () => {
    if (handler === handle) handler = undefined;
  };
}
