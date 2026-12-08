type PermissionState = { status: 'granted' | 'denied' | 'undetermined'; canAskAgain: boolean };

export function permissionDecision(permission: PermissionState, uploadNoticeSeen = false) {
  if (permission.status === 'granted') return 'direct';
  if (permission.status !== 'undetermined' || !permission.canAskAgain) return 'denied';
  return uploadNoticeSeen ? 'direct' : 'sheet';
}
