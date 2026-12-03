import React, { useEffect, useState } from 'react';
import { Image } from 'react-native';
import type { ImageProps, ImageStyle, StyleProp } from 'react-native';

import { downloadImageToFile } from '../platform/imageDownloader';

/**
 * 封面/缩略图统一走原生下载，再以 `file://` 渲染。
 *
 * `<Image source={{uri, headers}}>` 在新架构下不会把请求头发出去，需要
 * Referer/UA/Cookie 的图床（如拷贝漫画）会直接 403，表现成一块空白。
 * 原生下载复用阅读器那套缓存，失败时退回原地址，由图片组件自己重试。
 */
export function CachedImage({
  uri,
  headers,
  style,
  resizeMode,
}: {
  uri: string;
  headers: Record<string, string>;
  style?: StyleProp<ImageStyle>;
  resizeMode?: ImageProps['resizeMode'];
}): React.JSX.Element {
  const [local, setLocal] = useState<string>();

  useEffect(() => {
    let active = true;
    setLocal(undefined);
    downloadImageToFile(uri, headers)
      .then(file => {
        if (active) {
          setLocal(file);
        }
      })
      .catch(() => {
        // 下载失败保持空态：交给 Image 用原地址重试不会带上请求头，但至少
        // 同域图床仍可能成功；真要排查可看诊断面板的站点记录。
      });
    return () => {
      active = false;
    };
  }, [headers, uri]);

  return (
    <Image
      source={local ? { uri: local } : { uri }}
      style={style}
      resizeMode={resizeMode}
    />
  );
}
