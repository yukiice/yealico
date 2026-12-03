import { mergeCookies } from '../src/app/cookies';

describe('mergeCookies', () => {
  test('新会话的同名 Cookie 覆盖旧值，其余保留', () => {
    expect(mergeCookies('a=1; b=2', 'b=9; c=3')).toBe('a=1; b=9; c=3');
  });

  test('没有旧值时直接用新的', () => {
    expect(mergeCookies(undefined, 'a=1; b=2')).toBe('a=1; b=2');
  });

  test('新值为空时保留旧值，不会把已有登录态清掉', () => {
    expect(mergeCookies('a=1; b=2', '')).toBe('a=1; b=2');
  });

  test('忽略没有等号的脏片段与多余空格', () => {
    expect(mergeCookies('a=1', '  b=2 ;; garbage ; c=3 ')).toBe(
      'a=1; b=2; c=3',
    );
  });

  test('值里带等号也能保留', () => {
    expect(mergeCookies('', 'token=abc==')).toBe('token=abc==');
  });
});
