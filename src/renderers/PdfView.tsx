import React from 'react';
import type { ComponentType } from 'react';
import { StyleSheet } from 'react-native';

import { FileViewerError } from '../errors';

type PdfProps = {
  source: { uri: string };
  trustAllCerts: boolean;
  style: unknown;
  onError: (error: unknown) => void;
};

// react-native-pdf is an optional peer: an app that never shows PDFs in-app
// need not install it, and PDFs then go to the web view (iOS) or the default app.
const loadPdfComponent = (): ComponentType<PdfProps> | null => {
  try {
    return require('react-native-pdf').default ?? null;
  } catch {
    return null;
  }
};

const Pdf = loadPdfComponent();

export const isPdfRendererAvailable = Pdf !== null;

type Props = {
  uri: string;
  onRenderError: (error: FileViewerError) => void;
};

export const PdfView = ({ uri, onRenderError }: Props) => {
  if (!Pdf) {
    return null;
  }
  return (
    <Pdf
      source={{ uri }}
      trustAllCerts={false}
      style={styles.pdf}
      onError={(error) =>
        onRenderError(
          new FileViewerError('RENDER_FAILED', 'The PDF could not be shown', { cause: error }),
        )
      }
    />
  );
};

const styles = StyleSheet.create({
  pdf: {
    flex: 1,
    backgroundColor: '#F1F5F9',
  },
});
