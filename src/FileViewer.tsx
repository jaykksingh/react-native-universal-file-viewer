import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { ActivityIndicator, Platform, StyleSheet, Text, View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';

import { FileViewerError, toFileViewerError } from './errors';
import { deleteTemporaryFile, prepareFile } from './files';
import type { FileSource, LocalFile, OfflineOptions } from './files';
import { getFileKind, resolveViewStrategy } from './fileType';
import type { ViewStrategy } from './fileType';
import { openLocalFile } from './openFile';
import { DocumentWebView } from './renderers/DocumentWebView';
import { ImageView } from './renderers/ImageView';
import { MessageView } from './renderers/MessageView';
import { isPdfRendererAvailable, PdfView } from './renderers/PdfView';
import { TextView } from './renderers/TextView';

export type FileViewerLabels = {
  /** Shown when the file has no in-app preview. */
  noPreview: string;
  /** Shown when the device has no app for this kind of file. */
  noApp: string;
  /** Shown when the file could not be downloaded or read. */
  loadFailed: string;
  openExternally: string;
  retry: string;
  /** Read out for the image, which toggles its zoom when tapped. */
  imageAccessibilityLabel: string;
};

export const defaultLabels: FileViewerLabels = {
  noPreview: 'This file cannot be previewed here.',
  noApp: 'No app on this device can open this file.',
  loadFailed: 'The file could not be loaded.',
  openExternally: 'Open in another app',
  retry: 'Try again',
  imageAccessibilityLabel: 'Image. Double tap to zoom.',
};

const DEFAULT_ACCENT_COLOR = '#2563EB';
const PERCENT = 100;

export type FileViewerProps = {
  /** An https link (with optional headers), a `file://` or `content://` uri, or an absolute path. */
  source: FileSource | string;
  /** The name of the file. Its extension, when it has one, also tells the file type. */
  fileName?: string;
  /** Overrides the type worked out from the name, the link and the server's answer. */
  mimeType?: string;
  /**
   * Keep a copy on the device so the file can be shown again with no network.
   * `onLoad` receives `file.isSavedCopy` when that copy is what is being shown.
   */
  offline?: boolean | OfflineOptions;
  /**
   * When the file has no in-app preview, open it in the device's default app
   * straight away instead of waiting for the user to tap the button.
   * @default true
   */
  autoOpenExternally?: boolean;
  /** Replace any of the built-in English texts. */
  labels?: Partial<FileViewerLabels>;
  /** Colour of the buttons and spinners. */
  accentColor?: string;
  /** The file is on the device and the way to show it has been chosen. */
  onLoad?: (file: LocalFile, strategy: ViewStrategy) => void;
  /** Every failure is reported here, whether or not the viewer also shows a message for it. */
  onError?: (error: FileViewerError) => void;
  /** Replaces the built-in loading state. `progress` is 0..1, or undefined when the size is unknown. */
  renderLoading?: (progress: number | undefined) => ReactNode;
  /** Replaces the built-in message for a file that could not be downloaded or read. */
  renderError?: (error: FileViewerError, retry: () => void) => ReactNode;
  style?: StyleProp<ViewStyle>;
};

type ViewerState =
  | { phase: 'preparing' }
  | { phase: 'ready'; file: LocalFile; strategy: ViewStrategy }
  | { phase: 'failed'; error: FileViewerError };

type ExternalState = 'idle' | 'opening' | 'noApp';

const sourceUri = (source: FileSource | string) =>
  typeof source === 'string' ? source : source?.uri;

export const FileViewer = (props: FileViewerProps) => {
  const { source, fileName, mimeType, autoOpenExternally = true, style } = props;
  const accentColor = props.accentColor ?? DEFAULT_ACCENT_COLOR;
  const labels = { ...defaultLabels, ...props.labels };
  const uri = sourceUri(source);
  const offlineId = JSON.stringify(props.offline ?? false);

  const [state, setState] = useState<ViewerState>({ phase: 'preparing' });
  const [progress, setProgress] = useState<number | undefined>(undefined);
  const [attempt, setAttempt] = useState(0);
  const [externalState, setExternalState] = useState<ExternalState>('idle');

  // Callbacks and headers usually get a new identity on every render of the
  // parent. Reading them through a ref keeps that from restarting the download.
  const latest = useRef(props);
  latest.current = props;
  // Another app reads the file after it is handed over, so it must outlive this component.
  const wasHandedOver = useRef(false);

  const reportError = useCallback((error: FileViewerError) => {
    latest.current.onError?.(error);
  }, []);

  useEffect(() => {
    let isActive = true;
    let prepared: LocalFile | null = null;
    const controller = new AbortController();
    wasHandedOver.current = false;
    setState({ phase: 'preparing' });
    setProgress(undefined);
    setExternalState('idle');

    prepareFile(latest.current.source, {
      fileName,
      mimeType,
      offline: latest.current.offline,
      signal: controller.signal,
      onProgress: (fraction) => {
        if (isActive) {
          setProgress(fraction);
        }
      },
    })
      .then((file) => {
        if (!isActive) {
          // Finished after the viewer went away, so the cleanup below never saw this file.
          deleteTemporaryFile(file).catch(() => undefined);
          return;
        }
        prepared = file;
        const strategy = resolveViewStrategy(
          getFileKind(file.extension),
          Platform.OS,
          isPdfRendererAvailable,
        );
        setState({ phase: 'ready', file, strategy });
        latest.current.onLoad?.(file, strategy);
      })
      .catch((error: unknown) => {
        if (!isActive) {
          return;
        }
        const viewerError = toFileViewerError(error, 'DOWNLOAD_FAILED');
        setState({ phase: 'failed', error: viewerError });
        reportError(viewerError);
      });

    return () => {
      isActive = false;
      controller.abort();
      if (prepared && !wasHandedOver.current) {
        // Best effort: the OS reclaims the cache folder if this fails.
        deleteTemporaryFile(prepared).catch(() => undefined);
      }
    };
  }, [uri, fileName, mimeType, offlineId, attempt, reportError]);

  const readyFile = state.phase === 'ready' ? state.file : null;

  const openExternally = useCallback(async () => {
    if (!readyFile) {
      return;
    }
    setExternalState('opening');
    try {
      wasHandedOver.current = true;
      await openLocalFile(readyFile);
      setExternalState('idle');
    } catch (error) {
      const viewerError = toFileViewerError(error, 'OPEN_FAILED');
      setExternalState(viewerError.code === 'NO_APP_AVAILABLE' ? 'noApp' : 'idle');
      reportError(viewerError);
    }
  }, [readyFile, reportError]);

  // A renderer that cannot show the file leaves the user with the same way out
  // as a file that never had a preview: the button to open it elsewhere.
  const handleRenderError = useCallback(
    (error: FileViewerError) => {
      setState((current) =>
        current.phase === 'ready' ? { ...current, strategy: 'external' } : current,
      );
      reportError(error);
    },
    [reportError],
  );

  const initialStrategy = useRef<ViewStrategy | null>(null);
  useEffect(() => {
    if (state.phase !== 'ready') {
      initialStrategy.current = null;
      return;
    }
    if (initialStrategy.current !== null) {
      return;
    }
    initialStrategy.current = state.strategy;
    if (state.strategy === 'external' && autoOpenExternally) {
      // Failures are handled inside openExternally.
      openExternally().catch(() => undefined);
    }
  }, [state, autoOpenExternally, openExternally]);

  const renderContent = () => {
    if (state.phase === 'preparing') {
      if (props.renderLoading) {
        return props.renderLoading(progress);
      }
      return (
        <View style={styles.centered}>
          <ActivityIndicator size="large" color={accentColor} />
          {progress === undefined ? null : (
            <Text style={styles.progress}>{`${Math.round(progress * PERCENT)}%`}</Text>
          )}
        </View>
      );
    }

    if (state.phase === 'failed') {
      const retry = () => setAttempt((count) => count + 1);
      if (props.renderError) {
        return props.renderError(state.error, retry);
      }
      const canRetry = state.error.code !== 'INVALID_SOURCE';
      return (
        <MessageView
          message={labels.loadFailed}
          actionLabel={canRetry ? labels.retry : undefined}
          onAction={retry}
          accentColor={accentColor}
        />
      );
    }

    const { file, strategy } = state;
    switch (strategy) {
      case 'image':
        return (
          <ImageView
            uri={file.uri}
            accessibilityLabel={labels.imageAccessibilityLabel}
            accentColor={accentColor}
            onRenderError={handleRenderError}
          />
        );
      case 'pdf':
        return <PdfView uri={file.uri} onRenderError={handleRenderError} />;
      case 'text':
        return <TextView path={file.path} accentColor={accentColor} onRenderError={handleRenderError} />;
      case 'webview':
        return <DocumentWebView uri={file.uri} onRenderError={handleRenderError} />;
      default:
        return (
          <MessageView
            message={externalState === 'noApp' ? labels.noApp : labels.noPreview}
            actionLabel={labels.openExternally}
            onAction={openExternally}
            busy={externalState === 'opening'}
            accentColor={accentColor}
          />
        );
    }
  };

  return <View style={[styles.container, style]}>{renderContent()}</View>;
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  progress: {
    fontSize: 14,
    color: '#475569',
  },
});
