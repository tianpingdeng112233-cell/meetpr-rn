import { requireNativeModule } from 'expo-modules-core';
import type { TrimmedVideo } from './trim-session';

export type BadgeBitmap = { release(): void };
export type GalleryReservation = { finish(replacement: string | null): Promise<boolean>; release(): void };
type TrimNativeModule = {
  stripVideoLocation(uri: string, inspectOnly: boolean): Promise<boolean | null>;
  cancelBadge(uri: string, jobId: string): Promise<void>;
  cleanGalleryOrphans(): Promise<void>;
  saveToGallery(uri: string): Promise<string>;
  probeGalleryVideo(uri: string): Promise<'ready' | 'gone' | 'retry'>;
  reserveGalleryOriginal(uri: string, timeoutMs: number, jobId: string): Promise<GalleryReservation>;
  burnBadge(uri: string, bitmap: BadgeBitmap, left: number, bottom: number, scale: number, jobId: string): Promise<TrimmedVideo>;
  trimInfo(uri: string): Promise<{ durationMs: number; videoTrackCount: number; displayWidth: number; displayHeight: number }>;
  thumbnails(uri: string, count: number): Promise<string[]>;
  trim(uri: string, startMs: number, endMs: number, maxDurationMs: number): Promise<TrimmedVideo>;
  cancelTrim(uri: string): Promise<void>;
  addListener(event: 'onTrimDiagnostic', listener: (event: { uri: string; code: unknown }) => void): { remove(): void };
};

export const trainingVideoTrim = () => requireNativeModule<TrimNativeModule>('TrainingVideo');

/** Returns true if location edits were found. Inspection leaves the file intact. */
export async function stripUploadLocation(uri: string, mode: 'inspect' | 'strip' = 'strip'): Promise<boolean> {
  try {
    const found = await trainingVideoTrim().stripVideoLocation(uri, mode === 'inspect');
    if (found != null) return found;
  } catch {
    // Native errors can include the source path. Never forward them to logs.
  }
  console.warn('[pv22] Video location removal skipped');
  return false;
}
