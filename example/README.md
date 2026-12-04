# Example app

A small app that opens one sample of each file type with `<FileViewer>`.

It installs the package from a tarball, so build that first:

```sh
# in the repo root
npm install
npm pack

# then here
npm install
cd ios && pod install && cd ..
npm start
npm run android   # or: npm run ios
```

To open a sample straight away at launch, set `AUTOSTART` in `autostart.ts` to its index in the list.
