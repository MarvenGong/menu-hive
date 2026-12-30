import Foundation

/// 主程序（Electron）与扩展之间的唯一通信介质：一个 JSON 配置文件。
/// 扩展在每次右键时实时读取，因此主程序改完配置无需重启 Finder。
enum SRPaths {
    /// 真实家目录。扩展运行在沙箱里，NSHomeDirectory()/homeDirectoryForCurrentUser
    /// 会返回 ~/Library/Containers/<ext-id>/Data 这个容器路径，直接拼路径会读不到配置。
    static var realHome: URL {
        if let pw = getpwuid(getuid()), let p = pw.pointee.pw_dir {
            return URL(fileURLWithPath: String(cString: p), isDirectory: true)
        }
        return FileManager.default.homeDirectoryForCurrentUser
    }
    static var supportDir: URL {
        realHome
            .appendingPathComponent("Library/Application Support/SuperRightClick", isDirectory: true)
    }
    static var configFile: URL { supportDir.appendingPathComponent("config.json") }
    static var nameStateFile: URL { supportDir.appendingPathComponent("last-name.json") }
    /// 隐藏文件开关的状态由主程序写入（扩展在沙箱内无法执行 defaults/killall）
    static var hiddenStateFile: URL { supportDir.appendingPathComponent("finder-hidden.json") }
    static let appBundleId = "com.gongminghua.superrightclick"
    static let newFileURL = "superrightclick://new-file"
    static let toggleHiddenURL = "superrightclick://toggle-hidden"
}

struct SRTemplate: Codable {
    struct Custom: Codable {
        var id: String = ""
        var label: String = ""
        var ext: String = ""
        var templatePath: String?   // 模板文件绝对路径，为空则生成空文件
        var content: String?        // 纯文本默认内容
    }
    var id: String
    var label: String
    var ext: String
    /// 内置模板名（templates/ 目录下的文件名，不含扩展名），与 templatePath 二选一
    var builtin: String?
    var templatePath: String?
    var content: String?
    var enabled: Bool
}

struct SREditor: Codable {
    var id: String
    var label: String
    var appName: String        // 用于 open -a
    var bundlePath: String?    // 用于展示图标
    var args: [String]         // 支持 {path} 占位符
    var enabled: Bool
}

struct SROption: Codable {
    var id: String
    var label: String
    var enabled: Bool
}

struct SRConfig: Codable {
    var version: Int = 1
    var showInContextMenu: Bool = true
    /// 新建文件的顶层菜单标题
    var newFileMenuTitle: String = "新建文件"
    var newFileEnabled: Bool = true
    var templates: [SRTemplate] = []
    var editors: [SREditor] = []
    var terminals: [SREditor] = []
    var folders: [SROption] = []
    var extras: SRConfig.Extras = SRConfig.Extras()

    struct Extras: Codable {
        var copyPath: Bool = true
        var openInTerminalHere: Bool = true
        var hideAllFiles: Bool = true
        var ishot: Bool = false
        var showExtensionMenu: Bool = true
    }
}

enum SRConfigLoader {
    static func load() -> SRConfig {
        guard let data = try? Data(contentsOf: SRPaths.configFile),
              let cfg = try? JSONDecoder().decode(SRConfig.self, from: data) else {
            return SRConfig()
        }
        return cfg
    }
}

/// 轻量日志：沙箱里没有终端，出问题只能靠落盘日志定位。
/// 同时写「真实家目录」和「容器内」两处，任何一边可写就能留下证据。
enum SRLog {
    private static let queue = DispatchQueue(label: "sr.log")
    static func write(_ msg: String) {
        let line = "[\(Date())] \(msg)\n"
        queue.async {
            var targets: [URL] = [SRPaths.supportDir.appendingPathComponent("ext.log")]
            if let c = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first {
                let d = c.appendingPathComponent("SuperRightClick", isDirectory: true)
                try? FileManager.default.createDirectory(at: d, withIntermediateDirectories: true)
                targets.append(d.appendingPathComponent("ext.log"))
            }
            for url in targets {
                let fm = FileManager.default
                // 体积上限：超过 256KB 直接重开，避免长期使用把日志撑大
                if let sz = (try? fm.attributesOfItem(atPath: url.path)[.size]) as? Int, sz > 256 * 1024 {
                    try? fm.removeItem(at: url)
                }
                if let h = try? FileHandle(forWritingTo: url) {
                    h.seekToEndOfFile()
                    if let data = line.data(using: .utf8) { h.write(data) }
                    try? h.close()
                } else if !fm.fileExists(atPath: url.path) {
                    try? line.write(to: url, atomically: true, encoding: .utf8)
                } else {
                    // 文件存在但不可写：尝试追加
                    if let fh = try? FileHandle(forWritingTo: url) {
                        fh.seekToEndOfFile()
                        if let data = line.data(using: .utf8) { fh.write(data) }
                        try? fh.close()
                    }
                }
            }
        }
    }
}
