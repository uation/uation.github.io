# 轻传

一个 **约 100 KB**（首屏压缩传输量）的跨平台文件直传应用：Android、iPhone / iPad、Windows、macOS 互相传文件，不需要注册，不需要数据线，文件在设备之间点对点直传。

> 它不是把四个原生 App 各写一遍，而是**一个可安装的 PWA**：
> 安卓用 Chrome 打开后“添加到主屏幕”，iPhone 用 Safari 分享 → “添加到主屏幕”，Windows / macOS 用 Edge / Chrome 安装。装好后有独立窗口和图标，本体只有几十 KB 的手写代码。

**在线版**：<https://uation.github.io/qingchuan/>  
**源码**：<https://github.com/uation/qingchuan>

## 怎么用

1. 两台设备各自打开轻传。
2. 第一台点 **创建房间**，得到一个 6 位房间码（也可以点“复制链接”或“二维码”给对方）。
3. 第二台输入房间码，或直接打开链接 / 扫码。
4. 两台设备互相出现在“附近的设备”后，点对方的 **发文件**，或者把文件拖到对方卡片 / 页面上。
5. 接收端自动下载保存，同时在“传输记录”里留一个“保存”按钮（iPhone 上如果自动下载被拦截，点这个按钮即可）。

说明：

- 配对前需要连上网络（公共信令中继只负责交换加密的握手信息）。
- 握手成功后，文件通过 WebRTC DataChannel **直接**从一台设备发到另一台，不经过服务器；代码里没有上传逻辑，也没有统计 / 账号 / 云端存储。
- 房间码同时用作房间密码，信令内容会被加密。
- 单文件上限 512 MB（在浏览器内存中重组文件，实际大小还受设备内存限制）；建议先传日常的照片、文档、安装包、视频。
- 两台设备在同一 Wi-Fi 下通常最快；跨网络时如果双方 NAT 较严格，可能连不上，此时换到同一个 Wi-Fi 或开手机热点重试。
- 浏览器下载目录就是文件落盘位置。iOS 上下载文件通常进入“文件” App 的“下载”目录。

## 安装到四端

| 设备 | 做法 | 装好后的样子 |
| --- | --- | --- |
| Android | Chrome / Edge 打开在线版 → 菜单 → 添加到主屏幕 / 安装应用 | 桌面图标、独立窗口 |
| iPhone / iPad | Safari 打开在线版 → 分享按钮 → 添加到主屏幕 | 桌面图标、全屏窗口 |
| Windows 10/11 | Edge / Chrome 打开在线版 → 地址栏右侧的安装图标，或菜单“安装轻传” | 开始菜单应用、独立窗口 |
| macOS | Chrome / Edge / Safari 打开在线版 → 安装到 Dock / 添加到 Dock | 程序坞应用、独立窗口 |

没有装到主屏幕也可以在浏览器里直接用，功能一样。首次打开需要联网；装好后 Service Worker 会缓存应用外壳和第三方库，离线也能打开界面（发现新设备需要信令网络，已经建立的直连不依赖它）。

## 为什么这么小

- 没有原生壳、没有打包 Chromium / Flutter / Qt，也没有四个平台各自的运行时。
- 界面是手写 HTML / CSS / 原生 ES Module；只有两个运行库，通过 `index.html` 里的 **import map** 从 jsDelivr 加载带版本号的 ESM：
  - [trystero](https://github.com/dmotz/trystero)（WebRTC、分块传输、进度、背压；默认使用 Nostr 公共中继池）
  - [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator)（二维码）
- 服务端 = 0：配对靠公共中继，文件走 DataChannel。
- 图标只有一个 0.5 KB 的 SVG；iOS 的 apple-touch 图标以 data URL 内嵌在 HTML 里。

首屏体积（实测）：

| 部分 | 原始 | Brotli | gzip |
| --- | ---: | ---: | ---: |
| 自研外壳（HTML + CSS + JS + 清单 + Service Worker） | 69.2 KB | 16.8 KB | 20.3 KB |
| trystero + qrcode-generator 及其 3 个依赖 ESM 模块 | 254.9 KB | 82.0 KB | 92.9 KB |
| **首屏合计** | **324 KB** | **96.4 KB** | **110.5 KB** |

首屏加载后浏览器缓存约 326 KB，装到桌面上就是这个量级，和动辄 30–100 MB 的原生传输 App 不在一个数量级。

## 自己跑 / 自己部署

仓库里的 `src/` **不需要打包就能直接运行**（`index.html` 含 import map）：

```bash
npm install
npm run serve          # http://127.0.0.1:4173/
npm test               # 可选：端到端测试（需要本机 Edge / Chrome）
```

- 修改代码直接改 `src/` 里的三个核心文件：`index.html`、`style.css`、`app.js`。
- 本地服务默认只监听 `127.0.0.1`；需要手机在局域网访问时用 `HOST=0.0.0.0 npm run serve`（局域网 HTTP 下 Service Worker / 安装能力受限，正式使用请放到任意 HTTPS 静态托管）。
- 部署：把 `src/` 目录整个丢给任意静态托管即可（在线版由 GitHub Pages 托管在 `uation.github.io/qingchuan/`）；也可以 `npm run build` 复制一份到 `site/` 方便打包。
- 想升级第三方库：同时改 `index.html` 里 import map 的版本号和 `sw.js` 的 `CDN_MODULES`，否则离线预缓存会与页面引用的版本不一致。

### 目录

```text
src/
  index.html            界面骨架 + import map
  style.css             手写样式（浅色 / 深色自动）
  app.js                逻辑：房间、发现、发送、接收、二维码、PWA
  sw.js                 Service Worker（离线外壳 + 第三方模块预缓存）
  manifest.json         PWA 清单
  icons/favicon.svg     矢量图标
site/                   可选构建产物（src 的副本，已加入 .gitignore）
build.mjs              复制 src → site
serve.mjs              本地静态服务器
tests/run.mjs          端到端测试
```

## 已知边界

- **信令依赖网络**：默认用 Trystero 的公共 Nostr 中继池发现对方；完全断网（同一 Wi-Fi 但没有互联网）时，两个设备无法自动发现。已经建立好的连接不受影响。需要纯离线场景时，请在局域网内自建信令中继。
- **首次加载依赖 jsDelivr**：页面从 jsDelivr 取两个库；如果所在网络访问 jsDelivr 不稳定，可改用备用入口、把两个库下载到本地并用 `npm` 打包，或自建信令 + 自托管全部资源。源码不依赖具体 CDN 域名，只需替换 import map 地址。
- **浏览器内存上限**：Trystero 的 action 会在内存里拼接完整文件，512 MB 只是本应用设置的上限，设备内存小时请传更小的文件。
- **自动保存**：部分浏览器 / 系统会拦截脚本触发的下载，此时点记录里的“保存”即可。
- **后台运行**：手机切到后台可能暂停 WebRTC，传大文件时请保持页面在前台。
- **iOS 私有网络 / 本地网络权限**：首次使用若系统询问本地网络权限，请允许。
- **SVG 安装图标**：Chromium 会按清单声明把 SVG 栅格化后用于安装；旧版浏览器可能仍想要位图图标，不影响传输功能。

## 实现要点

- 房间 = 6 位码 + 应用 ID 派生的加密空间；`identity: 'none'` 表示每次进入都是新身份，不落任何用户数据。
- 设备名 / 平台通过 Trystero 的 `makeUserState` 同步；文件用 `makeAction('file')` 传递，利用其分块、背压、进度回调和接收端大小确认。
- 文件以小帧内联（< 16 KiB）或分块流式传输（大文件），接收端重组为 `Blob` 后触发保存；发送端可按文件逐个取消。
- 对端离开时，正在进行的发送 / 接收会被标记为失败，避免进度条卡死。
- 所有来自对端的名字 / 文件名都经过转义后插入 DOM，文件名在下载前做字符清理。
- Service Worker 安装时缓存应用外壳，并递归抓取、缓存 import map 引用的 ESM 模块图（目前 5 个模块），实现离线打开；同源资源缓存优先，CDN 模块运行时兜底缓存。
- `manifest.json` 提供独立窗口、主题色、SVG 图标与 maskable 用途。

## 许可

本仓库代码使用 MIT 许可。随页面分发的第三方库：trystero（MIT）、qrcode-generator（MIT）。
