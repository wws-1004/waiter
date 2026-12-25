<div align="center">
  <img src="apps/web/public/waiter.svg" width="68" alt="Waiter">
  <h1>Waiter</h1>
  <p>按项目整理 AI 对话，把代码、设计稿和文档放进同一个工作台。</p>
  <p><a href="https://github.com/wws-1004/waiter/releases/latest/download/Waiter-macOS-arm64.zip"><strong>下载 macOS 版</strong></a>　·　<a href="https://github.com/wws-1004/waiter/releases/latest/download/Waiter-Windows-x64-Setup.exe"><strong>下载 Windows 版</strong></a>　·　<a href="https://github.com/wws-1004/waiter/releases/latest">所有版本与校验值</a></p>
</div>

![Waiter 工作台](docs/landing.png)

**项目和聊天放在一起。** 打开一个目录，就能在它下面新建任务、翻看历史，或从聊天里定位相关文件。

**先读懂代码，再决定怎么改。** 用只读分析梳理陌生项目，或允许自动阅读，保留对命令和写入的逐次确认。

**一台电脑就能运行。** 可选本地模型或在线接口，支持从 Figma、文档和手绘草图引入上下文。手机配对后可以查看进度和传回草稿。

## 安装

| 平台 | 下载 | 如何打开 |
| --- | --- | --- |
| macOS 13+ · Apple Silicon | [Waiter-macOS-arm64.zip](https://github.com/wws-1004/waiter/releases/latest/download/Waiter-macOS-arm64.zip) | 解压后把 Waiter.app 移到「应用程序」 |
| Windows x64 | [Waiter-Windows-x64-Setup.exe](https://github.com/wws-1004/waiter/releases/latest/download/Waiter-Windows-x64-Setup.exe) | 运行安装程序，按向导完成安装 |
| Web | [下载源码](https://github.com/wws-1004/waiter/archive/refs/heads/main.zip) | 按下方「从源码运行」启动本地服务 |
| Android · ARM64 | [下载调试 APK](https://github.com/wws-1004/waiter/releases/latest/download/Waiter-android-arm64-debug.apk) | 安装测试版，输入电脑端显示的配对地址。也可直接使用浏览器 |
| 手机浏览器 | 免安装 | 在电脑端打开一条聊天，点击右上角的「手机查看」 |
| iOS 模拟器 · ARM64 | [模拟器测试包](https://github.com/wws-1004/waiter/releases/latest/download/Waiter-iOS-Simulator-arm64.zip) | 解压后拖入运行中的 Xcode 模拟器。iPhone 真机请使用浏览器配对 |

当前为预览版。桌面应用内置 Node.js，无需单独安装 Node 或购买云服务器。macOS 包采用本地签名，未公证。Windows 安装程序未做商业签名。请从本仓库的 [Releases](https://github.com/wws-1004/waiter/releases) 下载，使用 [SHA256SUMS](https://github.com/wws-1004/waiter/releases/latest/download/SHA256SUMS) 核对文件。

## 第一次使用

1. **试一次离线任务。** 打开 `waiter-demo`，选择「本地演示」，点击「分析项目」并发送。示例会实际调用 OpenCode 读取 README，回复由预设脚本生成，无须 API Key。
2. **连接自己的模型。** 点击「模型连接 → 添加模型」。如果已经用 Ollama 运行了支持工具调用的本地模型，点「检测本机模型」后保存。也可配置 DeepSeek、OpenAI 或其他兼容流式 Chat Completions 的服务。接口地址填写到 `/v1` 等基础路径，模型 ID 使用服务商实际提供的名称。
3. **打开项目。** 从左栏「项目」旁的文件夹按钮选择可信目录。在项目右侧点击新建图标，聊天会缩进显示在所属项目下。用搜索框按项目名或聊天标题检索历史。
4. **从只读模式开始。** 输入 `/read 帮我梳理登录流程，列出入口文件和关键函数`。这一轮自动阅读允许范围内的项目内容，禁用终端和写入。下一条消息恢复普通权限。

<details>
<summary>查看添加模型的入口</summary>

![模型连接与添加模型按钮](docs/connect.png)

</details>

![示例任务的文件读取、工具进度和回复](docs/conversation.png)

## 把资料带进聊天

点击输入框左下角的 **＋**。附件可在发送前预览和移除。

| 工具 | 适合做什么 |
| --- | --- |
| 项目目标 | 设定「保持现有接口兼容」等约束，后续消息自动带上。可随时清除 |
| 计划 | 把需求整理成步骤、依赖、风险和验收条件，先规划再动手 |
| 录制技能 | 把常用的代码审查或测试指令保存为模板，下次一键插入、修改 |
| 文件和文件夹 | 选取多个文本文件，或从已打开的项目中引用代码。每次最多 12 项、合计 26,000 字符 |
| Figma | 复制选中图层的链接，输入有 `file_content:read` 权限的个人访问令牌，提取层级、颜色、间距和文字信息。仅读取节点，不回写设计稿 |
| Documents 与 PDF | 在本机提取 DOCX、Markdown 或文本型 PDF 的正文。PDF 最多读取前 40 页，不含扫描件 OCR |
| 绘图与笔记 | 用手指或鼠标绘制布局并附加 SVG 路径，或编辑笔记、导出 Markdown 聊天记录 |

![添加上下文和内置插件](docs/toolbox.png)

## 自己决定什么时候授权

点击输入框旁的盾牌切换普通对话的权限。自动阅读只涵盖通过检查的目录、文件名匹配、普通文本读取和单文件内容搜索。

| 模式 | 行为 |
| --- | --- |
| 请求批准 | 每次工具调用前询问 |
| 帮我批准 | 在本浏览器为当前项目与模型记住自动阅读偏好。保持此聊天打开，编辑、终端命令和范围外读取仍需确认 |
| 完全访问权限 | 二次确认后，在当前聊天自动批准支持的工具，包括正在等待的命令。换聊天、项目、模型或刷新页面后失效 |

**终端命令使用本机用户权限。** 它们可能修改或删除项目以外的文件，也可能访问网络。仅对可信代码和模型启用完全访问。使用远程模型时，发送的消息、目标、附件及工具结果会离开本机，可能产生服务商费用。请先检查资料中的敏感信息。

![权限选择与适用范围](docs/permissions.png)

## 手机接力

<p>
  <img src="docs/pairing.png" width="255" alt="iPhone 16 模拟器中的连接页">
  <img src="docs/phone.png" width="255" alt="手机查看同一条聊天并传回草稿">
</p>

电脑和手机连接同一个可信 Wi-Fi。打开电脑端的「手机查看 → 开启手机配对」，在手机应用的「连接 Waiter」页填入电脑显示的地址，或用手机浏览器打开该地址。输入六位配对码。现在可以查看这条聊天的进度、整理笔记，或用手机写草稿。电脑端选择「加入草稿」并核对后再发送。手机没有执行命令或批准工具的接口。

配对码 5 分钟内有效且只能使用一次，分享最长持续 30 分钟，可提前结束。使用局域网 HTTP 明文传输，请勿在公共网络中使用或分享敏感会话。电脑端需保持运行。

## 从源码运行

准备 Node.js 24 和 npm，在项目根目录运行以下命令。

```sh
npm ci --ignore-scripts
npm run build
npm start
```

访问 [本机 Web 工作台](http://127.0.0.1:4318)。开发时可在另一个终端执行 `npm run dev:web` 使用 Vite 热更新。两个进程的 `PORT` 需要一致，默认后端端口为 4318。

- `apps/web` 使用 React、TypeScript 和 Vite。桌面和移动外壳共用这套界面。
- `apps/server` 使用 Fastify、SQLite 和 OpenCode SDK。每轮任务在独立 Node 子进程内执行。默认仅监听本机，开启配对才临时开放局域网查看器。
- `src-tauri` 使用 Tauri 2。桌面端负责启动和停止本地服务，手机端连接电脑。
- 数据默认位于 `~/.waiter`，可用 `WAITER_HOME` 隔离。模型 API Key 仅保留至本地服务退出。Figma 令牌只用于向 Figma 请求节点，不写入聊天。目标、技能及自动阅读偏好保存在当前浏览器来源的本地存储中。

### 开发与验证

```sh
npm run check
npm test
npm run test:ui
node scripts/project-smoke.mjs
node scripts/studio-smoke.mjs
```

浏览器测试依赖 Chrome 和已构建的 Web、Node 服务。测试用临时目录和模拟模型，不消耗在线模型额度。Figma 接口测试使用模拟节点，手机流程使用两个浏览器页面实际配对。

### 打包

在对应平台安装 Rust 稳定版和 Tauri 2 的系统依赖。桌面打包使用当前 Node 的运行时和许可文件，必要时设置 `WAITER_NODE_LICENSE` 指向对应版本的 LICENSE。

| 命令 | 产物 |
| --- | --- |
| `npm run build:desktop` | macOS 应用或 Windows NSIS 安装程序，位于 `src-tauri/target/release/bundle` |
| `npm run build:ios-sim` | Apple Silicon 上的模拟器 ZIP，需 Xcode、Python 3 和 Rust 目标 `aarch64-apple-ios-sim` |
| `npm run build:android` | ARM64 调试 APK，需 JDK 21、Android SDK、NDK 和 Rust 目标 `aarch64-linux-android` |

若 Android 原生库已生成，但 Gradle 模板依赖暂时不可用的 SDK 37，可安装 SDK 36 和 Build Tools 35.0.0 后执行 `npm run assemble:android36`。

构建和发布过程见 [Release Waiter 工作流](.github/workflows/release.yml)。
