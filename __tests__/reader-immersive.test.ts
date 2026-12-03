import {
  CHROME_AUTO_HIDE_MS,
  estimateOffset,
  imageHeaders,
  isTapGesture,
  needsLoginForImages,
  preloadWindow,
  resolveReaderTap,
  TAP_MAX_MS,
  TAP_SLOP,
} from '../src/app/ReaderScreen';
import type { RuleDocument } from '../src/engine';

describe('imageHeaders', () => {
  const rule = { headers: {} } as unknown as RuleDocument;

  test('带上站点 Cookie，供按会话校验的图床使用', () => {
    const headers = imageHeaders(
      rule,
      'www.manhuagui.com',
      'https://www.manhuagui.com/comic/1/2.html#p=1',
      'sid=abc; token=1',
    );
    expect(headers.Cookie).toBe('sid=abc; token=1');
    expect(headers.Referer).toBe('https://www.manhuagui.com/comic/1/2.html');
  });

  test('没有 Cookie 时不添加该头', () => {
    const headers = imageHeaders(rule, 'example.test');
    expect(headers.Cookie).toBeUndefined();
  });

  test('规则显式给了 Cookie 时不被站点 Cookie 覆盖', () => {
    const withCookie = {
      headers: { cookie: 'explicit=1' },
    } as unknown as RuleDocument;
    const headers = imageHeaders(withCookie, 'example.test', undefined, 'sid=abc');
    expect(headers.cookie).toBe('explicit=1');
    expect(headers.Cookie).toBeUndefined();
  });
});

describe('needsLoginForImages', () => {
  test('拷贝漫画未登录拿不到图片', () => {
    expect(needsLoginForImages('mangacopy.com')).toBe(true);
    expect(needsLoginForImages('www.mangacopy.com')).toBe(true);
  });

  test('其他站点不提示', () => {
    expect(needsLoginForImages('www.manhuagui.com')).toBe(false);
  });

  test('后缀相似的域名不算命中', () => {
    expect(needsLoginForImages('notmangacopy.com')).toBe(false);
  });
});

describe('isTapGesture', () => {
  const at = (x: number, y: number, ms = 0) => ({ x, y, at: 1_000 + ms });

  it('竖直滑动不算点击', () => {
    // 这正是“上下滑被当成点击，于是在末页直接跳到下一章”的回归用例。
    expect(isTapGesture(at(200, 300), at(200, 700, 120))).toBe(false);
  });

  it('水平滑动也不算点击', () => {
    expect(isTapGesture(at(100, 400), at(400, 400, 150))).toBe(false);
  });

  it('手指轻微抖动仍算点击', () => {
    expect(isTapGesture(at(200, 400), at(206, 405, 180))).toBe(true);
  });

  it('原地长按不算点击', () => {
    expect(isTapGesture(at(200, 400), at(200, 400, TAP_MAX_MS + 100))).toBe(
      false,
    );
  });

  it('位移刚好在阀值内仍算点击', () => {
    expect(isTapGesture(at(200, 400), at(200 + TAP_SLOP, 400, 100))).toBe(true);
  });
});

describe('resolveReaderTap', () => {
  const width = 400;

  it('左侧 30% 翻上一页', () => {
    expect(resolveReaderTap(0, width)).toBe('prev');
    expect(resolveReaderTap(119, width)).toBe('prev');
  });

  it('右侧 30% 翻下一页', () => {
    expect(resolveReaderTap(281, width)).toBe('next');
    expect(resolveReaderTap(400, width)).toBe('next');
  });

  it('中间区域切换工具栏', () => {
    expect(resolveReaderTap(120, width)).toBe('toggle');
    expect(resolveReaderTap(200, width)).toBe('toggle');
    expect(resolveReaderTap(280, width)).toBe('toggle');
  });

  it('宽度未知或非法坐标时不翻页', () => {
    expect(resolveReaderTap(10, 0)).toBe('toggle');
    expect(resolveReaderTap(Number.NaN, width)).toBe('toggle');
  });

  it('自动隐藏时长是正数', () => {
    expect(CHROME_AUTO_HIDE_MS).toBeGreaterThan(0);
  });
});

describe('preloadWindow', () => {
  const images = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];

  it('包含当前页与前后窗口', () => {
    expect(preloadWindow(images, 3, 2, 1)).toEqual(['c', 'd', 'e', 'f']);
  });

  it('窗口越界时自动收缩', () => {
    expect(preloadWindow(images, 0, 2, 2)).toEqual(['a', 'b', 'c']);
    expect(preloadWindow(images, 6, 2, 1)).toEqual(['f', 'g']);
  });

  it('空列表返回空', () => {
    expect(preloadWindow([], 0)).toEqual([]);
  });
});

describe('estimateOffset', () => {
  it('已知块用真实高度，未知块用默认比例估算', () => {
    const blocks = [{ height: 1000 }, undefined, { height: 500 }];
    // 1000 + 400/0.7 + 500 ≈ 2071
    expect(Math.round(estimateOffset(3, blocks, 400))).toBe(2071);
  });

  it('目标为 0 时偏移为 0', () => {
    expect(estimateOffset(0, [], 400)).toBe(0);
  });
});
