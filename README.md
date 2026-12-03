# Yealico Android（RN + 按需原生）

面向 Android 的规则驱动图片 / 漫画阅读器，目标是在声明支持的功能范围内运行用户已有的 Yealico 站点规则，而不是要求用户重写扩展。

当前处于 **P6：内置站点、站内会话 Cookie、图片原生下载与站内搜索均已跑通**。Android 公开站点 List/Detail/Gallery/Search、WebView（按抓取阶段启用）、站点导入与内置预设、本地持久化、页面/列表、详情展示、连续滚动阅读器、章节连读、阅读进度恢复、站内搜索（`searchUrl` + `searchRule`）均已验证；首页 3 列封面网格 + 分类页签、详情页章节/浏览双页签、站内全屏 WebView 会话取回真实 Cookie 已完成。登录/consent 仍不承诺全部规则兼容。开发自检页与调试入口已移除，引擎回归以 `npm test` 和兼容矩阵为准。

站点导入（JSON/URL、去重、删除）已完成；二维码导入已移除——Yealico `v2:` 是 CloudKit 引用，密钥不在客户端，无法离线解码。规则明文需从客户端 Edit 或 macOS 容器 SQLite 取得，见 [QR 研究结论](docs/rules/qr-import.md)。

## 技术基线

- React Native 0.83.10 + TypeScript
- Hermes / Android，minSdk 24，compileSdk 36
- 规则解析：htmlparser2 9 + css-select 5 + domutils 3（CJS）
- 受限 JSONPath（自实现，支持路径/索引/通配，不支持过滤与递归下降）
- 自实现 URL 解析与相对路径归一化（不依赖 RN 的 `URL` polyfill）

## 环境要求

- Node.js >= 20.19（当前验证：24.20）
- JDK 17
- Android SDK 36、build-tools 36、NDK 27.1
- 已连接的 Android 真机（本仓库只用真机验收，不使用模拟器）

`android/local.properties` 需指向本机 SDK，例如：

```properties
sdk.dir=/Users/<you>/Library/Android/sdk
```

## 常用命令

```bash
npm install
npm run fixtures   # docs/rules/samples -> src/engine/fixtures.generated.ts
npm run rules:sync # artifacts/yealico-rules/site-3 -> Android 网络探针规则
npm run lint
npm run typecheck
npm test -- --runInBand
npm start          # Metro
npm run android    # 构建并安装 debug 包
npm run android:release # release：构建 → 真机安装 → 安装成功后删除 APK
npm run apk:clean  # 只清理构建目录里遗留的 APK
```

交付规则：**只用真机验收，不用模拟器**；每次安装成功后立即清掉安装包，构建目录不留 APK。多台真机同时连接时用 `npm run android:release -- --serial <序列号>` 指定目标。

首次 Gradle 构建可显式指定 JDK：

```bash
cd android
JAVA_HOME=/path/to/jdk-17 ./gradlew assembleDebug --no-daemon
```

## 开发循环

`App.tsx` 只做导航外壳，入口是站点管理；自检页与调试入口已在 `a813352` 移除。引擎回归跑 `npm test`，真实站点能力以[兼容矩阵](docs/rules/compat-matrix.md)为准，不要在 App 里重新堆调试入口。

改动 `src/engine` 后，Metro 对新增文件的监听可能滞后；请重启 Metro（`--reset-cache`），必要时执行 `adb shell pm clear com.yealico` 清除旧 bundle。

## 目录

```
android/                 Android 工程（仅 Android；未生成 ios/）
src/engine/              规则模型、RoutePlan、占位符、选择器、执行器、URL
src/platform/            RN fetch 适配器、原生 WebView renderer、探针
docs/reference/          官方规则语义提炼
docs/rules/samples/      合成 fixture（唯一来源）
docs/rules/open-questions.md  语义待确认项
docs/rules/compat-matrix.md   兼容矩阵
docs/architecture/       阶段基线与运行时记录
```

## 文档

- [开发计划](docs/DEVELOPMENT_PLAN.md)
- [计划评审](docs/DEVELOPMENT_PLAN_REVIEW.md)
- [规则语义基线](docs/reference/yealico-rule-model.md)
- [待确认项](docs/rules/open-questions.md)
- [QR 研究结论（扫码链路已移除）](docs/rules/qr-import.md)
- [mangacopy 规则适配现状](docs/rules/mangacopy-adaptation.md)
- [comicbz / M-ngabz 适配记录](docs/rules/comicbz-adaptation.md)
- [macOS 容器规则提取](docs/rules/yealico-macos-sqlite.md)
- [Yealico 导出 JSON 格式](docs/rules/yealico-export-format.md)
- [用 Yealico 客户端取规则明文](docs/rules/yealico-rule-extraction.md)
- [兼容矩阵](docs/rules/compat-matrix.md)
- [Android 构建与交付](docs/release/README.md)
- [Release 签名配置](docs/release/signing.md)
- [P1 基线与验证记录](docs/architecture/p1-baseline.md)
- [P2 Detail/Gallery 链路](docs/architecture/p2-detail-gallery.md)
- [P3 章节图库阅读器](docs/architecture/p3-reader.md)
- [P3 调试记录（调试页已移除）](docs/architecture/p3-debug.md)
- [P3 Android 验收记录](docs/architecture/p3-android-verification.md)
- [P4 站点内搜索](docs/architecture/p4-search.md)
- [P5 首页与详情页 UI 改版](docs/architecture/p5-home-detail-ui.md)

## 已知限制

- UI：站点添加/删除、站点切换、页面选择、列表、详情展示、连续滚动与双页阅读（含右到左）、章节连读、阅读进度、站内搜索已实现；首页、详情与站点面板为浅色主题，阅读器仍是深色。
- WebView 已能渲染并取 DOM，阅读器已接入单章节画廊；站点级 Cookie 支持手动粘贴、WebView 回传，以及「打开网站并同步 Cookie」的站内全屏会话（登录/过风控后自动取回并合并）。图片由原生按 URL + 请求头哈希下载到缓存后以 `file://` 渲染，失败才回退 data URI；缓存可在「我」页查看与手动清理。登录/consent 仍不承诺全部规则兼容。
- Android 真机已验证阿巴基猫公开 List/Detail、漫画柜 WebView 列表/详情/章节，以及 comicbz 列表/详情/阅读器、mangacopy 列表/详情；导入→列表→详情→章节→阅读→进度落盘→冷重启恢复链路已跑通。详见[验收记录](docs/architecture/p3-android-verification.md)与 [P5 记录](docs/architecture/p5-home-detail-ui.md)。
- 二维码导入已移除（2026-10-22）：Yealico `v2:` 是 CloudKit 引用，离线不可解码；相机扫码、QR 解析层与原生依赖均已删除，导入只保留粘贴 JSON 与规则 URL。研究结论与取明文路径见 [QR 研究结论](docs/rules/qr-import.md)。
- `+` 多 JSONPath、`$root` 完整语法、数学表达式 replacement、GBK/Big5 尚未实现或验证。
- 真实规则来自作者 `wc3818290`，用于本地回归与规则兼容性验证；仓库保留这些规则，不代表对站点内容的授权。
- 不实现访问控制绕过；规则与远程页面按不可信输入处理。

## 许可证

MIT，见 [LICENSE](LICENSE)。
