import { NativeModules } from 'react-native';

interface NativeImageDownloader {
  downloadImage?(
    url: string,
    headers: Record<string, string> | null,
  ): Promise<string>;
}

/** 同一 URL 只下载一次；失败后移除，允许重试。 */
const inflight = new Map<string, Promise<string>>();

/**
 * 带请求头把图片下载到缓存，返回 `file://` URI。
 *
 * `<Image source={{uri, headers}}>` 在新架构（Fabric）下不会把 headers 发出去，
 * 需要 Referer / UA / Cookie 的图床会直接 403。改用原生下载可以完全控制请求头，
 * 也避免像 data URI 那样把内存放大 33%。
 */
export function downloadImageToFile(
  url: string,
  headers: Record<string, string>,
): Promise<string> {
  const module = NativeModules.WebViewRenderer as
    | NativeImageDownloader
    | undefined;
  if (!module || typeof module.downloadImage !== 'function') {
    return Promise.reject(new Error('当前环境不支持图片下载（需要 Android 原生模块）'));
  }

  const running = inflight.get(url);
  if (running) {
    return running;
  }
  const task = module
    .downloadImage(url, headers)
    .finally(() => inflight.delete(url));
  inflight.set(url, task);
  return task;
}

/**
 * 决定这张图实际渲染用什么地址。
 *
 * 优先级：本地缓存文件 > data URI 补救 > 原始地址（带请求头，可能 403，
 * 由 onError 继续走补救流程）。
 */
export function pickImageSource(
  uri: string,
  local: Record<string, string>,
  rescued: Record<string, string>,
  headers: Record<string, string>,
): { uri: string; headers?: Record<string, string> } {
  const cached = local[uri] ?? rescued[uri];
  return cached ? { uri: cached } : { uri, headers };
}
