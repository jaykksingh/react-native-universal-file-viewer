import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Dimensions,
  Image,
  ScrollView,
  StyleSheet,
  TouchableWithoutFeedback,
  View,
} from 'react-native';

import { FileViewerError } from '../errors';

const MAX_ZOOM = 4;

type Props = {
  uri: string;
  accessibilityLabel: string;
  accentColor: string;
  onRenderError: (error: FileViewerError) => void;
};

/**
 * A wide image fitted into a portrait screen is a thin, unreadable strip. Fit
 * mode sizes the image to the view's width at its natural aspect ratio; a tap
 * switches to fill mode, which sizes it to the view's height and lets the user
 * scroll across the detail. iOS also pinch-zooms.
 */
export const ImageView = ({ uri, accessibilityLabel, accentColor, onRenderError }: Props) => {
  const [aspectRatio, setAspectRatio] = useState<number | null>(null);
  const [isFilled, setIsFilled] = useState(false);
  const [viewport, setViewport] = useState(() => {
    const { width, height } = Dimensions.get('window');
    return { width, height };
  });

  useEffect(() => {
    let isActive = true;
    Image.getSize(
      uri,
      (naturalWidth, naturalHeight) => {
        if (isActive && naturalHeight > 0) {
          setAspectRatio(naturalWidth / naturalHeight);
        }
      },
      () => {
        if (isActive) {
          onRenderError(new FileViewerError('RENDER_FAILED', 'The image could not be read'));
        }
      },
    );
    return () => {
      isActive = false;
    };
    // onRenderError is left out: a new callback identity must not reload the image.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uri]);

  if (!aspectRatio) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" color={accentColor} />
      </View>
    );
  }

  const size = isFilled
    ? { width: viewport.height * aspectRatio, height: viewport.height }
    : { width: viewport.width, height: viewport.width / aspectRatio };

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.scrollContent}
      onLayout={(event) => setViewport(event.nativeEvent.layout)}
      maximumZoomScale={MAX_ZOOM}
      minimumZoomScale={1}
      showsVerticalScrollIndicator={false}
      showsHorizontalScrollIndicator={false}
      centerContent
      bouncesZoom
    >
      <ScrollView
        horizontal
        contentContainerStyle={styles.scrollContent}
        showsHorizontalScrollIndicator={false}
      >
        <TouchableWithoutFeedback
          onPress={() => setIsFilled((filledNow) => !filledNow)}
          accessibilityRole="imagebutton"
          accessibilityLabel={accessibilityLabel}
        >
          <Image
            resizeMode="contain"
            style={size}
            source={{ uri }}
            onError={() =>
              onRenderError(new FileViewerError('RENDER_FAILED', 'The image could not be shown'))
            }
          />
        </TouchableWithoutFeedback>
      </ScrollView>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
    backgroundColor: '#111111',
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
