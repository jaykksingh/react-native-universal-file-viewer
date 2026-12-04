import {
  getExtensionForMimeType,
  getFileExtension,
  getFileKind,
  getMimeType,
  resolveViewStrategy,
  sanitizeFileName,
} from '../fileType';

describe('getFileExtension', () => {
  it('ignores the query string of a signed link', () => {
    expect(getFileExtension('https://cdn.example.com/a/Offer.PDF?sig=abc.def&x=1')).toBe('pdf');
  });

  it('does not mistake the host name for an extension', () => {
    expect(getFileExtension('https://files.example.com/')).toBe('');
    expect(getFileExtension('https://files.example.com/view/12345')).toBe('');
  });

  it('copes with nothing', () => {
    expect(getFileExtension(undefined)).toBe('');
  });
});

describe('mime types', () => {
  it('maps both ways', () => {
    expect(getMimeType('report.xlsx')).toBe(
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    expect(getExtensionForMimeType('application/pdf; charset=binary')).toBe('pdf');
    expect(getExtensionForMimeType('image/jpeg')).toBe('jpg');
  });

  it('leaves an unknown type undefined so the OS can decide', () => {
    expect(getMimeType('archive.xyz')).toBeUndefined();
    expect(getExtensionForMimeType('application/octet-stream')).toBe('');
  });
});

describe('resolveViewStrategy', () => {
  const strategy = (extension: string, platform: string, hasPdf = true) =>
    resolveViewStrategy(getFileKind(extension), platform, hasPdf);

  it('shows images, PDFs and text in-app on both platforms', () => {
    for (const platform of ['ios', 'android']) {
      expect(strategy('png', platform)).toBe('image');
      expect(strategy('pdf', platform)).toBe('pdf');
      expect(strategy('csv', platform)).toBe('text');
    }
  });

  it('shows Office files in the web view on iOS and hands them over on Android', () => {
    for (const extension of ['doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx']) {
      expect(strategy(extension, 'ios')).toBe('webview');
      expect(strategy(extension, 'android')).toBe('external');
    }
  });

  it('falls back for PDFs when react-native-pdf is not installed', () => {
    expect(strategy('pdf', 'ios', false)).toBe('webview');
    expect(strategy('pdf', 'android', false)).toBe('external');
  });

  it('hands every other type to the default app', () => {
    for (const extension of ['mp4', 'zip', 'html', 'svg', 'odt', '']) {
      expect(strategy(extension, 'ios')).toBe('external');
      expect(strategy(extension, 'android')).toBe('external');
    }
  });
});

describe('sanitizeFileName', () => {
  it('removes path separators and traversal', () => {
    expect(sanitizeFileName('../../etc/passwd')).toBe('_._etc_passwd');
    expect(sanitizeFileName('..\\secret.txt')).toBe('_secret.txt');
    expect(sanitizeFileName('a/b/c.pdf')).not.toContain('/');
  });

  it('removes what would need escaping in a file uri', () => {
    expect(sanitizeFileName('My Offer #2 (final)?.pdf')).toBe('My_Offer__2_(final)_.pdf');
  });

  it('never returns an empty or hidden name', () => {
    expect(sanitizeFileName('')).toBe('document');
    expect(sanitizeFileName('..')).toBe('document');
    expect(sanitizeFileName('.env')).toBe('env');
  });
});
