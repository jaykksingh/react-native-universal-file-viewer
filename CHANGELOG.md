# Changelog

## 0.2.0

### Added

- Offline viewing. With the `offline` prop (or option), a copy of the file is
  kept on the device and shown when the server cannot be reached. A `key`
  finds the copy again for links that change between visits, and
  `prefer: 'saved'` skips the network when a copy exists.
- `getOfflineFile`, `removeOfflineFile` and `clearOfflineFiles`.
- `file.isSavedCopy`, so an app can tell the user they are seeing a saved copy.
- Offline copies are kept out of device and cloud backups: in the app's
  no-backup folder on Android, and in a folder excluded from backup on iOS.

### Fixed

- Android: with no network a download never failed, so the viewer showed its
  spinner forever. A download with no activity for 30 seconds is now given up
  (10 seconds when a saved copy can be shown instead).
- Leaving the viewer while a file was still downloading threw a `TypeError`.
- Downloads left in the cache by an app that was killed, or kept for another
  app to read, are now removed once they are a day old.

## 0.1.0

- First release: `<FileViewer>`, `openFile` and `prepareFile`.
