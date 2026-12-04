import React from 'react';
import { StyleSheet } from 'react-native';
import { WebView } from 'react-native-webview';

import { FileViewerError } from '../errors';

const LOCAL_ORIGINS = ['file://*'];

type Props = {
  uri: string;
  onRenderError: (error: FileViewerError) => void;
};

// A document can carry links. The viewer shows the one local file and nothing
// else, so anything that is not that file (or the blank page) is not followed.
const isLocalNavigation = (url: string) => url.startsWith('file://') || url.startsWith('about:');

/** iOS only: its web view renders Word, Excel, PowerPoint, RTF and PDF files natively. */
export const DocumentWebView = ({ uri, onRenderError }: Props) => (
  <WebView
    source={{ uri }}
    originWhitelist={LOCAL_ORIGINS}
    allowingReadAccessToURL={uri.slice(0, uri.lastIndexOf('/'))}
    onShouldStartLoadWithRequest={(request) => isLocalNavigation(request.url)}
    onError={(event) =>
      onRenderError(
        new FileViewerError('RENDER_FAILED', event.nativeEvent.description || 'The document could not be shown'),
      )
    }
    style={styles.webView}
  />
);

const styles = StyleSheet.create({
  webView: {
    flex: 1,
  },
});
