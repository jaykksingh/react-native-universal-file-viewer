# react-native-universal-file-viewer

One component that shows any file in a React Native app. Images, PDFs and text
files are shown in-app on both platforms. Office documents are shown in-app on
iOS. Whatever cannot be drawn in-app is handed to the device's default app for
that file type, so the user always has a way to open the file.

It works with signed, short-lived and header-protected links, because the file
is downloaded to the app's cache first and shown from there. No link is ever
sent to an online viewer such as Google Docs Viewer or Office Online.

## How each file type is shown

| File type | iOS | Android |
| --- | --- | --- |
| Images (png, jpg, gif, webp, bmp) | In-app, with zoom | In-app, tap to zoom |
| PDF | In-app | In-app |
| Text (txt, csv, json, xml, md, log) | In-app | In-app |
| Word, Excel, PowerPoint, RTF | In-app (web view) | Default app |
| Everything else (video, audio, zip, ...) | Quick Look | Default app |

The Android web view cannot render PDF or Office files, which is why those go
to the default app there. If no installed app can open the file, the viewer
says so and reports a `NO_APP_AVAILABLE` error.

## Install

```sh
npm install react-native-universal-file-viewer \
  react-native-webview react-native-blob-util @react-native-documents/viewer

# Optional: in-app PDFs. Without it, PDFs use the web view on iOS and the
# default app on Android.
npm install react-native-pdf

cd ios && pod install
```

The package itself is JavaScript only. The native code lives in the peer
dependencies above, which autolink as usual.

**Android:** `@react-native-documents/viewer` registers a `FileProvider` with
the authority `${applicationId}.fileprovider`. If your app already declares a
provider with that same authority, rename yours.

## Usage

### As a screen

```tsx
import { FileViewer } from 'react-native-universal-file-viewer';

const DocumentScreen = ({ route }) => (
  <FileViewer
    source={{
      uri: route.params.fileUrl,
      headers: { Authorization: `Bearer ${token}` },
    }}
    fileName={route.params.fileName}
    onError={(error) => console.warn(error.code, error.message)}
  />
);
```

### Without a screen

```ts
import { openFile, isFileViewerError } from 'react-native-universal-file-viewer';

try {
  await openFile('https://example.com/report.xlsx', { fileName: 'Report.xlsx' });
} catch (error) {
  if (isFileViewerError(error) && error.code === 'NO_APP_AVAILABLE') {
    Alert.alert('Install an app that can open spreadsheets.');
  }
}
```

### Offline

```tsx
<FileViewer source={url} fileName="Policy.pdf" offline />
```

With `offline`, the file is kept on the device after it is downloaded. The
next time, a fresh copy is downloaded if the server can be reached; if it
cannot, the saved copy is shown.

```tsx
// Signed links change on every visit, so give the document a stable key.
<FileViewer source={signedUrl} offline={{ key: `payslip-${id}` }} />

// Show the saved copy straight away and skip the network when there is one.
<FileViewer source={url} offline={{ prefer: 'saved' }} />

// Save a file ahead of time, for example from a "make available offline" button.
await prepareFile(url, { offline: true });
```

- `onLoad` receives `file.isSavedCopy`, so the app can tell the user they are
  looking at a saved copy.
- If the server answers with an error such as 404, the saved copy is not shown:
  the document was removed or access was withdrawn.
- If the server stays silent for 10 seconds (`offline.timeoutMs`), the saved
  copy is shown. Some devices never fail a download when there is no network.
- Saved copies stay in the app's private storage until you remove them, and
  are kept out of device and cloud backups (the no-backup folder on Android, a
  folder excluded from backup on iOS). Call `clearOfflineFiles()` on sign-out
  so one user's documents are not left for the next.

## `<FileViewer>` props

| Prop | Type | Default | What it does |
| --- | --- | --- | --- |
| `source` | `string \| { uri, headers? }` | required | An https link, a `file://` or `content://` uri, or an absolute path. |
| `fileName` | `string` | from the link | Name of the file. Its extension, if it has one, tells the type. |
| `mimeType` | `string` | detected | Overrides type detection. |
| `offline` | `boolean \| { key?, prefer?, timeoutMs? }` | `false` | Keep a copy for use with no network. See Offline above. |
| `autoOpenExternally` | `boolean` | `true` | Open files with no in-app preview in the default app straight away. When `false`, the user taps a button. |
| `labels` | `Partial<FileViewerLabels>` | English | Replace any built-in text, for example to translate it. |
| `accentColor` | `string` | `#2563EB` | Colour of buttons and spinners. |
| `onLoad` | `(file, strategy) => void` | | The file is on the device and the way to show it is chosen. |
| `onError` | `(error: FileViewerError) => void` | | Called for every failure. |
| `renderLoading` | `(progress?: number) => ReactNode` | spinner | Custom loading state. `progress` is 0 to 1 when the size is known. |
| `renderError` | `(error, retry) => ReactNode` | message and retry | Custom state for a file that could not be loaded. |
| `style` | `ViewStyle` | `flex: 1` | Style of the container. |

## Functions

| Function | What it does |
| --- | --- |
| `openFile(source, options?)` | Downloads if needed, then opens the file in the default app. |
| `prepareFile(source, options?)` | Downloads if needed and returns a `LocalFile` (`path`, `uri`, `fileName`, `extension`, `mimeType`). Use it to share or upload the file yourself. Accepts `onProgress` and an `AbortSignal`. |
| `openLocalFile(file)` | Opens a `LocalFile` in the default app. |
| `deleteTemporaryFile(file)` | Deletes a file this package downloaded. |
| `clearCache()` | Deletes the temporary downloads. Offline copies are kept. |
| `getOfflineFile(key)` | Returns the saved copy for a key (the link, unless you gave one), or `null`. |
| `removeOfflineFile(key)` | Deletes one saved copy. |
| `clearOfflineFiles()` | Deletes every saved copy. |
| `getFileExtension`, `getMimeType`, `sanitizeFileName`, `resolveViewStrategy` | The helpers the viewer uses itself. |

## Errors

Every failure is a `FileViewerError` with a `code`:

| Code | Meaning |
| --- | --- |
| `INVALID_SOURCE` | No uri, or a remote link that is not https. |
| `DOWNLOAD_FAILED` | Network failure, no answer for 30 seconds, or a non-2xx answer (`error.status` has the status). |
| `NO_APP_AVAILABLE` | The device has no app for this file type. |
| `OPEN_FAILED` | Handing the file to the default app failed for another reason. |
| `RENDER_FAILED` | The in-app renderer could not show the file. The viewer then offers the default app. |

## How the file type is worked out

In order: the `mimeType` prop, the extension of `fileName`, the extension in
the link, the `Content-Disposition` file name, then the `Content-Type` the
server answered with. An extension is only believed if it is a known type, so
a link such as `/download.aspx?id=3` falls through to the server's answer.

## Security and privacy

- Remote files must be https. Other schemes are refused.
- File names are sanitised before they become paths, so a name cannot escape
  the cache folder.
- The web view shows only the local file and does not follow links out of it.
- Files are downloaded to the app's private cache. A file shown in-app is
  deleted when the viewer unmounts. A file handed to another app is kept,
  because that app reads it afterwards. Anything left in that cache is removed
  once it is a day old, and `clearCache()` removes it at once.

## Limits

- Text files larger than 512 KB are offered to the default app instead.
- HEIC, SVG and OpenDocument files have no in-app preview.
- Pinch-to-zoom for images is iOS only. Android toggles between fit and fill on tap.

## License

MIT
