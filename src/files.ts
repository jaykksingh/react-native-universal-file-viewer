import { Platform } from 'react-native';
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
  /**
   * Keep a copy of a remote file on the device so it can be shown again with
   * no network. `true` uses the defaults.
   */
  offline?: boolean | OfflineOptions;
};

export type OfflineOptions = {
  /**
   * What identifies the document. Defaults to the full link. Give one when the
   * link changes between visits, as signed links do, or the saved copy is never found.
   */
  key?: string;
  /**
   * `network` (default): download a fresh copy each time and use the saved one
   * only when the server cannot be reached. `saved`: use the saved copy when
   * there is one, without touching the network.
   */
  prefer?: 'network' | 'saved';
  /**
   * With `prefer: 'network'`, how long the server may stay silent before the
   * saved copy is shown instead. Defaults to 10 seconds.
   */
  timeoutMs?: number;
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
  /** True when this is the copy kept for offline use, not a fresh download. */
  isSavedCopy: boolean;
};

const CACHE_FOLDER = 'universal-file-viewer';
const OFFLINE_FOLDER = 'universal-file-viewer-offline';
const META_NAME = 'meta.json';
const DOWNLOAD_NAME = 'download';
const HTTP_OK_MIN = 200;
const HTTP_OK_MAX = 299;
const GENERIC_MIME = 'application/octet-stream';
const FILE_SCHEME = 'file://';
const CONTENT_SCHEME = 'content://';
const BASE_36 = 36;
// Some platforms never fail a download when there is no network; they just
// wait. A download that has shown no sign of life for this long is given up.
const STALL_TIMEOUT_MS = 30000;
const STALL_TIMEOUT_WITH_SAVED_COPY_MS = 10000;

const STALE_AFTER_MS = 24 * 60 * 60 * 1000;

let downloadCount = 0;
let hasSweptStaleDownloads = false;

const ANDROID_FILES_SUFFIX = '/files';
const ANDROID_NO_BACKUP_FOLDER = 'no_backup';

/**
 * The cache folder can be emptied by the OS at any time, so copies meant to be
 * there when the network is not are kept elsewhere. They are often personal
 * documents, so that place must also stay out of cloud and device backups:
 * on Android the app's no-backup folder, which sits beside its files folder;
 * on iOS a folder under Library that is marked as excluded when it is made.
 */
const offlineRoot = () => {
  const { DocumentDir, LibraryDir } = ReactNativeBlobUtil.fs.dirs;
  if (Platform.OS === 'android' && DocumentDir.endsWith(ANDROID_FILES_SUFFIX)) {
    const dataDir = DocumentDir.slice(0, -ANDROID_FILES_SUFFIX.length);
    return `${dataDir}/${ANDROID_NO_BACKUP_FOLDER}/${OFFLINE_FOLDER}`;
  }
  return `${LibraryDir || DocumentDir}/${OFFLINE_FOLDER}`;
};

const excludeFromBackup = async (folder: string) => {
  if (Platform.OS === 'ios') {
    await ReactNativeBlobUtil.ios.excludeFromBackupKey(folder);
  }
};

const cacheRoot = () => `${ReactNativeBlobUtil.fs.dirs.CacheDir}/${CACHE_FOLDER}`;

const newDownloadFolder = () => {
  downloadCount += 1;
  return `${cacheRoot()}/${Date.now().toString(BASE_36)}-${downloadCount}`;
};

/**
 * A viewer deletes its download when it closes, but an app that is killed
 * while a file is open never gets that far, and a file handed to another app
 * is kept on purpose. Each download folder is named with the time it was made,
 * so the ones from a day or more ago can be told apart and removed.
 */
const sweepStaleDownloads = async () => {
  const names = await ReactNativeBlobUtil.fs.ls(cacheRoot());
  const cutoff = Date.now() - STALE_AFTER_MS;
  const stale = names.filter((name) => {
    const createdAt = parseInt(name.split('-')[0], BASE_36);
    return Number.isFinite(createdAt) && createdAt < cutoff;
  });
  await Promise.all(stale.map((name) => ReactNativeBlobUtil.fs.unlink(`${cacheRoot()}/${name}`)));
};

const sweepStaleDownloadsOnce = () => {
  if (hasSweptStaleDownloads) {
    return;
  }
  hasSweptStaleDownloads = true;
  // Not awaited: tidying up must neither delay nor fail the download that
  // triggered it. There is nothing to sweep before the first download ever.
  sweepStaleDownloads().catch(() => undefined);
};

/**
 * Android lets another app read only what sits in the app's cache or files
 * folder, and offline copies are deliberately kept in neither. Such a file is
 * copied into the cache folder first; any other file is returned as it is.
 */
export const toShareableFile = async (file: LocalFile): Promise<LocalFile> => {
  if (Platform.OS !== 'android' || !file.path.startsWith(`${offlineRoot()}/`)) {
    return file;
  }
  const folder = newDownloadFolder();
  const path = `${folder}/${file.path.slice(file.path.lastIndexOf('/') + 1)}`;
  await ReactNativeBlobUtil.fs.mkdir(folder);
  await ReactNativeBlobUtil.fs.cp(file.path, path);
  return { ...file, path, uri: toFileUri(path), isTemporary: true };
};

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
    isSavedCopy: false,
  };
};

const download = async (
  source: FileSource,
  options: PrepareOptions,
  stallTimeoutMs = STALL_TIMEOUT_MS,
): Promise<LocalFile> => {
  sweepStaleDownloadsOnce();
  const folder = newDownloadFolder();
  const downloadPath = `${folder}/${DOWNLOAD_NAME}`;

  const task = ReactNativeBlobUtil.config({ path: downloadPath }).fetch(
    'GET',
    source.uri,
    source.headers,
  );
  const { onProgress, signal } = options;
  // The awaited task below rejects when cancelled. Nothing is chained here:
  // despite its types, cancel() returns nothing.
  const cancel = () => {
    task.cancel();
  };

  let hasStalled = false;
  const giveUp = () => {
    hasStalled = true;
    cancel();
  };
  let stallTimer = setTimeout(giveUp, stallTimeoutMs);
  const restartStallTimer = () => {
    clearTimeout(stallTimer);
    stallTimer = setTimeout(giveUp, stallTimeoutMs);
  };
  task.progress((received, total) => {
    restartStallTimer();
    const size = Number(total);
    if (onProgress && size > 0) {
      onProgress(Number(received) / size);
    }
  });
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
      isSavedCopy: false,
    };
  } catch (error) {
    // Nothing useful is left behind by a failed download; a failure to tidy up must not hide why.
    await ReactNativeBlobUtil.fs.unlink(folder).catch(() => undefined);
    if (hasStalled) {
      throw new FileViewerError('DOWNLOAD_FAILED', 'The server did not answer in time', {
        cause: error,
      });
    }
    throw toFileViewerError(error, 'DOWNLOAD_FAILED');
  } finally {
    clearTimeout(stallTimer);
    signal?.removeEventListener('abort', cancel);
  }
};

type SavedMeta = {
  key: string;
  storedName: string;
  fileName: string;
  extension: string;
  mimeType?: string;
};

const HASH_SEED_A = 0xdeadbeef;
const HASH_SEED_B = 0x41c6ce57;
const HASH_PRIME_A = 2654435761;
const HASH_PRIME_B = 1597334677;
const HASH_MIX_A = 2246822507;
const HASH_MIX_B = 3266489909;
const HEX = 16;

/**
 * A key is a link or an id chosen by the app, and neither is safe as a folder
 * name. This is cyrb53, a plain string hash; it protects nothing. The key is
 * also written into the folder and checked on the way back, so two keys that
 * hashed alike could never show one document as the other.
 */
const folderNameForKey = (key: string) => {
  let a = HASH_SEED_A;
  let b = HASH_SEED_B;
  for (let index = 0; index < key.length; index += 1) {
    const code = key.charCodeAt(index);
    a = Math.imul(a ^ code, HASH_PRIME_A);
    b = Math.imul(b ^ code, HASH_PRIME_B);
  }
  a = Math.imul(a ^ (a >>> 16), HASH_MIX_A) ^ Math.imul(b ^ (b >>> 13), HASH_MIX_B);
  b = Math.imul(b ^ (b >>> 16), HASH_MIX_A) ^ Math.imul(a ^ (a >>> 13), HASH_MIX_B);
  return `${(b >>> 0).toString(HEX)}${(a >>> 0).toString(HEX)}`;
};

const offlineFolder = (key: string) => `${offlineRoot()}/${folderNameForKey(key)}`;

/** The copy kept for offline use under this key, or null when there is none. */
export const getOfflineFile = async (key: string): Promise<LocalFile | null> => {
  const folder = offlineFolder(key);
  try {
    const meta: SavedMeta = JSON.parse(
      await ReactNativeBlobUtil.fs.readFile(`${folder}/${META_NAME}`, 'utf8'),
    );
    const path = `${folder}/${meta.storedName}`;
    if (meta.key !== key || !(await ReactNativeBlobUtil.fs.exists(path))) {
      return null;
    }
    return {
      path,
      uri: toFileUri(path),
      fileName: meta.fileName,
      extension: meta.extension,
      mimeType: meta.mimeType,
      isTemporary: false,
      isSavedCopy: true,
    };
  } catch {
    // No folder, no description or an unreadable one all mean the same: nothing usable is saved.
    return null;
  }
};

const saveForOffline = async (file: LocalFile, key: string): Promise<LocalFile> => {
  const folder = offlineFolder(key);
  const storedName = file.path.slice(file.path.lastIndexOf('/') + 1);
  const path = `${folder}/${storedName}`;
  const meta: SavedMeta = {
    key,
    storedName,
    fileName: file.fileName,
    extension: file.extension,
    mimeType: file.mimeType,
  };

  // The older copy goes first; there may be none, which is not a failure.
  await ReactNativeBlobUtil.fs.unlink(folder).catch(() => undefined);
  await ReactNativeBlobUtil.fs.mkdir(folder);
  await excludeFromBackup(offlineRoot());
  await ReactNativeBlobUtil.fs.mv(file.path, path);
  await ReactNativeBlobUtil.fs.writeFile(`${folder}/${META_NAME}`, JSON.stringify(meta), 'utf8');
  // The download's own folder is empty now; leaving it behind costs nothing if this fails.
  await deleteTemporaryFile(file).catch(() => undefined);

  return { ...file, path, uri: toFileUri(path), isTemporary: false };
};

const downloadKeepingCopy = async (
  source: FileSource,
  options: PrepareOptions,
  offline: OfflineOptions,
): Promise<LocalFile> => {
  const key = offline.key ?? source.uri;
  const saved = await getOfflineFile(key);
  if (saved && offline.prefer === 'saved') {
    return saved;
  }
  // With a copy to fall back on there is no reason to keep the user waiting long.
  const stallTimeoutMs = saved
    ? offline.timeoutMs ?? STALL_TIMEOUT_WITH_SAVED_COPY_MS
    : STALL_TIMEOUT_MS;
  try {
    return await saveForOffline(await download(source, options, stallTimeoutMs), key);
  } catch (error) {
    const viewerError = toFileViewerError(error, 'DOWNLOAD_FAILED');
    // A status means the server was reached and refused, for example because
    // the document was removed. Only an unreachable server falls back to the copy.
    if (saved && viewerError.status === undefined) {
      return saved;
    }
    throw viewerError;
  }
};

/**
 * Makes the file available on the device. A local file is described as it is;
 * a remote one is downloaded into the app's cache folder first, so signed,
 * short-lived and header-protected links all work and no third-party viewer
 * is ever handed the link. With `offline`, a copy is also kept for when there
 * is no network.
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
  const remote = { ...normalized, uri };
  if (!options.offline) {
    return download(remote, options);
  }
  return downloadKeepingCopy(remote, options, options.offline === true ? {} : options.offline);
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

/** Removes the copy kept for offline use under this key. */
export const removeOfflineFile = async (key: string): Promise<void> => {
  await ReactNativeBlobUtil.fs.unlink(offlineFolder(key));
};

/** Removes every copy kept for offline use, for example when the user signs out. */
export const clearOfflineFiles = async (): Promise<void> => {
  await ReactNativeBlobUtil.fs.unlink(offlineRoot());
};
