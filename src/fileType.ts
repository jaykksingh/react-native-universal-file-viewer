export type FileKind = 'image' | 'pdf' | 'text' | 'office' | 'other';

/** How a file is shown: by one of the in-app renderers, or by the device's default app. */
export type ViewStrategy = 'image' | 'pdf' | 'text' | 'webview' | 'external';

const MIME_BY_EXTENSION: Record<string, string> = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  rtf: 'application/rtf',
  odt: 'application/vnd.oasis.opendocument.text',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
  odp: 'application/vnd.oasis.opendocument.presentation',
  txt: 'text/plain',
  log: 'text/plain',
  csv: 'text/csv',
  md: 'text/markdown',
  json: 'application/json',
  xml: 'application/xml',
  html: 'text/html',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
  heic: 'image/heic',
  svg: 'image/svg+xml',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  zip: 'application/zip',
};

// Several extensions share one type; these are the ones a typeless download is named with.
const PREFERRED_EXTENSION: Record<string, string> = {
  'image/jpeg': 'jpg',
  'text/plain': 'txt',
  'text/xml': 'xml',
};

const EXTENSION_BY_MIME: Record<string, string> = {
  ...Object.fromEntries(
    Object.entries(MIME_BY_EXTENSION).map(([extension, mime]) => [mime, extension]),
  ),
  ...PREFERRED_EXTENSION,
};

const IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp'];
const TEXT_EXTENSIONS = ['txt', 'log', 'csv', 'md', 'json', 'xml'];
// What the iOS web view renders natively. The OpenDocument types are not among them.
const OFFICE_EXTENSIONS = ['doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'rtf'];

/**
 * The query string is dropped first: signed links carry tokens after the file
 * name. Only the last path segment counts, or a link with no file name would
 * answer with the tail of its host name.
 */
export const getFileExtension = (nameOrUrl: string | null | undefined): string => {
  const withoutQuery = String(nameOrUrl ?? '').split('?')[0].split('#')[0];
  const lastSegment = withoutQuery.split('/').pop() ?? '';
  const parts = lastSegment.split('.');
  return parts.length > 1 ? (parts.pop() ?? '').toLowerCase() : '';
};

/** Undefined for an unknown type, so the OS is left to work the type out itself. */
export const getMimeType = (nameOrUrl: string | null | undefined): string | undefined =>
  MIME_BY_EXTENSION[getFileExtension(nameOrUrl)];

export const getExtensionForMimeType = (mimeType: string | null | undefined): string =>
  EXTENSION_BY_MIME[String(mimeType ?? '').split(';')[0].trim().toLowerCase()] ?? '';

export const getFileKind = (extension: string): FileKind => {
  if (extension === 'pdf') {
    return 'pdf';
  }
  if (IMAGE_EXTENSIONS.includes(extension)) {
    return 'image';
  }
  if (TEXT_EXTENSIONS.includes(extension)) {
    return 'text';
  }
  if (OFFICE_EXTENSIONS.includes(extension)) {
    return 'office';
  }
  return 'other';
};

/**
 * The Android web view renders neither PDF nor Office files, and the online
 * viewers that could (Google, Office) cannot reach signed or private links and
 * would be handed the document. So what cannot be drawn in-app goes to the app
 * the device uses for that kind of file.
 */
export const resolveViewStrategy = (
  kind: FileKind,
  platform: string,
  hasPdfRenderer: boolean,
): ViewStrategy => {
  const webViewCanRender = platform === 'ios';
  switch (kind) {
    case 'image':
      return 'image';
    case 'text':
      return 'text';
    case 'pdf':
      if (hasPdfRenderer) {
        return 'pdf';
      }
      return webViewCanRender ? 'webview' : 'external';
    case 'office':
      return webViewCanRender ? 'webview' : 'external';
    default:
      return 'external';
  }
};

const FALLBACK_FILE_NAME = 'document';

/**
 * A file name that is about to become part of a path on disk: no directory
 * separators, no traversal segments, no characters that need escaping in a
 * file uri.
 */
export const sanitizeFileName = (fileName: string | null | undefined): string => {
  const flattened = String(fileName ?? '')
    .replace(/[/\\]/g, '_')
    .replace(/[^\w.\-() ]/g, '_')
    .replace(/\s+/g, '_')
    .replace(/\.{2,}/g, '.')
    .replace(/^\.+/, '');
  return flattened || FALLBACK_FILE_NAME;
};
