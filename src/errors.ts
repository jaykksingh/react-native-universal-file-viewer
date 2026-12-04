export type FileViewerErrorCode =
  /** The source is missing, or is a remote link that is not https. */
  | 'INVALID_SOURCE'
  /** The file could not be downloaded (network failure or a non-2xx answer). */
  | 'DOWNLOAD_FAILED'
  /** The device has no app that can open this kind of file. */
  | 'NO_APP_AVAILABLE'
  /** Handing the file to the device's default app failed for another reason. */
  | 'OPEN_FAILED'
  /** The in-app renderer could not display the file. */
  | 'RENDER_FAILED';

export class FileViewerError extends Error {
  readonly code: FileViewerErrorCode;
  /** HTTP status, when a download was answered with a non-2xx status. */
  readonly status?: number;
  readonly cause?: unknown;

  constructor(
    code: FileViewerErrorCode,
    message: string,
    details: { status?: number; cause?: unknown } = {},
  ) {
    super(message);
    this.name = 'FileViewerError';
    this.code = code;
    this.status = details.status;
    this.cause = details.cause;
  }
}

export const isFileViewerError = (error: unknown): error is FileViewerError =>
  error instanceof Error && error.name === 'FileViewerError' && 'code' in error;

export const toFileViewerError = (
  error: unknown,
  fallbackCode: FileViewerErrorCode,
): FileViewerError => {
  if (isFileViewerError(error)) {
    return error;
  }
  const message = error instanceof Error ? error.message : String(error);
  return new FileViewerError(fallbackCode, message, { cause: error });
};
