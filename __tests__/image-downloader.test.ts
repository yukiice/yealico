import { formatBytes, pickImageSource } from '../src/platform/imageDownloader';

describe('pickImageSource', () => {
  const headers = { Referer: 'https://example.test/comic/1.html' };

  test('有本地缓存文件时优先用它，且不再带请求头', () => {
    const source = pickImageSource(
      'https://cdn.test/1.jpg',
      { 'https://cdn.test/1.jpg': 'file:///cache/1.jpg' },
      {},
      headers,
    );
    expect(source).toEqual({ uri: 'file:///cache/1.jpg' });
  });

  test('没有本地文件时退回 data URI 补救', () => {
    const source = pickImageSource(
      'https://cdn.test/1.jpg',
      {},
      { 'https://cdn.test/1.jpg': 'data:image/webp;base64,AAA' },
      headers,
    );
    expect(source).toEqual({ uri: 'data:image/webp;base64,AAA' });
  });

  test('两者都没有时用原始地址并带上请求头', () => {
    const source = pickImageSource('https://cdn.test/1.jpg', {}, {}, headers);
    expect(source).toEqual({ uri: 'https://cdn.test/1.jpg', headers });
  });

  test('本地文件优先于补救结果', () => {
    const source = pickImageSource(
      'https://cdn.test/1.jpg',
      { 'https://cdn.test/1.jpg': 'file:///cache/1.jpg' },
      { 'https://cdn.test/1.jpg': 'data:image/webp;base64,AAA' },
      headers,
    );
    expect(source.uri).toBe('file:///cache/1.jpg');
  });
});

describe('formatBytes', () => {
  test('未读出或为空时显示 0 B', () => {
    expect(formatBytes(undefined)).toBe('0 B');
    expect(formatBytes(0)).toBe('0 B');
  });

  test('小于 1KB 按字节显示', () => {
    expect(formatBytes(999)).toBe('999 B');
  });

  test('KB 用一位小数', () => {
    expect(formatBytes(1536)).toBe('1.5 KB');
  });

  test('MB 以上取整，避免浮长串', () => {
    expect(formatBytes(5 * 1024 * 1024)).toBe('5 MB');
    expect(formatBytes(12.34 * 1024 * 1024)).toBe('12 MB');
  });
});
