import { errorCodes, viewDocument } from '@react-native-documents/viewer';

import { FileViewerError } from './errors';
import { prepareFile, toShareableFile } from './files';
import type { FileSource, LocalFile, PrepareOptions } from './files';

export type OpenOptions = {
  /** iOS: the title of the preview. Defaults to the file name. */
  title?: string;
};

const hasCode = (error: unknown, code: string) =>
  typeof error === 'object' && error !== null && (error as { code?: unknown }).code === code;

/**
 * Hands a file that is already on the device to the default app for its type:
 * the "open with" chooser on Android, Quick Look on iOS.
 */
export const openLocalFile = async (file: LocalFile, options: OpenOptions = {}): Promise<void> => {
  try {
    const shared = await toShareableFile(file);
    await viewDocument({
      uri: shared.uri,
      mimeType: file.mimeType,
      headerTitle: options.title ?? file.fileName,
    });
  } catch (error) {
    if (hasCode(error, errorCodes.UNABLE_TO_OPEN_FILE_TYPE)) {
      throw new FileViewerError('NO_APP_AVAILABLE', 'No app on this device can open this file', {
        cause: error,
      });
    }
    const message = error instanceof Error ? error.message : String(error);
    throw new FileViewerError('OPEN_FAILED', message, { cause: error });
  }
};

/**
 * Downloads the file when it is remote, then opens it in the device's default
 * app. A downloaded file is left in the cache folder, because the other app
 * reads it after this returns; `clearCache()` removes it.
 */
export const openFile = async (
  source: FileSource | string,
  options: PrepareOptions & OpenOptions = {},
): Promise<LocalFile> => {
  const file = await prepareFile(source, options);
  await openLocalFile(file, options);
  return file;
};
