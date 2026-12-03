import { needsWebViewForPhase } from '../src/engine';
import { importRuleText } from '../src/app/ruleImport';
import { upgradePhaseFlags } from '../src/app/ruleFlagOverrides';

const SITE = (domain: string, flags: string): string =>
  JSON.stringify({
    meta: { sitePk: 1, name: '测试站', domain, flags },
    urls: {
      index: 'https://{domain:}/list/{page:1}.html',
      detail: 'https://{domain:}/comic/{idCode:}/',
    },
    pages: [],
    namedRules: {},
    rules: {
      index: { item: { selector: 'li' } },
      detail: { title: { selector: 'h1' } },
      gallery: { image: { selector: 'img' } },
    },
  });

describe('upgradePhaseFlags', () => {
  test('补齐缺失的阶段标记，保留已有标记顺序', () => {
    expect(upgradePhaseFlags('comicbz.com', 'jsNeededDetail')).toBe(
      'jsNeededDetail,jsNeededIndex,jsNeededGallery',
    );
  });

  test('已经齐全时原样返回，不重复追加', () => {
    const flags = 'jsNeededIndex,jsNeededDetail,jsNeededGallery';
    expect(upgradePhaseFlags('comicbz.com', flags)).toBe(flags);
  });

  test('未知域名不动', () => {
    expect(upgradePhaseFlags('example.test', 'jsNeededDetail')).toBe(
      'jsNeededDetail',
    );
  });

  test('原本没有 flags 的已知域名会补全', () => {
    expect(upgradePhaseFlags('mangacopy.com', undefined)).toBe(
      'jsNeededIndex,jsNeededDetail,jsNeededGallery',
    );
  });
});

describe('导入时按域名升级标记', () => {
  test('旧版 comicbz 规则（只有 jsNeededDetail）导入后列表/图库都要 WebView', () => {
    const site = importRuleText(SITE('comicbz.com', 'jsNeededDetail'), 'paste')
      .site!;
    expect(needsWebViewForPhase(site.plan, 'index')).toBe(true);
    expect(needsWebViewForPhase(site.plan, 'detail')).toBe(true);
    expect(needsWebViewForPhase(site.plan, 'gallery')).toBe(true);
  });

  test('漫画柜旧规则只补图库，列表仍是静态 HTTP', () => {
    const site = importRuleText(
      SITE('www.manhuagui.com', 'jsNeededDetail'),
      'paste',
    ).site!;
    expect(needsWebViewForPhase(site.plan, 'index')).toBe(false);
    expect(needsWebViewForPhase(site.plan, 'detail')).toBe(true);
    expect(needsWebViewForPhase(site.plan, 'gallery')).toBe(true);
  });

  test('未知域名保持原行为，不被强行加标记', () => {
    const site = importRuleText(SITE('example.test', 'jsNeededDetail'), 'paste')
      .site!;
    expect(needsWebViewForPhase(site.plan, 'index')).toBe(false);
    expect(needsWebViewForPhase(site.plan, 'gallery')).toBe(false);
  });
});
