import * as ImagePicker from 'expo-image-picker';
import { Directory, File, Paths } from 'expo-file-system';
import { removedVideoUris } from './local-retention';
import { useVideoUploadStore } from './store';

let pickersOpen = 0;

export async function launchVideoPicker(options: ImagePicker.ImagePickerOptions) {
  pickersOpen++;
  try {
    const result = await ImagePicker.launchImageLibraryAsync(options);
    const asset = result.assets?.[0];
    if (result.canceled || !asset) return null;
    // Keep startup away from the native output until the caller has a registered reader.
    const release = holdPickerVideo(asset.uri);
    if (isPickerVideo(asset.uri)) await useVideoUploadStore.getState().hydrate().catch(() => undefined);
    return { asset, release };
  } finally { pickersOpen--; }
}

const readers = new Map<string, { count: number; retire: boolean }>();

/** Android's picker exports a private cache file. Other providers retain their originals. */
export function isPickerVideo(uri: string) {
  if (!uri.includes('/ImagePicker/')) return false;
  const prefix = Paths.cache.uri.replace(/\/$/, '') + '/ImagePicker/';
  return uri.startsWith(prefix) && /^[\w.-]+\.(mp4|mov|m4v|webm|mkv|3gp)$/i.test(uri.slice(prefix.length));
}

export function pickerVideoIsUnused(uri: string) {
  if (!isPickerVideo(uri) || readers.has(uri)) return false;
  const { hydrated, records, protectedUris } = useVideoUploadStore.getState();
  return hydrated && !protectedUris.includes(uri) &&
    !Object.values(records).some(record => removedVideoUris(record).includes(uri));
}

function removeUnusedPickerVideo(uri: string) {
  if (!pickerVideoIsUnused(uri)) return;
  try {
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch { /* Cold startup retries cache cleanup. */ }
}

export function cleanPickerVideos(referenced: ReadonlySet<string>) {
  if (pickersOpen > 0) return;
  try {
    const picker = new Directory(Paths.cache, 'ImagePicker');
    if (!picker.exists) return;
    for (const file of picker.list()) {
      if (file instanceof File && !referenced.has(file.uri)) removeUnusedPickerVideo(file.uri);
    }
  } catch { /* Optional cache maintenance must not prevent upload recovery. */ }
}

/** Release after the last trim, copy or upload handoff using this picker file. */
export function holdPickerVideo(uri: string) {
  if (!isPickerVideo(uri)) return () => {};
  const entry = readers.get(uri) ?? { count: 0, retire: false };
  readers.set(uri, entry);
  entry.count++;
  let released = false;
  return (retire = true) => {
    if (released) return;
    released = true;
    entry.retire ||= retire;
    if (--entry.count > 0) return;
    readers.delete(uri);
    if (entry.retire) removeUnusedPickerVideo(uri);
  };
}
