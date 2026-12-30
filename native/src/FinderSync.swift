import Cocoa
import FinderSync

/// 暴露为纯 ObjC 类名：Info.plist 的 NSExtensionPrincipalClass 若写 Swift 命名空间形式
/// （Module.Class），macOS 26 的 ExtensionKit 解析不到，表现是扩展被静默跳过、不启动也不报错。
@objc(SuperRightClickSync)
final class FinderSync: FIFinderSync {

    /// 菜单动作表：Finder 跨 XPC 回传点击时只有 tag 可靠，
    /// 不能把 NSMenuItem 子类自身当 target（实例不会被保留，点击会被静默丢弃）。
    private var handlers: [Int: () -> Void] = [:]
    private var nextTag = 100

    @objc func performAction(_ sender: NSMenuItem) {
        SRLog.write("dispatch: tag=\(sender.tag) title=\(sender.title)")
        if let h = handlers[sender.tag] { h() } else { SRLog.write("dispatch: NO HANDLER tag=\(sender.tag)") }
    }

    /// 统一构造菜单项：target 指向 FinderSync 本体，tag 作为动作索引
    private func makeItem(_ title: String, image: NSImage? = nil, _ handler: @escaping () -> Void) -> NSMenuItem {
        nextTag += 1
        let tag = nextTag
        handlers[tag] = handler
        let item = NSMenuItem(title: title, action: #selector(performAction(_:)), keyEquivalent: "")
        item.target = self
        item.tag = tag
        if let image { item.image = image }
        return item
    }

    override init() {
        super.init()
        SRLog.write("init: home=\(SRPaths.realHome.path) support=\(SRPaths.supportDir.path)")
        // 防御：在非 Finder 扩展宿主进程（如测试程序）里 default() 可能为 nil
        do { let controller = FIFinderSyncController.default()
            controller.directoryURLs = [URL(fileURLWithPath: "/")]
        }
    }

    // MARK: - 目标目录

    /// 右键的“落点”目录：选中文件夹则用它，选中文件则用其父目录，空白处则用当前窗口所在目录
    private func targetDirectory() -> URL? {
        let c = FIFinderSyncController.default()
        if let one = c.targetedURL() { return one }
        if let first = c.selectedItemURLs()?.first { return first }
        return nil
    }

    private func resolvedDirectory() -> (dir: URL, selection: [URL]) {
        let c = FIFinderSyncController.default()
        let selection = c.selectedItemURLs() ?? []
        let target = c.targetedURL() ?? selection.first ?? SRPaths.realHome
        var isDir: ObjCBool = false
        let exists = FileManager.default.fileExists(atPath: target.path, isDirectory: &isDir)
        if exists && isDir.boolValue { return (target, selection) }
        return (target.deletingLastPathComponent(), selection)
    }

    // MARK: - 菜单

    override func menu(for menuKind: FIMenuKind) -> NSMenu {
        let cfg = SRConfigLoader.load()
        SRLog.write("menu: kind=\(menuKind.rawValue) templates=\(cfg.templates.count) editors=\(cfg.editors.count)")
        // 每次重建都重置动作表；tag 按固定顺序递增，菜单结构不变则 tag 稳定
        handlers.removeAll()
        nextTag = 100
        let menu = NSMenu(title: "")
        // 关掉自动校验：跨进程时 target 校验可能失败并把项判为不可用，点击被直接丢弃
        menu.autoenablesItems = false

        let (dir, selection) = resolvedDirectory()
        let hasSelection = !selection.isEmpty

        // ── 新建文件 ───────────────────────────────
        if cfg.newFileEnabled && cfg.showInContextMenu && menuKind != .contextualMenuForSidebar {
            let parent = makeItem(cfg.newFileMenuTitle, image: NSImage(named: NSImage.Name("NSFolder"))) { [weak self] in
                self?.openNewFileWindow(dir: dir)
            }
            let sub = NSMenu(title: cfg.newFileMenuTitle)
            sub.autoenablesItems = false

            sub.addItem(makeItem("通过窗口创建文件…") { [weak self] in
                self?.openNewFileWindow(dir: dir)
            })
            sub.addItem(.separator())

            var any = false
            for t in cfg.templates where t.enabled {
                if shouldHide(template: t) { continue }
                any = true
                let title = t.label.isEmpty ? t.ext.uppercased() : t.label
                sub.addItem(makeItem(title) { [weak self] in
                    self?.createFile(from: t, in: dir)
                })
            }
            if !any {
                sub.addItem(makeItem("（模板目录为空，点击打开设置）") { [weak self] in
                    self?.openMainApp(section: "templates")
                })
            }
            parent.submenu = sub
            menu.addItem(parent)
            menu.addItem(.separator())
        }

        // ── 常用目录 ───────────────────────────────
        let folders = cfg.folders.filter { $0.enabled }
        if !folders.isEmpty {
            let parent = makeItem("常用目录", image: NSImage(named: NSImage.Name("NSFolder"))) {}
            let sub = NSMenu(title: "常用目录")
            sub.autoenablesItems = false
            for f in folders {
                sub.addItem(makeItem(f.label) {
                    let p = (f.id as NSString).expandingTildeInPath
                    SRLog.write("action: openFolder \(p)")
                    NSWorkspace.shared.open(URL(fileURLWithPath: p))
                })
            }
            parent.submenu = sub
            menu.addItem(parent)
        }

        if cfg.extras.ishot {
            menu.addItem(makeItem("iShot 截图") {
                Self.launch(appName: "iShot", args: [])
            })
        }

        // ── 拷贝路径 ───────────────────────────────
        if cfg.extras.copyPath {
            menu.addItem(makeItem(hasSelection ? "拷贝路径" : "拷贝当前目录路径") {
                let paths = selection.isEmpty ? [dir] : selection
                let text = paths.map(\.path).joined(separator: "\n")
                SRLog.write("action: copyPath \(text)")
                NSPasteboard.general.clearContents()
                let ok = NSPasteboard.general.setString(text, forType: .string)
                SRLog.write("copyPath pasteboard=\(ok)")
            })
        }

        // ── 隐藏文件 ───────────────────────────────
        if cfg.extras.hideAllFiles {
            let hidden = Self.isShowingHiddenFiles()
            menu.addItem(makeItem(hidden ? "隐藏所有文件" : "显示所有文件") {
                SRLog.write("action: toggleHidden -> \(!hidden)")
                Self.toggleHiddenFiles(to: !hidden)
            })
        }

        menu.addItem(.separator())

        // ── 在此处打开终端 ─────────────────────────
        if cfg.extras.openInTerminalHere {
            let parent = makeItem("进入终端", image: NSImage(named: NSImage.Name("NSApplicationIcon"))) {}
            let sub = NSMenu(title: "进入终端")
            sub.autoenablesItems = false
            for t in cfg.terminals where t.enabled {
                sub.addItem(makeItem(t.label) { Self.launch(editor: t, path: dir.path) })
            }
            parent.submenu = sub
            menu.addItem(parent)
        }

        // ── 在此处打开编辑器 ───────────────────────
        for e in cfg.editors where e.enabled {
            menu.addItem(makeItem("进入 " + e.label) { Self.launch(editor: e, path: dir.path) })
        }

        return menu
    }

    private func shouldHide(template t: SRTemplate) -> Bool { false }

    // MARK: - 动作实现

    private func openNewFileWindow(dir: URL) {
        var comps = URLComponents(string: SRPaths.newFileURL)!
        comps.queryItems = [URLQueryItem(name: "dir", value: dir.path)]
        guard let url = comps.url else { return }
        SRLog.write("action: openNewFileWindow dir=\(dir.path) url=\(url.absoluteString)")

        // 优先走自定义 scheme（Electron 主程序已注册）
        let openCfg = NSWorkspace.OpenConfiguration()
        NSWorkspace.shared.open(url, configuration: openCfg) { [weak self] app, _ in
            if app == nil { self?.launchMainAppDirectly(dir: dir) }
        }
    }

    /// 回退：直接按绝对路径启动 Electron 主程序（scheme 未注册时）
    /// 注意：沙箱里不能 fork/exec `open`，必须走 NSWorkspace。
    private func launchMainAppDirectly(dir: URL) {
        let candidates = [
            "/Applications/MenuHive.app",
            // 开发态：dist/ 下直接运行
            Bundle.main.bundleURL
                .deletingLastPathComponent()   // PlugIns
                .deletingLastPathComponent()   // Contents
                .deletingLastPathComponent()   // dist
                .appendingPathComponent("dist/MenuHive.app").path,
        ]
        for c in candidates where FileManager.default.fileExists(atPath: c) {
            let cfg = NSWorkspace.OpenConfiguration()
            cfg.arguments = ["--new-file", dir.path]
            cfg.activates = true
            NSWorkspace.shared.openApplication(at: URL(fileURLWithPath: c),
                                               configuration: cfg, completionHandler: nil)
            return
        }
    }

    private func openMainApp(section: String) {
        var comps = URLComponents(string: SRPaths.newFileURL.replacingOccurrences(of: "new-file", with: "settings"))!
        comps.queryItems = [URLQueryItem(name: "section", value: section)]
        if let url = comps.url { NSWorkspace.shared.open(url) }
    }

    /// 生成“未命名 / 未命名 2 …”的唯一文件名，返回 URL
    /// 与 Electron 侧 uniqueTarget 完全一致的命名规则：
    /// 未命名.docx → 未命名 2.docx → 未命名 3.docx（绝不产出「未命名 1」）
    private func uniqueURL(base: String, ext: String, in dir: URL) -> URL {
        let fm = FileManager.default
        let suffix = ext.isEmpty ? "" : "." + ext
        var candidate = base + suffix
        if !fm.fileExists(atPath: dir.appendingPathComponent(candidate).path) {
            return dir.appendingPathComponent(candidate)
        }
        var n = 2
        repeat {
            candidate = "\(base) \(n)\(suffix)"
            n += 1
        } while fm.fileExists(atPath: dir.appendingPathComponent(candidate).path)
        return dir.appendingPathComponent(candidate)
    }

    private func createFile(from t: SRTemplate, in dir: URL) {
        let fm = FileManager.default
        let url = uniqueURL(base: "未命名", ext: t.ext, in: dir)
        SRLog.write("createFile: ext=\(t.ext) dir=\(dir.path) target=\(url.path) builtin=\(t.builtin ?? "nil")")
        do {
            if let tp = t.templatePath, FileManager.default.fileExists(atPath: tp) {
                try fm.copyItem(at: URL(fileURLWithPath: tp), to: url)
            } else if let builtin = t.builtin,
                      let res = Bundle.main.resourceURL?.appendingPathComponent(builtin),
                      fm.fileExists(atPath: res.path) {
                try fm.copyItem(at: res, to: url)
            } else {
                let text = t.content ?? ""
                try text.write(to: url, atomically: true, encoding: .utf8)
            }
            SRLog.write("createFile OK: \(url.path)")
            // 自检：沙箱下写入可能被静默吞掉，必须当场读回来确认
            let exists = fm.fileExists(atPath: url.path)
            var count = -1
            var names: [String] = []
            do {
                let list = try fm.contentsOfDirectory(atPath: dir.path)
                count = list.count
                names = Array(list.suffix(4))
            } catch {
                SRLog.write("createFile verify list FAILED: \(error)")
            }
            let size = (try? fm.attributesOfItem(atPath: url.path)[.size] as? Int) ?? nil
            SRLog.write("createFile verify: exists=\(exists) size=\(size ?? -1) parentCount=\(count) tail=\(names)")
            refreshFinder(for: url)
            NSWorkspace.shared.activateFileViewerSelecting([url])
        } catch {
            SRLog.write("createFile FAILED: \(error)")
            showAlert("创建文件失败", error.localizedDescription)
        }
    }

    /// 让 Finder 立即刷新该目录（无需用户手动刷新）
    private func refreshFinder(for url: URL) {
        DistributedNotificationCenter.default().postNotificationName(
            .init("com.apple.FinderSyncRefresh"),
            object: nil, userInfo: ["path": url.deletingLastPathComponent().path],
            deliverImmediately: true)
        // 兜底：通知 Finder 该目录内容变化
        DistributedNotificationCenter.default().postNotificationName(
            .init("com.apple.finder.refresh"), object: url.deletingLastPathComponent().path,
            userInfo: nil, deliverImmediately: true)
    }

    private func showAlert(_ title: String, _ msg: String) {
        SRLog.write("alert: \(title) / \(msg)")
        let a = NSAlert()
        a.messageText = title
        a.informativeText = msg
        a.runModal()
    }

    // MARK: - 外部程序启动

    static func launch(editor e: SREditor, path: String) {
        launch(appName: e.appName, args: e.args.map { $0.replacingOccurrences(of: "{path}", with: path) },
               fallbackPath: path, bundlePath: e.bundlePath)
    }

    /// 沙箱内不能用 `open -a`，改为按 app 路径走 NSWorkspace。
    /// args 只有一个已存在的路径时，用「以某 App 打开该路径」语义（等价 open -a App /path）；
    /// 否则作为启动参数传给目标 App。
    static func launch(appName: String, args: [String], fallbackPath: String? = nil, bundlePath: String? = nil) {
        SRLog.write("launch: app=\(appName) bundle=\(bundlePath ?? "nil") args=\(args)")
        let fm = FileManager.default
        var appURL: URL?
        if let bp = bundlePath, !bp.isEmpty, fm.fileExists(atPath: bp) {
            appURL = URL(fileURLWithPath: bp)
        }
        if appURL == nil {
            let roots = ["/Applications", "/System/Applications", "/System/Applications/Utilities",
                         SRPaths.realHome.appendingPathComponent("Applications").path]
            for r in roots {
                let c = r + "/" + appName + ".app"
                if fm.fileExists(atPath: c) { appURL = URL(fileURLWithPath: c); break }
            }
        }
        guard let app = appURL else {
            SRLog.write("launch: app not found -> fallback \(fallbackPath ?? "nil")")
            if let fp = fallbackPath { NSWorkspace.shared.open(URL(fileURLWithPath: fp)) }
            return
        }
        SRLog.write("launch: resolved \(app.path)")
        let cfg = NSWorkspace.OpenConfiguration()
        cfg.activates = true
        if args.count == 1, fm.fileExists(atPath: args[0]) {
            NSWorkspace.shared.open([URL(fileURLWithPath: args[0])],
                                    withApplicationAt: app, configuration: cfg) { _, err in
                SRLog.write("launch done: err=\(err?.localizedDescription ?? "nil")")
            }
        } else {
            cfg.arguments = args
            NSWorkspace.shared.openApplication(at: app, configuration: cfg) { _, err in
                SRLog.write("launch done(args): err=\(err?.localizedDescription ?? "nil")")
            }
        }
    }

    // MARK: - 隐藏文件开关

    /// 结果由主程序写进 finder-hidden.json，这里只读，不猜。
    static func isShowingHiddenFiles() -> Bool {
        guard let data = try? Data(contentsOf: SRPaths.hiddenStateFile),
              let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let show = obj["showAll"] as? Bool else { return false }
        return show
    }

    /// 沙箱内禁止执行 defaults/killall，转交主程序处理
    static func toggleHiddenFiles(to show: Bool) {
        var comps = URLComponents(string: SRPaths.toggleHiddenURL)!
        comps.queryItems = [URLQueryItem(name: "show", value: show ? "1" : "0")]
        guard let url = comps.url else { return }
        let cfg = NSWorkspace.OpenConfiguration()
        NSWorkspace.shared.open(url, configuration: cfg, completionHandler: nil)
    }
}