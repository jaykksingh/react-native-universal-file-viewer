import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

type Props = {
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  busy?: boolean;
  accentColor: string;
};

/** A centred line of text with one optional action, used for every non-preview state. */
export const MessageView = ({ message, actionLabel, onAction, busy = false, accentColor }: Props) => (
  <View style={styles.container}>
    <Text style={styles.message}>{message}</Text>
    {busy ? <ActivityIndicator color={accentColor} /> : null}
    {!busy && actionLabel && onAction ? (
      <Pressable
        onPress={onAction}
        accessibilityRole="button"
        accessibilityLabel={actionLabel}
        style={[styles.button, { backgroundColor: accentColor }]}
      >
        <Text style={styles.buttonLabel}>{actionLabel}</Text>
      </Pressable>
    ) : null}
  </View>
);

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    gap: 16,
  },
  message: {
    fontSize: 15,
    lineHeight: 22,
    textAlign: 'center',
    color: '#475569',
  },
  button: {
    minHeight: 44,
    paddingHorizontal: 20,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonLabel: {
    fontSize: 15,
    fontWeight: '600',
    color: '#FFFFFF',
  },
});
