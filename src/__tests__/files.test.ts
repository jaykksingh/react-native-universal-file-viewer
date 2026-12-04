import { Platform } from 'react-native';
import ReactNativeBlobUtil from 'react-native-blob-util';

import {
  clearCache,
  clearOfflineFiles,
  deleteTemporaryFile,
  getOfflineFile,
  prepareFile,
  removeOfflineFile,
  toShareableFile,
} from '../files';

jest.mock('react-native-blob-util', () => {
  const fetch = jest.fn();
  return {
    __esModule: true,
    default: {
      fetchMock: fetch,
      config: jest.fn(() => ({ fetch })),
      fs: {
        dirs: { CacheDir: '/data/app/cache', DocumentDir: '/data/app/files', LibraryDir: '/ios/Library' },
        mv: jest.fn(() => Promise.resolve()),
        unlink: jest.fn(() => Promise.resolve()),
        mkdir: jest.fn(() => Promise.resolve()),
        writeFile: jest.fn(),
        readFile: jest.fn(),
        exists: jest.fn(),
        ls: jest.fn(() => Promise.resolve([])),
        cp: jest.fn(() => Promise.resolve()),
      },
      ios: { excludeFromBackupKey: jest.fn(() => Promise.resolve()) },
    },
  };
});

const blobUtil = ReactNativeBlobUtil as unknown as {
  fetchMock: jest.Mock;
  config: jest.Mock;
  fs: {
    mv: jest.Mock;
    unlink: jest.Mock;
    mkdir: jest.Mock;
    writeFile: jest.Mock;
    readFile: jest.Mock;
    exists: jest.Mock;
    ls: jest.Mock;
    cp: jest.Mock;
  };
  ios: { excludeFromBackupKey: jest.Mock };
};

const setPlatform = (os: 'ios' | 'android') => {
  Object.defineProperty(Platform, 'OS', { configurable: true, get: () => os });
};

// A stand-in for the disk, so what one call saves the next one can find.
const disk = new Map<string, string>();

const offline = () => {
  const task = Object.assign(Promise.reject(new Error('The Internet connection appears to be offline')), {
    progress: jest.fn(),
    cancel: jest.fn(),
  });
  blobUtil.fetchMock.mockReturnValueOnce(task);
};

const answer = (status: number, headers: Record<string, string> = {}) => {
  const task = Object.assign(Promise.resolve({ info: () => ({ status, headers }) }), {
    progress: jest.fn(),
    cancel: jest.fn(),
  });
  blobUtil.fetchMock.mockReturnValueOnce(task);
  return task;
};

beforeEach(() => {
  jest.clearAllMocks();
  disk.clear();
  setPlatform('android');
  blobUtil.fs.writeFile.mockImplementation((path: string, content: string) => {
    disk.set(path, content);
    return Promise.resolve();
  });
  blobUtil.fs.readFile.mockImplementation((path: string) =>
    disk.has(path) ? Promise.resolve(disk.get(path)) : Promise.reject(new Error('ENOENT')),
  );
  blobUtil.fs.exists.mockImplementation(() => Promise.resolve(true));
});

describe('prepareFile with a remote link', () => {
  it('refuses anything that is not https', async () => {
    await expect(prepareFile('http://example.com/a.pdf')).rejects.toMatchObject({
      code: 'INVALID_SOURCE',
    });
    await expect(prepareFile('javascript:alert(1)')).rejects.toMatchObject({
      code: 'INVALID_SOURCE',
    });
    await expect(prepareFile({ uri: '' })).rejects.toMatchObject({ code: 'INVALID_SOURCE' });
    expect(blobUtil.fetchMock).not.toHaveBeenCalled();
  });

  it('downloads into the cache folder and sends the headers', async () => {
    answer(200, { 'Content-Type': 'application/pdf' });
    const headers = { Authorization: 'Bearer token' };

    const file = await prepareFile(
      { uri: 'https://example.com/docs/Offer%20Letter.pdf?sig=1', headers },
      {},
    );

    expect(blobUtil.fetchMock).toHaveBeenCalledWith(
      'GET',
      'https://example.com/docs/Offer%20Letter.pdf?sig=1',
      headers,
    );
    expect(file.path).toMatch(/^\/data\/app\/cache\/universal-file-viewer\/[^/]+\/Offer_Letter\.pdf$/);
    expect(file.uri).toBe(`file://${file.path}`);
    expect(file).toMatchObject({
      fileName: 'Offer Letter.pdf',
      extension: 'pdf',
      mimeType: 'application/pdf',
      isTemporary: true,
    });
  });

  it('takes the type from the server when the link and the title do not say', async () => {
    answer(200, {
      'content-type':
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document; charset=utf-8',
    });

    const file = await prepareFile('https://dms.example.com/download.aspx?id=42', {
      fileName: 'Leave document v1.2',
    });

    expect(file.extension).toBe('docx');
    expect(file.path).toMatch(/\/Leave_document_v1\.2\.docx$/);
    expect(file.fileName).toBe('Leave document v1.2');
  });

  it('takes the name from Content-Disposition when there is no other', async () => {
    answer(200, {
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': 'attachment; filename="payslip.xlsx"',
    });

    const file = await prepareFile('https://example.com/files/9f3a');

    expect(file.extension).toBe('xlsx');
    expect(file.fileName).toBe('payslip.xlsx');
  });

  it('keeps a traversal attempt in the name inside its own folder', async () => {
    answer(200, { 'Content-Type': 'application/pdf' });

    const file = await prepareFile('https://example.com/a', { fileName: '../../shared_prefs/x.pdf' });

    expect(file.path).toMatch(/^\/data\/app\/cache\/universal-file-viewer\/[^/]+\/[^/]+\.pdf$/);
  });

  it('fails on a non-2xx answer and removes the error page it saved', async () => {
    answer(404, { 'Content-Type': 'text/html' });

    await expect(prepareFile('https://example.com/gone.pdf')).rejects.toMatchObject({
      code: 'DOWNLOAD_FAILED',
      status: 404,
    });
    expect(blobUtil.fs.unlink).toHaveBeenCalledWith(
      expect.stringMatching(/^\/data\/app\/cache\/universal-file-viewer\/[^/]+$/),
    );
    expect(blobUtil.fs.mv).not.toHaveBeenCalled();
  });

  it('reports a network failure as a download failure', async () => {
    const task = Object.assign(Promise.reject(new Error('offline')), {
      progress: jest.fn(),
      cancel: jest.fn(),
    });
    blobUtil.fetchMock.mockReturnValueOnce(task);

    await expect(prepareFile('https://example.com/a.pdf')).rejects.toMatchObject({
      code: 'DOWNLOAD_FAILED',
      message: 'offline',
    });
  });

  it('cancels the download when the signal aborts', async () => {
    const controller = new AbortController();
    const task = answer(200, { 'Content-Type': 'application/pdf' });

    const pending = prepareFile('https://example.com/a.pdf', { signal: controller.signal });
    controller.abort();
    await pending;

    expect(task.cancel).toHaveBeenCalled();
  });
});

describe('prepareFile with a local file', () => {
  it('describes it without downloading', async () => {
    const file = await prepareFile('/data/user/0/app/files/My Scan.jpg');

    expect(blobUtil.fetchMock).not.toHaveBeenCalled();
    expect(file).toEqual({
      path: '/data/user/0/app/files/My Scan.jpg',
      uri: 'file:///data/user/0/app/files/My%20Scan.jpg',
      fileName: 'My Scan.jpg',
      extension: 'jpg',
      mimeType: 'image/jpeg',
      isTemporary: false,
      isSavedCopy: false,
    });
  });

  it('keeps a content uri as it is and takes the type from the options', async () => {
    const uri = 'content://com.android.providers.media.documents/document/123';
    const file = await prepareFile(uri, { fileName: 'Résumé.docx' });

    expect(file).toMatchObject({ path: uri, uri, extension: 'docx', isTemporary: false });
  });
});

describe('cleaning up', () => {
  it('removes only what this package downloaded', async () => {
    await deleteTemporaryFile({
      path: '/somewhere/else/a.pdf',
      uri: 'file:///somewhere/else/a.pdf',
      fileName: 'a.pdf',
      extension: 'pdf',
      isTemporary: false,
      isSavedCopy: false,
    });
    expect(blobUtil.fs.unlink).not.toHaveBeenCalled();

    await deleteTemporaryFile({
      path: '/data/app/cache/universal-file-viewer/abc-1/a.pdf',
      uri: 'file:///data/app/cache/universal-file-viewer/abc-1/a.pdf',
      fileName: 'a.pdf',
      extension: 'pdf',
      isTemporary: true,
      isSavedCopy: false,
    });
    expect(blobUtil.fs.unlink).toHaveBeenCalledWith('/data/app/cache/universal-file-viewer/abc-1');

    await clearCache();
    expect(blobUtil.fs.unlink).toHaveBeenLastCalledWith('/data/app/cache/universal-file-viewer');
  });
});

describe('offline copies', () => {
  const link = 'https://example.com/docs/policy.pdf';

  it('keeps a copy outside the cache folder and serves it when the server cannot be reached', async () => {
    answer(200, { 'Content-Type': 'application/pdf' });
    const fresh = await prepareFile(link, { offline: true });

    expect(fresh.path).toMatch(/^\/data\/app\/no_backup\/universal-file-viewer-offline\/[0-9a-f]+\/policy\.pdf$/);
    expect(fresh).toMatchObject({ isTemporary: false, isSavedCopy: false });
    expect(blobUtil.fs.mv).toHaveBeenLastCalledWith(
      expect.stringMatching(/^\/data\/app\/cache\/universal-file-viewer\/[^/]+\/policy\.pdf$/),
      fresh.path,
    );

    offline();
    const saved = await prepareFile(link, { offline: true });

    expect(saved).toMatchObject({
      path: fresh.path,
      fileName: 'policy.pdf',
      extension: 'pdf',
      mimeType: 'application/pdf',
      isTemporary: false,
      isSavedCopy: true,
    });
  });

  it('fails as before when offline and nothing was saved', async () => {
    offline();
    await expect(prepareFile(link, { offline: true })).rejects.toMatchObject({
      code: 'DOWNLOAD_FAILED',
    });
  });

  it('does not show the saved copy when the server says the document is gone', async () => {
    answer(200, { 'Content-Type': 'application/pdf' });
    await prepareFile(link, { offline: true });

    answer(404, { 'Content-Type': 'text/html' });
    await expect(prepareFile(link, { offline: true })).rejects.toMatchObject({ status: 404 });
  });

  it('finds the copy by key when a signed link changes between visits', async () => {
    answer(200, { 'Content-Type': 'application/pdf' });
    await prepareFile('https://dms.example.com/view?id=7&sig=AAA', {
      fileName: 'Payslip',
      offline: { key: 'payslip-7' },
    });

    offline();
    const saved = await prepareFile('https://dms.example.com/view?id=7&sig=BBB', {
      offline: { key: 'payslip-7' },
    });

    expect(saved).toMatchObject({ fileName: 'Payslip', extension: 'pdf', isSavedCopy: true });
  });

  it('skips the network entirely when the saved copy is preferred', async () => {
    answer(200, { 'Content-Type': 'application/pdf' });
    await prepareFile(link, { offline: { prefer: 'saved' } });
    expect(blobUtil.fetchMock).toHaveBeenCalledTimes(1);

    const saved = await prepareFile(link, { offline: { prefer: 'saved' } });

    expect(blobUtil.fetchMock).toHaveBeenCalledTimes(1);
    expect(saved.isSavedCopy).toBe(true);
  });

  it('reports no copy when the file itself has gone missing', async () => {
    answer(200, { 'Content-Type': 'application/pdf' });
    await prepareFile(link, { offline: true });
    blobUtil.fs.exists.mockImplementation(() => Promise.resolve(false));

    expect(await getOfflineFile(link)).toBeNull();
    expect(await getOfflineFile('never-saved')).toBeNull();
  });

  it('removes one copy or all of them', async () => {
    await removeOfflineFile(link);
    expect(blobUtil.fs.unlink).toHaveBeenLastCalledWith(
      expect.stringMatching(/^\/data\/app\/no_backup\/universal-file-viewer-offline\/[0-9a-f]+$/),
    );

    await clearOfflineFiles();
    expect(blobUtil.fs.unlink).toHaveBeenLastCalledWith('/data/app/no_backup/universal-file-viewer-offline');
  });
});

describe('a download that never answers', () => {
  const hang = () => {
    let fail: (error: Error) => void = () => undefined;
    const task = Object.assign(
      new Promise((_resolve, reject) => {
        fail = reject;
      }),
      { progress: jest.fn(), cancel: jest.fn(() => fail(new Error('canceled'))) },
    );
    blobUtil.fetchMock.mockReturnValueOnce(task);
    return task;
  };

  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('is given up after 30 seconds', async () => {
    const task = hang();
    const pending = prepareFile('https://example.com/a.pdf');
    const outcome = expect(pending).rejects.toMatchObject({
      code: 'DOWNLOAD_FAILED',
      message: 'The server did not answer in time',
    });

    await jest.advanceTimersByTimeAsync(29000);
    expect(task.cancel).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(1000);
    await outcome;
  });

  it('gives way to the saved copy after 10 seconds', async () => {
    answer(200, { 'Content-Type': 'application/pdf' });
    await prepareFile('https://example.com/a.pdf', { offline: true });

    hang();
    const pending = prepareFile('https://example.com/a.pdf', { offline: true });
    await jest.advanceTimersByTimeAsync(10000);

    expect((await pending).isSavedCopy).toBe(true);
  });

  it('keeps waiting while data is still arriving', async () => {
    const task = hang();
    const pending = prepareFile('https://example.com/big.pdf');
    pending.catch(() => undefined);
    const onData = task.progress.mock.calls[0][0];

    await jest.advanceTimersByTimeAsync(25000);
    onData(10, 100);
    await jest.advanceTimersByTimeAsync(25000);

    expect(task.cancel).not.toHaveBeenCalled();
  });
});

describe('where offline copies are kept', () => {
  const link = 'https://example.com/docs/policy.pdf';

  it('uses a folder under Library on iOS and marks it as excluded from backups', async () => {
    setPlatform('ios');
    answer(200, { 'Content-Type': 'application/pdf' });

    const file = await prepareFile(link, { offline: true });

    expect(file.path).toMatch(/^\/ios\/Library\/universal-file-viewer-offline\//);
    expect(blobUtil.ios.excludeFromBackupKey).toHaveBeenCalledWith(
      '/ios/Library/universal-file-viewer-offline',
    );
  });

  it('copies an offline file into the cache before another Android app is given it', async () => {
    answer(200, { 'Content-Type': 'application/pdf' });
    const saved = await prepareFile(link, { offline: true });

    const shared = await toShareableFile(saved);

    expect(shared.path).toMatch(/^\/data\/app\/cache\/universal-file-viewer\/[^/]+\/policy\.pdf$/);
    expect(blobUtil.fs.cp).toHaveBeenCalledWith(saved.path, shared.path);
    expect(shared.isTemporary).toBe(true);
  });

  it('shares any other file as it is', async () => {
    answer(200, { 'Content-Type': 'application/pdf' });
    const plain = await prepareFile(link);

    expect(await toShareableFile(plain)).toBe(plain);
    expect(blobUtil.fs.cp).not.toHaveBeenCalled();
  });
});

describe('downloads left behind by an earlier run', () => {
  it('are removed once they are a day old, and only then', async () => {
    const now = Date.now();
    const old = `${(now - 25 * 60 * 60 * 1000).toString(36)}-1`;
    const recent = `${(now - 60 * 1000).toString(36)}-2`;
    let sweep: (typeof import('../files'))['prepareFile'] = prepareFile;
    jest.isolateModules(() => {
      sweep = require('../files').prepareFile;
    });
    blobUtil.fs.ls.mockResolvedValueOnce([old, recent, 'not-a-download']);
    answer(200, { 'Content-Type': 'application/pdf' });

    await sweep('https://example.com/a.pdf');
    await Promise.resolve();

    expect(blobUtil.fs.unlink).toHaveBeenCalledWith(`/data/app/cache/universal-file-viewer/${old}`);
    expect(blobUtil.fs.unlink).not.toHaveBeenCalledWith(
      `/data/app/cache/universal-file-viewer/${recent}`,
    );
  });
});
