import { Camera } from 'expo-camera';
import { permissionDecision } from './permission-decision';
import { showPermissionNotice } from './notice-store';

export async function allowRecorder(): Promise<boolean> {
  const [camera, mic] = await Promise.all([Camera.getCameraPermissionsAsync(), Camera.getMicrophonePermissionsAsync()]);
  const decisions = [permissionDecision(camera), permissionDecision(mic)];
  // The recorder already has a denied screen with Settings and the system picker.
  if (decisions.includes('denied') || !decisions.includes('sheet')) return true;
  if (!(await showPermissionNotice('record'))) return false;
  if (!camera.granted && !(await Camera.requestCameraPermissionsAsync()).granted) return true;
  if (!mic.granted) await Camera.requestMicrophonePermissionsAsync();
  return true;
}
