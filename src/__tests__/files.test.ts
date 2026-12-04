import ReactNativeBlobUtil from 'react-native-blob-util';

import { clearCache, deleteTemporaryFile, prepareFile } from '../files';

jest.mock('react-native-blob-util', () => {
  const fetch = jest.fn();
  return {
    __esModule: true,
    default: {
      fetchMock: fetch,
      config: jest.fn(() => ({ fetch })),
      fs: {
        dirs: { CacheDir: '/cache' },
        mv: jest.fn(() => Promise.resolve()),
        unlink: jest.fn(() => Promise.resolve()),
      },
    },
  };
});

const blobUtil = ReactNativeBlobUtil as unknown as {
  fetchMock: jest.Mock;
  config: jest.Mock;
  fs: { mv: jest.Mock; unlink: jest.Mock };
};

const answer = (status: number, headers: Record<string, string> = {}) => {
  const task = Object.assign(Promise.resolve({ info: () => ({ status, headers }) }), {
    progress: jest.fn(),
    cancel: jest.fn(() => Promise.resolve()),
  });
  blobUtil.fetchMock.mockReturnValueOnce(task);
  return task;
};

beforeEach(() => {
  jest.clearAllMocks();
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
    expect(file.path).toMatch(/^\/cache\/universal-file-viewer\/[^/]+\/Offer_Letter\.pdf$/);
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

    expect(file.path).toMatch(/^\/cache\/universal-file-viewer\/[^/]+\/[^/]+\.pdf$/);
  });

  it('fails on a non-2xx answer and removes the error page it saved', async () => {
    answer(404, { 'Content-Type': 'text/html' });

    await expect(prepareFile('https://example.com/gone.pdf')).rejects.toMatchObject({
      code: 'DOWNLOAD_FAILED',
      status: 404,
    });
    expect(blobUtil.fs.unlink).toHaveBeenCalledWith(
      expect.stringMatching(/^\/cache\/universal-file-viewer\/[^/]+$/),
    );
    expect(blobUtil.fs.mv).not.toHaveBeenCalled();
  });

  it('reports a network failure as a download failure', async () => {
    const task = Object.assign(Promise.reject(new Error('offline')), {
      progress: jest.fn(),
      cancel: jest.fn(() => Promise.resolve()),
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
    });
    expect(blobUtil.fs.unlink).not.toHaveBeenCalled();

    await deleteTemporaryFile({
      path: '/cache/universal-file-viewer/abc-1/a.pdf',
      uri: 'file:///cache/universal-file-viewer/abc-1/a.pdf',
      fileName: 'a.pdf',
      extension: 'pdf',
      isTemporary: true,
    });
    expect(blobUtil.fs.unlink).toHaveBeenCalledWith('/cache/universal-file-viewer/abc-1');

    await clearCache();
    expect(blobUtil.fs.unlink).toHaveBeenLastCalledWith('/cache/universal-file-viewer');
  });
});
