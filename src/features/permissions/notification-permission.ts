import { isSelfVisible } from '@/navigation/student-visibility';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { requireOptionalNativeModule, type PermissionResponse } from 'expo-modules-core';
import * as Notifications from 'expo-notifications';
import { AppState, Platform } from 'react-native';
import { permissionDecision } from './permission-decision';
import { showPermissionNotice } from './notice-store';

export async function readNotificationPermission() {
  const current = await Notifications.getPermissionsAsync();
  // SDK 57 reports "denied" when notifications are disabled, even before the
  // first Android 13+ prompt. Expo's permission manager retains the actual ask history.
  if (Platform.OS === 'android' && Number(Platform.Version) >= 33 && !current.granted && current.canAskAgain) {
    const alarm = requireOptionalNativeModule<{ notificationPermission(): Promise<PermissionResponse> }>('TrainingReminderAlarm');
    if (alarm) return alarm.notificationPermission();
  }
  return current;
}

export async function reminderPermission(prepareChannel: () => Promise<void>, enabling: boolean) {
  const self = isSelfVisible();
  const current = await readNotificationPermission();
  if (current.granted) return 'granted';
  if (!enabling || permissionDecision(current) !== 'sheet') return 'denied';
  if (!(await showPermissionNotice('reminder', undefined, self))) return 'later';
  await prepareChannel();
  if (self !== isSelfVisible() || AppState.currentState !== 'active') return 'later';
  return (await Notifications.requestPermissionsAsync()).granted ? 'granted' : 'denied';
}

const uploadKey = 'training.video.uploadNotificationNotice.v1';
let uploadNoticeBusy = false;
let shownThisSession = false;
export async function offerUploadNotification(prepareChannel: () => Promise<void>) {
  if (uploadNoticeBusy || shownThisSession || AppState.currentState !== 'active') return;
  uploadNoticeBusy = true;
  try {
    const seen = await AsyncStorage.getItem(uploadKey) === '1';
    if (permissionDecision(await readNotificationPermission(), seen) !== 'sheet') return;
    const remember = () => {
      if (shownThisSession) return;
      shownThisSession = true;
      void AsyncStorage.setItem(uploadKey, '1').catch(() => {});
    };
    if (!(await showPermissionNotice('upload', remember))) return;
    remember();
    await prepareChannel();
    if (!isSelfVisible() && AppState.currentState === 'active') await Notifications.requestPermissionsAsync();
  } finally { uploadNoticeBusy = false; }
}
