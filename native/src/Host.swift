import Cocoa
import FinderSync

/// 宿主的唯一职责：承载 Finder 扩展，并在首次运行时把它注册进系统。
/// 它是 LSUIElement（无 Dock 图标、无窗口），所以“后台常驻”由系统托管，无需自启。
final class HostAppDelegate: NSObject, NSApplicationDelegate {

    func applicationDidFinishLaunching(_ notification: Notification) {
        // 主动把扩展插入 Finder（等价于在系统设置里勾选），失败则提示用户手动开启
        FIFinderSyncController.default().directoryURLs = [URL(fileURLWithPath: "/")]
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) {
            self.ensureExtensionEnabled()
            DispatchQueue.main.asyncAfter(deadline: .now() + 2.0) {
                if !Self.isExtensionEnabled() { self.promptUser() }
                NSApp.terminate(nil)
            }
        }
    }

    private func ensureExtensionEnabled() {
        let p = Process()
        p.executableURL = URL(fileURLWithPath: "/usr/bin/pluginkit")
        p.arguments = ["-e", "use", "-i", "com.gongminghua.superrightclick.host.extension"]
        try? p.run(); p.waitUntilExit()
    }

    static func isExtensionEnabled() -> Bool {
        let p = Process()
        p.executableURL = URL(fileURLWithPath: "/usr/bin/pluginkit")
        p.arguments = ["-m", "-i", "com.gongminghua.superrightclick.host.extension"]
        let pipe = Pipe(); p.standardOutput = pipe
        try? p.run(); p.waitUntilExit()
        let out = String(data: pipe.fileHandleForReading.readDataToEndOfFile(), encoding: .utf8) ?? ""
        // 启用状态行首为 "+"，禁用为 "-"
        return out.split(separator: "\n").contains { $0.hasPrefix("+") }
    }

    private func promptUser() {
        let a = NSAlert()
        a.messageText = "请在系统设置中开启右键扩展"
        a.informativeText = """
        打开 系统设置 → 通用 → 登录项与扩展 → 访达（Finder）扩展，
        勾选 “MenuHive 右键扩展”。

        开启后右键菜单即刻生效，扩展由系统在后台常驻，
        不需要保持本程序运行。
        """
        a.addButton(withTitle: "打开系统设置")
        a.addButton(withTitle: "稍后")
        if a.runModal() == .alertFirstButtonReturn {
            NSWorkspace.shared.open(URL(string: "x-apple.systempreferences:com.apple.ExtensionsPreferences")!)
        }
    }
}

let app = NSApplication.shared
let delegate = HostAppDelegate()
app.delegate = delegate
app.setActivationPolicy(.accessory)
app.run()
