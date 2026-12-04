import ReactNativeBlobUtil from 'react-native-blob-util';

import { FileViewerError, toFileViewerError } from './errors';
import {
  getExtensionForMimeType,
  getFileExtension,
  getMimeType,
  sanitizeFileName,
} from './fileType';

export type FileSource = {
  /** An https link, a `file://` or `content://` uri, or an absolute path on the device. */
  uri: string;
  /** Sent with the download, for links that need an auth header. Ignored for local files. */
  headers?: Record<string, string>;
};

export type PrepareOptions = {
  /** The name shown to the user. Its extension, when it has one, also tells the file type. */
  fileName?: string;
  /** Overrides the type worked out from the name, the link and the server's answer. */
  mimeType?: string;
  /** Called with 0..1 while downloading, when the server says how large the file is. */
  onProgress?: (fraction: number) => void;
  /** Aborting cancels the download. */
  signal?: AbortSignal;
};

export type LocalFile = {
  /** Where the file is on the device. */
  path: string;
  /** The same place as a uri, for components that take one. */
  uri: string;
  fileName: string;
  /** Lower case, without the dot. Empty when the type could not be worked out. */
  extension: string;
  mimeType?: string;
  /** True when this package downloaded the file into its cache folder. */
  isTemporary: boolean;
};

const CACHE_FOLDER = 'universal-file-viewer';
const DOWNLOAD_NAME = 'download';
const HTTP_OK_MIN = 200;
const HTTP_OK_MAX = 299;
const GENERIC_MIME = 'application/octet-stream';
const FILE_SCHEME = 'file://';
const CONTENT_SCHEME = 'content://';
const BASE_36 = 36;

let downloadCount = 0;

const cacheRoot = () => `${ReactNativeBlobUtil.fs.dirs.CacheDir}/${CACHE_FOLDER}`;

const isHttpsUrl = (uri: string) => /^https:\/\//i.test(uri);

const isLocalUri = (uri: string) =>
  uri.startsWith(FILE_SCHEME) || uri.startsWith(CONTENT_SCHEME) || uri.startsWith('/');

const toFileUri = (path: string) =>
  `${FILE_SCHEME}${path.split('/').map(encodeURIComponent).join('/')}`;

const safeDecode = (value: string) => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

const lastPathSegment = (uri: string) =>
  safeDecode(uri.split('?')[0].split('#')[0].split('/').pop() ?? '');

const isKnownExtension = (extension: string) => Boolean(getMimeType(`.${extension}`));

const getHeader = (headers: Record<string, unknown> | undefined, name: string) => {
  const match = Object.keys(headers ?? {}).find((key) => key.toLowerCase() === name);
  return match ? String(headers?.[match] ?? '') : '';
};

const fileNameFromContentDisposition = (headerValue: string) => {
  const match = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(headerValue);
  return match ? safeDecode(match[1].trim()) : '';
};

/**
 * A link such as `/download.aspx?id=3` or a title such as "Report v1.2" ends
 * in something that looks like an extension and is not one. A candidate is
 * believed only when it is a type this package knows; the leftovers are used
 * only when nothing better turns up, so the OS can still try.
 */
const pickExtension = (candidates: string[]) =>
  candidates.find(isKnownExtension) ?? candidates.find(Boolean) ?? '';

const withExtension = (name: string, extension: string) =>
  !extension || name.toLowerCase().endsWith(`.${extension}`) ? name : `${name}.${extension}`;

const prepareLocalFile = (source: FileSource, options: PrepareOptions): LocalFile => {
  const { uri } = source;
  const isContentUri = uri.startsWith(CONTENT_SCHEME);
  const isFileUri = uri.startsWith(FILE_SCHEME);
  const path = isFileUri ? safeDecode(uri.slice(FILE_SCHEME.length)) : uri;
  const fileName = options.fileName || lastPathSegment(uri);
  const extension = pickExtension([
    getExtensionForMimeType(options.mimeType),
    getFileExtension(fileName),
    getFileExtension(path),
  ]);
  return {
    path,
    uri: isContentUri || isFileUri ? uri : toFileUri(path),
    fileName,
    extension,
    mimeType: options.mimeType ?? getMimeType(`.${extension}`),
    isTemporary: false,
  };
};

const download = async (source: FileSource, options: PrepareOptions): Promise<LocalFile> => {
  downloadCount += 1;
  const folder = `${cacheRoot()}/${Date.now().toString(BASE_36)}-${downloadCount}`;
  const downloadPath = `${folder}/${DOWNLOAD_NAME}`;

  const task = ReactNativeBlobUtil.config({ path: downloadPath }).fetch(
    'GET',
    source.uri,
    source.headers,
  );
  const { onProgress, signal } = options;
  if (onProgress) {
    task.progress((received, total) => {
      const size = Number(total);
      if (size > 0) {
        onProgress(Number(received) / size);
      }
    });
  }
  const cancel = () => {
    // The rejection is reported by the awaited task below.
    task.cancel().catch(() => undefined);
  };
  signal?.addEventListener('abort', cancel);

  try {
    const response = await task;
    const { status, headers } = response.info();
    if (status < HTTP_OK_MIN || status > HTTP_OK_MAX) {
      throw new FileViewerError('DOWNLOAD_FAILED', `The server answered with status ${status}`, {
        status,
      });
    }

    const urlName = lastPathSegment(source.uri);
    const serverName = fileNameFromContentDisposition(getHeader(headers, 'content-disposition'));
    const contentType = getHeader(headers, 'content-type').split(';')[0].trim().toLowerCase();
    const extension = pickExtension([
      getExtensionForMimeType(options.mimeType),
      getFileExtension(options.fileName),
      getFileExtension(urlName),
      getFileExtension(serverName),
      getExtensionForMimeType(contentType),
    ]);

    const fileName = options.fileName || serverName || urlName || DOWNLOAD_NAME;
    const path = `${folder}/${withExtension(sanitizeFileName(fileName), extension)}`;
    await ReactNativeBlobUtil.fs.mv(downloadPath, path);

    const serverMimeType = contentType && contentType !== GENERIC_MIME ? contentType : undefined;
    return {
      path,
      uri: toFileUri(path),
      fileName,
      extension,
      mimeType: options.mimeType ?? getMimeType(`.${extension}`) ?? serverMimeType,
      isTemporary: true,
    };
  } catch (error) {
    // Nothing useful is left behind by a failed download; a failure to tidy up must not hide why.
    await ReactNativeBlobUtil.fs.unlink(folder).catch(() => undefined);
    throw toFileViewerError(error, 'DOWNLOAD_FAILED');
  } finally {
    signal?.removeEventListener('abort', cancel);
  }
};

/**
 * Makes the file available on the device. A local file is described as it is;
 * a remote one is downloaded into the app's cache folder first, so signed,
 * short-lived and header-protected links all work and no third-party viewer
 * is ever handed the link.
 */
export const prepareFile = async (
  source: FileSource | string,
  options: PrepareOptions = {},
): Promise<LocalFile> => {
  const normalized: FileSource = typeof source === 'string' ? { uri: source } : source;
  const uri = String(normalized?.uri ?? '').trim();
  if (!uri) {
    throw new FileViewerError('INVALID_SOURCE', 'No file uri was given');
  }
  if (isLocalUri(uri)) {
    return prepareLocalFile({ ...normalized, uri }, options);
  }
  if (!isHttpsUrl(uri)) {
    throw new FileViewerError('INVALID_SOURCE', 'Only https links and local files can be opened');
  }
  return download({ ...normalized, uri }, options);
};

/** Removes a file this package downloaded. Does nothing for a file it did not download. */
export const deleteTemporaryFile = async (file: LocalFile): Promise<void> => {
  if (!file.isTemporary) {
    return;
  }
  const folder = file.path.slice(0, file.path.lastIndexOf('/'));
  await ReactNativeBlobUtil.fs.unlink(folder);
};

/** Removes every file this package has downloaded. */
export const clearCache = async (): Promise<void> => {
  await ReactNativeBlobUtil.fs.unlink(cacheRoot());
};
