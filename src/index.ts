export { FileViewer, defaultLabels } from './FileViewer';
export type { FileViewerLabels, FileViewerProps } from './FileViewer';
export { openFile, openLocalFile } from './openFile';
export type { OpenOptions } from './openFile';
export { clearCache, deleteTemporaryFile, prepareFile } from './files';
export type { FileSource, LocalFile, PrepareOptions } from './files';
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
