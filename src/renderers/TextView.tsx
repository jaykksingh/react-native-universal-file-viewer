import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import ReactNativeBlobUtil from 'react-native-blob-util';

import { FileViewerError } from '../errors';

// A Text node much larger than this makes the screen slow to lay out and to scroll.
const MAX_TEXT_BYTES = 512 * 1024;

type Props = {
  path: string;
  accentColor: string;
  onRenderError: (error: FileViewerError) => void;
};

const readText = async (path: string): Promise<string> => {
  const { size } = await ReactNativeBlobUtil.fs.stat(path);
  if (Number(size) > MAX_TEXT_BYTES) {
    throw new FileViewerError('RENDER_FAILED', 'The file is too large to show as text');
  }
  return ReactNativeBlobUtil.fs.readFile(path, 'utf8');
};

export const TextView = ({ path, accentColor, onRenderError }: Props) => {
  const [text, setText] = useState<string | null>(null);

  useEffect(() => {
    let isActive = true;
    readText(path)
      .then((content) => {
        if (isActive) {
          setText(content);
        }
      })
      .catch((error) => {
        if (isActive) {
          onRenderError(
            error instanceof FileViewerError
              ? error
              : new FileViewerError('RENDER_FAILED', 'The file could not be read', { cause: error }),
          );
        }
      });
    return () => {
      isActive = false;
    };
    // onRenderError is left out: a new callback identity must not re-read the file.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path]);

  if (text === null) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" color={accentColor} />
      </View>
    );
  }

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
      <Text selectable style={styles.text}>
        {text}
      </Text>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  content: {
    padding: 16,
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: {
    fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }),
    fontSize: 13,
    lineHeight: 19,
    color: '#0F172A',
  },
});
