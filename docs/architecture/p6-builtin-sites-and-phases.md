# P6 内置站点与按阶段 WebView

本轮解决两个问题：站点只能靠手粘 600 多行 JSON 导入；引擎把「详情需要 JS」当成整站都需要 WebView。

## 1. 内置站点

新增 `src/app/sitePresets.ts`：一份策展清单，只决定「哪几条规则给用户一键导入」，规则正文仍以 `artifacts/yealico-rules` 为准，由 `scripts/sync-real-rules.mjs` 同步成 TS 常量。导入调用 `importRuleText(presetRuleText(preset), 'preset')`，与粘贴 JSON 完全同一条管线，因此诊断、去重（规则原文哈希）和持久化行为一致。

- 入口：「添加站点」弹层的第一个页签「内置站点」。
- 每个预设在副标题里写明已知限制，避免被理解成「完全适配」。
- 来源标记新增 `'preset'`，与 `'paste'` / `'url'` 并列；同一份规则换入口导入仍是同一 id。

`__tests__/site-presets.test.ts` 除了验证导入成功，还把 2026-11 对线上核实过的选择器写成断言（`#contList li`、`div.chapter-list ul li`、`#pageSelect option:last-child`、`#mangaBox img.mangaFile`）。规则常量由脚本重新生成，一旦 artifact 被替换，这些断言会先失败，而不是等真机白屏才发现。

## 2. 按阶段 WebView

### 问题

Yealico 的 `jsNeeded*` 标记是按阶段声明的（`jsNeededIndex` / `jsNeededDetail` / `jsNeededGallery`），但 `buildRoutePlan` 只要遇到任意一个就把 `capabilities.webview` 置真，`execute.ts` 的 `blockingDiagnostics` 又以「有没有 `NEEDS_WEBVIEW`」为准。于是「详情要 JS」的站点，静态的列表页也被塞进 WebView。

漫画柜就是典型：`flags: "jsNeededDetail"`，但首页是纯静态 HTML。实测同一份首页 HTML 走普通 fetch 抽到 0 条（被阻断），修复后抽到 172 条。

### 方案

`src/engine/phases.ts` 提供 `needsWebViewForPhase(plan, phase)`，从诊断的 `fieldPath` 反推阶段：

| 标记 | 生效阶段 |
| --- | --- |
| `jsNeededIndex` | 仅列表 |
| `jsNeededDetail` | 仅详情 |
| `jsNeededGallery` | 仅图库 |
| 其他 `jsNeeded*` | 所有阶段（保守） |

`execute.ts` 的四个入口各自带阶段：`executeList` → index、`executeDetail` → detail、`executeGallery` / `executePicturePage` → gallery。`shouldUseWebView(plan, forceWebView, phase)` 同步按阶段选择 fetcher，三个页面入口分别传 `index` / `detail` / `gallery`。站点级 `forceWebView` 开关仍然覆盖阶段判断。

### 规则侧的连带修正

分阶段后，原先靠「整站 WebView」兜住的规则必须显式声明，否则会静默退回 HTTP：

| 规则 | 原标记 | 现标记 |
| --- | --- | --- |
| 漫画柜 | `jsNeededDetail` | `jsNeededDetail,jsNeededGallery` |
| 拷贝漫画 | `jsNeededIndex,jsNeededDetail` | 追加 `jsNeededGallery` |
| Māngabz | `jsNeededDetail` | `jsNeededIndex,jsNeededDetail,jsNeededGallery` |

**旧数据的处理**：已导入的站点保存的是当时的规则原文，不可能全部重新导入。`src/app/ruleFlagOverrides.ts` 按域名维护一张「现行阶段标记」表，导入/重建规则时补齐缺失项（只增不减，不认识的域名不动）。这样站点 id（规则原文哈希）不变，已保存的阅读进度与 Cookie 也不会失联。

## 3. 漫画柜接入实证

| 环节 | 结论 |
| --- | --- |
| 首页列表 | `#contList li`、`a.bcover img`、`span.updateon` 结构未变；封面是协议相对地址 `//cf.mhgui.com`，`resolveUrl` 会补全为 https |
| 详情 | `h1`、`div.book-cover p.hcover img`、`div.chapter-list ul li`、`ul.detail-list` 均存活 |
| 章节页 | `#mangaBox` 与 `#pageSelect` 在原始 HTML 里是空壳，图片与页码由混淆 JS 注入 → 必须 WebView，且 `totalPages` / `image` 依赖注入后的节点 |
| 请求头 | 缺 `Accept-Language` 会被 nginx 直接 403；`BROWSER_HEADERS` 与原生 WebView 的 `loadUrl` 都已固定 `zh-CN` |
| UA 陷阱 | 移动端 UA 会被 301 到 `http://m.manhuagui.com`，release 构建默认禁止明文 HTTP；两条抓取路径都固定 macOS Chrome 126 才安全 |
| 网络 | 国内直连 `www.manhuagui.com:443` 超时（真机 `nc` 验证），需要代理才能拉取 |

## 5. 图片请求头与 Fabric 限制

漫画柜的图片走 `eu.hamreus.com` 签名地址，**必须带 Referer 才返回 200**，缺了直接 403。用同一签名 URL 做对照实验：

| 请求头 | 状态码 |
| --- | --- |
| 无 | 403 |
| 仅 User-Agent | 403 |
| 仅 Referer | 200 |
| UA + Referer | 200 |

问题在于 `newArchEnabled=true`（Fabric）下，`<Image>` 的 `source.headers` 不会应用到实际请求：同一 URL，`fetch` 返回 200，`<Image>` 返回 `Unexpected HTTP code 403`。诊断面板里两条记录可以直接对照。

因此阅读器的图片分两层：

1. **主路径：原生下载到 cache + `file://` 渲染**（`downloadImage` → `src/platform/imageDownloader.ts`）。请求头由原生 `HttpURLConnection` 自己设，完全绕开 Fabric 对 `source.headers` 的处理；下载结果按 URL + 请求头哈希落盘，重读同一章直接命中缓存。并发 3 张，避免一次发几十个请求。

   缓存不做自动淘汰（用户明确要求）：「我」页直接显示 `图片缓存 X MB · 清理`，点一下确认就清空（`getImageCacheSize` / `clearImageCache`）。
2. **兜底：data URI 补救**。下载失败（例如不支持原生的环境）时，仍保留「`onError` → `fetch` → data URI」这条很险路径。

这样正常章节不会再有「先 403 再补救」的往返：诊断面板里只剩 `gallery` 页面记录，没有 `图片加载失败 / 图片探测` 条目。

同时把 HTTP 状态码和原生 `onError` 文案写进诊断——`<Image>` 只给布尔结果，没有这两项无法区分 403、404 与超时。

图片请求头还会带上站点级 Cookie（`imageHeaders` 的第四个参数），照顾那些按会话而不只是 Referer 校验的图床；规则里已显式声明的 Cookie 优先，不会被覆盖。

注意图片 CDN 与主站可能不在同一条 DNS/代理链路：实测某条代理线路下 `www.manhuagui.com` 可通、`eu.hamreus.com` 却 `unknown host`，此时图片必然失败，与请求头无关。

彻底修法也可以关闭 Fabric 验证，或换用支持自定义请求头的图片组件；既然原生下载已经把请求头拿回来，这两条暂时不需要。

## 6. 站内会话与 Cookie

站点操作面板里的「打开网站并同步 Cookie」会弹一个可见的全屏 WebView（原生 Dialog）：用户在站内正常登录或过风控，点「完成」后从 `CookieManager` 读出该域名的 Cookie 并落盘。

- 只读当前站点域名的 Cookie；已有 Cookie 会先写进 WebView，重复打开是继续会话，不会清掉登录态。
- 新旧 Cookie 按名字合并（`src/app/cookies.ts`）：同名以新值为准，其余保留，避开「根路径 Cookie 覆盖全量」的问题。
- 用 Dialog 而不是往 Activity 叠 View：系统返回键会触发取消，收尾一定发生；对话框顶部留出状态栏高度，否则「完成」会被状态栏盖住。
- 已验证（PKB110，release）：会话页正常渲染漫画柜首页，点「完成」弹出「已同步 Cookie，已保存 425 个字符」。

## 7. 验证

- `npm run typecheck`、`npm run lint` 干净。
- `npm test`：34 suites / 202 tests 通过。
- 真机（PKB110，release 包，走代理）：内置站点一键添加 → 列表出封面 → 进入章节 → 阅读器连续滚动出图。
- 图片主路径：原生下载到 cache 后渲染 `file://`，诊断面板不再出现 `图片加载失败 / 图片探测` 记录。
- 返回键：详情 → 列表、阅读器 → 详情均正常回退，应用不再退出。
- 站内会话：保存的 Cookie 与旧值按名字合并后写入站点库。
- 站内搜索：关键词 `One` 返回 66 条，标题/封面/idCode 均正常（`div.book-result ul li`）。
- 回归：拷贝漫画列表在改动后仍正常渲染。

## 8. 未做

- 内置站点目前只有漫画柜一条。
- 「闪退」暂不处理（2026-11-30 确认延后）：`logcat -b crash` 无 Yealico 崩溃栈，无法定位；返回键导致的“重载”与图片 403 均已修复，若再现则按新问题重新排查。
