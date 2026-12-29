export type RetainedVideo = {
  key: string;
  createdAt: number;
  sizeBytes: number;
  uploaded: boolean;
  prepared: boolean;
};
export const VIDEO_LOCAL_LIMIT_BYTES = 500 * 1024 * 1024;
export function localRetentionRemovals(
  files: readonly RetainedVideo[],
  now: number,
): string[] {
  const removed = new Set(
    files
      .filter(
        (file) =>
          file.prepared &&
          file.uploaded &&
          new Date(file.createdAt).toDateString() !==
            new Date(now).toDateString(),
      )
      .map((file) => file.key),
  );
  const remaining = files
    .filter((file) => !removed.has(file.key))
    .sort((a, b) => a.createdAt - b.createdAt || a.key.localeCompare(b.key));
  let total = remaining.reduce((sum, file) => sum + file.sizeBytes, 0);
  for (const file of remaining) {
    if (total <= VIDEO_LOCAL_LIMIT_BYTES) break;
    // Delivery, not preparation, makes a retained copy eligible for cleanup.
    if (!file.prepared || !file.uploaded) continue;
    removed.add(file.key);
    total -= file.sizeBytes;
  }
  return [...removed];
}
export function removedVideoUris(record: {
  speedOriginal?: { uri: string };
  pendingOriginal?: { uri: string; retained?: boolean };
  lowFile?: { uri: string };
  localUri: string | null;
  source: { uri: string } | null;
}): string[] {
  return [
    ...new Set(
      [record.localUri, record.source?.uri, record.lowFile?.uri, record.speedOriginal?.uri,
        record.pendingOriginal?.retained && record.pendingOriginal.uri].filter((uri): uri is string =>
        Boolean(uri),
      ),
    ),
  ];
}
export async function selectPlaybackSource(
  localUri: string | null,
  exists: (uri: string) => boolean,
  remote: () => Promise<string>,
): Promise<string> {
  const local = VideoAttachmentPlaybackSourceSelector.select(localUri, Boolean(localUri && exists(localUri)), null);
  return local ?? remote();
}

export const VideoAttachmentPlaybackSourceSelector = {
  select(localURL: string | null, localFileExists: boolean, remoteURL: string | null): string | null {
    return localURL && localFileExists ? localURL : remoteURL;
  },
};
