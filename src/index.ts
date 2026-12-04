export { FileViewer, defaultLabels } from './FileViewer';
export type { FileViewerLabels, FileViewerProps } from './FileViewer';
export { openFile, openLocalFile } from './openFile';
export type { OpenOptions } from './openFile';
export {
  clearCache,
  clearOfflineFiles,
  deleteTemporaryFile,
  getOfflineFile,
  prepareFile,
  removeOfflineFile,
} from './files';
export type { FileSource, LocalFile, OfflineOptions, PrepareOptions } from './files';
export { FileViewerError, isFileViewerError } from './errors';
export type { FileViewerErrorCode } from './errors';
export {
  getExtensionForMimeType,
  getFileExtension,
  getFileKind,
  getMimeType,
  resolveViewStrategy,
  sanitizeFileName,
} from './fileType';
export type { FileKind, ViewStrategy } from './fileType';
