import React from 'react';
import { Platform } from 'react-native';
import TestRenderer, { act } from 'react-test-renderer';
import ReactNativeBlobUtil from 'react-native-blob-util';
import { viewDocument } from '@react-native-documents/viewer';

import { FileViewer } from '../FileViewer';
import { openFile } from '../openFile';

jest.mock('react-native-blob-util', () => {
  const fetch = jest.fn();
  return {
    __esModule: true,
    default: {
      fetchMock: fetch,
      config: jest.fn(() => ({ fetch })),
      fs: {
        dirs: { CacheDir: '/cache', DocumentDir: '/data/files', LibraryDir: '/Library' },
        ls: jest.fn(() => Promise.resolve([])),
        mv: jest.fn(() => Promise.resolve()),
        unlink: jest.fn(() => Promise.resolve()),
        stat: jest.fn(() => Promise.resolve({ size: 12 })),
        readFile: jest.fn(() => Promise.resolve('a,b\n1,2')),
      },
    },
  };
});
jest.mock('@react-native-documents/viewer', () => ({
  viewDocument: jest.fn(() => Promise.resolve(null)),
  errorCodes: { UNABLE_TO_OPEN_FILE_TYPE: 'UNABLE_TO_OPEN_FILE_TYPE' },
}));
jest.mock('react-native-webview', () => ({ WebView: 'WebView' }));
jest.mock('react-native-pdf', () => ({ __esModule: true, default: 'Pdf' }));

const blobUtil = ReactNativeBlobUtil as unknown as {
  fetchMock: jest.Mock;
  fs: { unlink: jest.Mock };
};
const viewDocumentMock = viewDocument as jest.Mock;

const answer = (status: number, contentType: string) => {
  blobUtil.fetchMock.mockReturnValueOnce(
    Object.assign(
      Promise.resolve({ info: () => ({ status, headers: { 'Content-Type': contentType } }) }),
      { progress: jest.fn(), cancel: jest.fn() },
    ),
  );
};

const setPlatform = (os: 'ios' | 'android') => {
  Object.defineProperty(Platform, 'OS', { configurable: true, get: () => os });
};

const render = async (element: React.ReactElement) => {
  let renderer!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(element);
  });
  return renderer;
};

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

beforeEach(() => {
  jest.clearAllMocks();
  setPlatform('ios');
});

describe('FileViewer', () => {
  it('shows a PDF with the PDF renderer from the downloaded copy', async () => {
    answer(200, 'application/pdf');
    const onLoad = jest.fn();

    const renderer = await render(
      <FileViewer source="https://example.com/a.pdf?sig=1" onLoad={onLoad} />,
    );

    const pdf = renderer.root.findByType('Pdf' as never);
    expect(pdf.props.source.uri).toMatch(/^file:\/\/\/cache\/universal-file-viewer\/.+\/a\.pdf$/);
    expect(pdf.props.trustAllCerts).toBe(false);
    expect(onLoad).toHaveBeenCalledWith(expect.objectContaining({ extension: 'pdf' }), 'pdf');
    expect(viewDocumentMock).not.toHaveBeenCalled();
  });

  it('shows a Word file in the web view on iOS, restricted to local content', async () => {
    answer(200, DOCX);

    const renderer = await render(<FileViewer source="https://example.com/dl?id=1" fileName="Offer" />);

    const webView = renderer.root.findByType('WebView' as never);
    expect(webView.props.source.uri).toMatch(/\/Offer\.docx$/);
    expect(webView.props.originWhitelist).toEqual(['file://*']);
    expect(webView.props.onShouldStartLoadWithRequest({ url: 'https://evil.example.com' })).toBe(false);
    expect(webView.props.onShouldStartLoadWithRequest({ url: webView.props.source.uri })).toBe(true);
    expect(viewDocumentMock).not.toHaveBeenCalled();
  });

  it('hands a Word file to the default app on Android and keeps the file for it', async () => {
    setPlatform('android');
    answer(200, DOCX);

    const renderer = await render(<FileViewer source="https://example.com/dl?id=1" fileName="Offer" />);

    expect(viewDocumentMock).toHaveBeenCalledTimes(1);
    expect(viewDocumentMock).toHaveBeenCalledWith(
      expect.objectContaining({ uri: expect.stringMatching(/\/Offer\.docx$/), mimeType: DOCX }),
    );
    expect(renderer.root.findAllByType('WebView' as never)).toHaveLength(0);
    expect(JSON.stringify(renderer.toJSON())).toContain('Open in another app');

    await act(async () => {
      renderer.unmount();
    });
    expect(blobUtil.fs.unlink).not.toHaveBeenCalled();
  });

  it('waits for the button when auto-open is off', async () => {
    setPlatform('android');
    answer(200, DOCX);

    const renderer = await render(
      <FileViewer source="https://example.com/a.docx" autoOpenExternally={false} />,
    );
    expect(viewDocumentMock).not.toHaveBeenCalled();

    await act(async () => {
      renderer.root.findByProps({ accessibilityRole: 'button' }).props.onPress();
    });
    expect(viewDocumentMock).toHaveBeenCalledTimes(1);
  });

  it('says so when no app can open the file, and reports it', async () => {
    setPlatform('android');
    answer(200, DOCX);
    viewDocumentMock.mockRejectedValueOnce(
      Object.assign(new Error('no activity'), { code: 'UNABLE_TO_OPEN_FILE_TYPE' }),
    );
    const onError = jest.fn();

    const renderer = await render(
      <FileViewer
        source="https://example.com/a.docx"
        onError={onError}
        labels={{ noApp: 'Install Word first' }}
      />,
    );

    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ code: 'NO_APP_AVAILABLE' }));
    expect(JSON.stringify(renderer.toJSON())).toContain('Install Word first');
  });

  it('shows text files in-app on Android', async () => {
    setPlatform('android');
    answer(200, 'text/csv');

    const renderer = await render(<FileViewer source="https://example.com/export" />);

    expect(JSON.stringify(renderer.toJSON())).toContain('a,b\\n1,2');
    expect(viewDocumentMock).not.toHaveBeenCalled();
  });

  it('shows a retry for a failed download and deletes the temp file on unmount', async () => {
    answer(500, 'text/html');
    const onError = jest.fn();

    const renderer = await render(<FileViewer source="https://example.com/a.pdf" onError={onError} />);
    expect(onError).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'DOWNLOAD_FAILED', status: 500 }),
    );
    blobUtil.fs.unlink.mockClear();

    answer(200, 'application/pdf');
    await act(async () => {
      renderer.root.findByProps({ accessibilityRole: 'button' }).props.onPress();
    });
    expect(renderer.root.findAllByType('Pdf' as never)).toHaveLength(1);

    await act(async () => {
      renderer.unmount();
    });
    expect(blobUtil.fs.unlink).toHaveBeenCalledWith(
      expect.stringMatching(/^\/cache\/universal-file-viewer\/[^/]+$/),
    );
  });
});

describe('openFile', () => {
  it('downloads, then opens in the default app', async () => {
    answer(200, 'video/mp4');

    const file = await openFile('https://example.com/clip', { title: 'Clip' });

    expect(file.extension).toBe('mp4');
    expect(viewDocumentMock).toHaveBeenCalledWith({
      uri: file.uri,
      mimeType: 'video/mp4',
      headerTitle: 'Clip',
    });
  });

  it('turns any other opener failure into OPEN_FAILED', async () => {
    viewDocumentMock.mockRejectedValueOnce(new Error('boom'));

    await expect(openFile('/local/a.pdf')).rejects.toMatchObject({
      code: 'OPEN_FAILED',
      message: 'boom',
    });
  });
});
