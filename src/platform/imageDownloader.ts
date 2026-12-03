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

interface NativeImageCache {
  getImageCacheSize?(): Promise<number>;
  clearImageCache?(): Promise<number>;
}

function cacheModule(): NativeImageCache | undefined {
  return NativeModules.WebViewRenderer as NativeImageCache | undefined;
}

/** 图片缓存占用字节数；拿不到时返回 undefined，由界面显示“未知”。 */
export async function getImageCacheSize(): Promise<number | undefined> {
  const module = cacheModule();
  if (!module?.getImageCacheSize) {
    return undefined;
  }
  return module.getImageCacheSize();
}

/** 清空图片缓存，返回释放的字节数。 */
export async function clearImageCache(): Promise<number> {
  const module = cacheModule();
  if (!module?.clearImageCache) {
    return 0;
  }
  return module.clearImageCache();
}

/** 把字节数格式化成人类可读的大小。 */
export function formatBytes(bytes: number | undefined): string {
  if (bytes === undefined || !Number.isFinite(bytes) || bytes <= 0) {
    return '0 B';
  }
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const shown =
    unit === 0 || value >= 10
      ? String(Math.round(value))
      : value.toFixed(1).replace(/\.0$/, '');
  return `${shown} ${units[unit]}`;
}
