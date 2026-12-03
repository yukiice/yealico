import { isRetryableRenderError } from '../src/platform/webviewFetcher';

describe('isRetryableRenderError', () => {
  test('渲染超时值得重试', () => {
    expect(
      isRetryableRenderError(
        new Error('WebView render timed out after 30000ms: ...'),
      ),
    ).toBe(true);
  });

  test('渲染器忙值得重试', () => {
    expect(isRetryableRenderError(new Error('busy'))).toBe(true);
  });

  test('429 与 5xx 值得重试', () => {
    expect(isRetryableRenderError(new Error('http_429 for url'))).toBe(true);
    expect(isRetryableRenderError(new Error('http_error: HTTP 503'))).toBe(true);
  });

  test('403/404 重试也没用', () => {
    expect(isRetryableRenderError(new Error('http_403 for url'))).toBe(false);
    expect(isRetryableRenderError(new Error('http_error: HTTP 404'))).toBe(
      false,
    );
  });

  test('其他异常不重试', () => {
    expect(isRetryableRenderError(new Error('invalid rule'))).toBe(false);
    expect(isRetryableRenderError('weird')).toBe(false);
  });
});
