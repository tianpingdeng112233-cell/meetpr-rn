import { ApiError } from '@/api/client';
import {
  uploadsRepository,
  type UploadInitiateResponse,
  type UploadCompleteRequest,
} from '@/api/domains/uploads';
import { videoPartCount } from './model';
import {
  uploadFileParts,
  PartUploadError,
  UploadCancelledError,
  type MultipartOptions,
} from './multipart';

type UploadRepository = Pick<
  typeof uploadsRepository,
  'abort' | 'complete' | 'initiate'
> &
  Partial<Pick<typeof uploadsRepository, 'remove' | 'url'>>;
export type PreparedUploadInput = {
  localUri: string;
  setLogId: string;
  sizeBytes: number;
  signal: AbortSignal;
  session?: UploadInitiateResponse | null;
  parts?: UploadCompleteRequest['parts'];
  onSession?: (session: UploadInitiateResponse | null) => Promise<void>;
  onPart?: MultipartOptions['onPart'];
  onInitiated: (attachmentId: string) => void;
  onProgress: (progress: number) => void;
};
export type PreparedUploadDependencies = {
  repository?: UploadRepository;
  uploadParts?: (
    fileUri: string,
    partUrls: UploadInitiateResponse['part_urls'],
    options: MultipartOptions,
  ) => Promise<UploadCompleteRequest['parts']>;
};

export function hasAllVideoParts(
  session: PreparedUploadInput['session'],
  parts: PreparedUploadInput['parts'],
): boolean {
  if (!session || !parts?.length || parts.length !== session.part_urls.length) return false;
  const confirmed = new Set(parts.filter(part => part.etag).map(part => part.part_number));
  return session.part_urls.every(target => confirmed.has(target.part_number));
}

function sessionCannotComplete(error: unknown): boolean {
  if (!(error instanceof ApiError)) return false;
  if (error.status === 404) return error.code === 'ATTACHMENT_NOT_FOUND';
  if (error.status !== 409) return false;
  if (error.code === 'UPLOAD_SIZE_MISMATCH') return true;
  return (error.code === 'UPLOAD_INVALID_STATE' || error.code === 'ATTACHMENT_NOT_READY')
    && (error.envelope?.status === 'failed' || error.envelope?.status === 'aborted');
}

export async function runPreparedVideoUpload(
  input: PreparedUploadInput,
  dependencies: PreparedUploadDependencies = {},
): Promise<string> {
  const repository = dependencies.repository ?? uploadsRepository;
  const uploadParts = dependencies.uploadParts ?? uploadFileParts;
  let session = input.session;
  let parts = input.parts ?? [];
  let refreshed = false;
  for (;;) {
    if (input.signal.aborted) throw new UploadCancelledError();
    let completing = false;
    try {
      if (!session) {
        session = await repository.initiate({
          kind: 'set_video',
          content_type: 'video/mp4',
          size_bytes: input.sizeBytes,
          part_count: videoPartCount(input.sizeBytes),
          filename: `setlog-${input.setLogId}-${
            input.localUri
              .split('/')
              .pop()
              ?.replace(/\.[^.]+$/, '') ?? 'video'
          }.mp4`,
          set_log_id: input.setLogId,
        });
        // Persist the session before sending any parts, even if cancellation raced initiate.
        await input.onSession?.(session);
        input.onInitiated(session.attachment_id);
      }
      if (input.signal.aborted) throw new UploadCancelledError();
      const completed = hasAllVideoParts(session, parts) ? parts : await uploadParts(input.localUri, session.part_urls, {
        signal: input.signal,
        onProgress: input.onProgress,
        completedParts: parts,
        onPart: input.onPart,
      });
      if (input.signal.aborted) throw new UploadCancelledError();
      completing = true;
      const attachment = await repository.complete(session.attachment_id, {
        parts: completed,
      });
      return attachment.id;
    } catch (error) {
      const completeConflict =
        completing && error instanceof ApiError && error.status === 409;
      let terminal = completing && sessionCannotComplete(error);
      if (completeConflict && !terminal && session && repository.url) {
        // Complete may have committed before the client received its response.
        try {
          await repository.url(session.attachment_id);
          return session.attachment_id;
        } catch (lookupError) {
          if (!sessionCannotComplete(lookupError)) throw lookupError;
          terminal = true;
        }
      }

      const expired = error instanceof PartUploadError && error.status === 403;
      if (session && (terminal || expired)) {
        if (expired) {
          try {
            await (repository.remove ?? repository.abort)(session.attachment_id);
          } catch (cleanupError) {
            if (!(cleanupError instanceof ApiError && cleanupError.status === 404
              && cleanupError.code === 'ATTACHMENT_NOT_FOUND')) throw cleanupError;
          }
        }
        session = null;
        parts = [];
        await input.onSession?.(null);
        if (!refreshed) {
          refreshed = true;
          continue;
        }
      }
      if (
        session &&
        !completeConflict &&
        !input.onSession
      ) {
        await repository.abort(session.attachment_id).catch(() => undefined);
      }
      throw error;
    }
  }
}
