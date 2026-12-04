import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { FileViewer } from 'react-native-universal-file-viewer';

import { AUTOSTART } from './autostart';

const SAMPLES = [
  { label: 'PDF', uri: 'https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf' },
  { label: 'Word (docx)', uri: 'https://calibre-ebook.com/downloads/demos/demo.docx' },
  { label: 'Image (png)', uri: 'https://www.w3.org/assets/logos/w3c-2025-transitional/w3c-72x48.png' },
  { label: 'Text (txt)', uri: 'https://www.rfc-editor.org/rfc/rfc1149.txt' },
  { label: 'Video (mp4)', uri: 'https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4' },
  { label: 'Missing file (404)', uri: 'https://www.w3.org/TR/png/iso_8859-1.txt' },
  { label: 'Not https (refused)', uri: 'http://example.com/a.pdf' },
];

const App = () => {
  const [selected, setSelected] = useState<number | null>(AUTOSTART);
  const [status, setStatus] = useState('');
  const sample = selected === null ? null : SAMPLES[selected];

  const open = (index: number | null) => {
    setStatus('');
    setSelected(index);
  };

  return (
    <SafeAreaProvider>
      <SafeAreaView style={styles.screen}>
        {sample ? (
          <>
            <View style={styles.header}>
              <Pressable onPress={() => open(null)} accessibilityRole="button" style={styles.back}>
                <Text style={styles.backLabel}>Back</Text>
              </Pressable>
              <Text style={styles.title} numberOfLines={1}>
                {sample.label}
              </Text>
              <Text style={styles.status} numberOfLines={1}>
                {status}
              </Text>
            </View>
            <FileViewer
              key={sample.uri}
              source={sample.uri}
              offline
              onLoad={(file, strategy) => setStatus(`${strategy} · ${file.isSavedCopy ? 'saved copy' : 'fresh'}`)}
              onError={(error) => setStatus(`error: ${error.code}`)}
            />
          </>
        ) : (
          <View style={styles.list}>
            {SAMPLES.map((item, index) => (
              <Pressable
                key={item.uri}
                onPress={() => open(index)}
                accessibilityRole="button"
                style={styles.row}
              >
                <Text style={styles.rowLabel}>{item.label}</Text>
              </Pressable>
            ))}
          </View>
        )}
      </SafeAreaView>
    </SafeAreaProvider>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#FFFFFF' },
  header: { flexDirection: 'row', alignItems: 'center', padding: 12, gap: 12, borderBottomWidth: 1, borderColor: '#E2E8F0' },
  back: { minHeight: 44, justifyContent: 'center' },
  backLabel: { fontSize: 16, color: '#2563EB' },
  title: { flex: 1, fontSize: 16, fontWeight: '600', color: '#0F172A' },
  status: { fontSize: 13, color: '#475569' },
  list: { padding: 16, gap: 12 },
  row: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 16, borderRadius: 8, backgroundColor: '#F1F5F9' },
  rowLabel: { fontSize: 16, color: '#0F172A' },
});

export default App;
