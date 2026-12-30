# MenuHive

macOS 右键增强工具——把常用工具收进右键「蜂巢」。补上 Windows 式的「右键新建文件」，并把「用 VSCode 打开当前目录」等操作塞进 Finder 右键菜单。

菜单由 macOS 原生 Finder 扩展提供，**由系统在后台托管，不需要主程序常驻运行**——关掉设置窗口后右键功能依然可用。

---

## 下载

| 安装包 | 说明 | 大小 |
| --- | --- | --- |
| [**MenuHive-1.0.0.dmg**](https://github.com/MarvenGong/menu-hive/releases/download/v1.0.0/MenuHive-1.0.0.dmg) | 美化版（推荐）：带拖拽引导背景图与窗口布局 | 109 MB |
| [MenuHive-1.0.0-plain.dmg](https://github.com/MarvenGong/menu-hive/releases/download/v1.0.0/MenuHive-1.0.0-plain.dmg) | 朴素版：普通 DMG 镜像 | 108 MB |

> 全部版本与更新记录见 [Releases](https://github.com/MarvenGong/menu-hive/releases)。

**安装**：挂载 DMG → 把 `MenuHive` 拖进 Applications → 首次打开若提示「无法验证开发者」，右键图标选「打开」→ 到「系统设置 → 通用 → 登录项与扩展 → 访达」勾选 **MenuHive 右键扩展**。

---

## 架构

Finder 右键菜单在 macOS 上只有原生扩展能提供，Electron 无法直接生成 `.appex`。因此采用「原生扩展 + Electron 主程序」组合：

```
MenuHive.app
├── Contents/MacOS/MenuHive               Electron 主程序：设置界面、新建文件窗口
├── Contents/Resources/app/                主程序代码（JS）
└── Contents/PlugIns/
    └── SuperRightClickExtension.appex     原生 Finder 扩展（Swift）：注入右键菜单、执行动作
```

> 改名说明：应用显示名已从 SuperRightClick 改为 **MenuHive**；bundle id（`com.gongminghua.superrightclick`）、扩展 id（`.host.extension`）、URL scheme（`superrightclick://`）、支持目录（`~/Library/Application Support/SuperRightClick`）这些内部标识保持原值，避免 macOS 重新登记扩展与用户配置丢失。

两者通过一个共享 JSON 文件通信，**无 IPC**：

```
~/Library/Application Support/SuperRightClick/
├── config.json          菜单配置（扩展每次右键实时读取，改完立即生效）
├── Templates/           模板目录（放进去的文件自动成为菜单项）
└── AppData/             Electron 运行时数据（缓存、单实例锁，可随时删除）
```

因为扩展每次弹出菜单时都重读 `config.json`，所以主程序可以完全退出，配置仍然生效。

---

## 功能

| 功能 | 说明 |
| --- | --- |
| **新建文件** | 子菜单含 TXT / RTF / XML / Word / Excel / PPT / Markdown；`通过窗口创建文件…` 打开独立窗口，可填文件名、换目录 |
| **常用目录** | 一键跳转桌面、下载、文稿等 |
| **拷贝路径** | 选中文件拷贝其绝对路径；空白处拷贝当前目录 |
| **显示 / 隐藏所有文件** | 切换 Finder 隐藏文件显示 |
| **进入终端** | 在当前目录打开 终端 / iTerm2 |
| **进入 XXX 编辑器** | 在当前目录用 VSCode / IDEA / HBuilderX 打开 |

新增格式、编辑器、目录都在设置界面里点选，无需改代码。

---

## 功能截图

### 右键菜单总览

![右键菜单](docs/screenshots/context-menu.png)

在访达任意目录空白处右键：**新建文件**（含子菜单与「通过窗口创建文件…」）、**常用目录**、**拷贝当前目录路径**、**显示/隐藏所有文件**、**进入终端**、**进入 VSCode / IntelliJ IDEA / HBuilderX** 都在一屏之内，无需打开任何主窗口。

### 新建文件窗口

![新建文件窗口](docs/screenshots/new-file-window.png)

右键「新建文件 → 通过窗口创建文件…」打开：填文件名、切换目标目录、选类型（TXT / RTF / XML / Word / Excel / PPT / Markdown…），一步创建。

### 设置界面

![设置界面](docs/screenshots/settings.png)

主程序只负责配置，扩展负责执行：

- 扩展状态一目了然，支持一键重新注册扩展、重启 Finder
- 菜单项、新建文件类型、编辑器、终端、常用目录全部可视化开关
- 关掉设置窗口后右键功能照常可用（扩展由系统后台托管）

> 截图由 `npm run shots` 用 Electron 离屏渲染 `docs/screenshots/src/*.html` 生成，可复现。

---

## 构建与安装

```bash
npm install          # 安装 Electron
npm start            # 开发模式直接跑主程序

npm run build:ext    # 只编译原生扩展 + 宿主
npm run package      # 打包成 dist/MenuHive.app
npm run install:app  # 安装到 /Applications 并注册扩展
```

首次安装后需要**手工勾选一次**扩展（系统安全限制，任何程序都无法代替）：

> 系统设置 → 通用 → 登录项与扩展 → 访达（Finder） → 勾选 **MenuHive 右键扩展**

勾选后立即生效，之后扩展常驻后台，与主程序是否运行无关。首次在桌面 / 文稿 / 下载目录创建文件时，系统会询问文件访问权限，允许即可。

---

## 目录结构

```
native/
├── src/FinderSync.swift      扩展主逻辑：构建菜单、创建文件、启动外部程序
├── src/SRConfig.swift        配置模型（与 config.json 对应）
├── src/Host.swift            宿主 App：承载扩展并注册进系统
├── ExtInfo.plist             扩展的 Info.plist
├── HostInfo.plist            宿主的 Info.plist
├── build.sh                  编译 + 签名 + 注册
└── tools/gen_templates.py    生成内置 Office 模板

src/main/
├── main.js                   主进程：窗口、IPC、URL scheme
├── config.js                 配置读写（原子写入）
├── templates.js              模板管理与文件创建
├── apps.js                   本机应用发现
└── extension-state.js        扩展启用状态探测

src/renderer/                 设置界面 + 新建文件窗口
resources/templates/          内置模板（docx/xlsx/pptx 为真实合法 OOXML）
scripts/                      打包与安装脚本
docs/screenshots/             README 功能截图（src/ 为离屏渲染用的复刻页面）
```

---

## 已知限制

- **扩展启用需手工勾选一次**：macOS 不允许程序代为用户启用 Finder 扩展，这是系统安全设计。安装脚本会尝试自动启用，但在受限环境下会失败，此时按上面的路径手工勾选。
- **Office 模板**：内置的 docx/xlsx/pptx 是程序生成的最小合法 OOXML，已验证可被 Word / Excel / PowerPoint 正常打开。Pages / Numbers / Keynote / Ai / PSD 是私有格式无法凭空生成，需要把你的空文档放进模板目录。
- **WPS**：创建 `.docx` 等标准格式，由 WPS 打开即可，不需要单独的 WPS 模板。
- **签名**：默认用本机开发者证书签名。若换机器分发，需修改 `SR_SIGN_IDENTITY` 环境变量或重新签名。
- **右键菜单的范围**：扩展作用于整个磁盘（`directoryURLs = ["/"]`），任意目录右键都有菜单。侧栏右键只显示常用目录等较轻的项，不提供「新建文件」。
- **首次文件访问授权**：扩展首次往桌面 / 文稿 / 下载写文件时，系统会弹权限确认。这是 macOS 的 TCC 机制，允许一次后长期有效。