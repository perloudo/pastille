// SPDX-License-Identifier: MIT
// The settings as the engine normalises them (app/src/settings.ts), for what the native side acts
// on: the shortcut, a pause, excluded apps (the password apps from the start), opening at login,
// and the lock the settings window guards.

import Foundation

public struct Settings: Codable, Equatable {
    public var lang: String
    public var openShortcut: String
    /// The global shortcut that pastes the second copy without the palette; "" when off, as it starts (TASK-5).
    public var pasteSecondShortcut: String
    public var keepDays: Int
    public var cleanLinks: Bool
    public var rejoinPdf: Bool
    public var tidyAi: Bool
    public var hideSecrets: Bool
    public var excludedApps: [SourceApp]
    /// The password apps were added to `excludedApps` once; those the person let go stay out.
    public var defaultAppsAdded: Bool
    public var openAtLogin: Bool
    public var pausedUntil: Double
    /// Minutes without using the palette after which opening it asks for Touch ID or the password; 0 never.
    public var lockAfterMinutes: Int

    public var captureRules: CaptureRules {
        CaptureRules(pausedUntil: pausedUntil, excluded: Set(excludedApps.map(\.bundle)))
    }

    public static func defaults(lang: String) -> Settings {
        Settings(lang: lang, openShortcut: "Cmd+Shift+V", pasteSecondShortcut: "", keepDays: 0, cleanLinks: true, rejoinPdf: true, tidyAi: true,
                 hideSecrets: true, excludedApps: protectedApps, defaultAppsAdded: true, openAtLogin: true, pausedUntil: 0,
                 lockAfterMinutes: 0)
    }

    /// The settings on disk (empty or damaged: the defaults). A file from before the protected
    /// apps gets them, after the apps the person excluded.
    public static func restore(_ json: String, lang: String) -> Settings {
        var raw = (try? JSONSerialization.jsonObject(with: Data(json.utf8))) as? [String: Any] ?? [:]
        if raw["defaultAppsAdded"] == nil { raw["defaultAppsAdded"] = false }
        let base = defaults(lang: lang)
        let full = base.dictionary.merging(raw) { _, new in new }
        let decoded = (try? JSONSerialization.data(withJSONObject: full)).flatMap { try? JSONDecoder().decode(Settings.self, from: $0) }
        return (decoded ?? base).addingProtectedApps()
    }

    func addingProtectedApps() -> Settings {
        guard !defaultAppsAdded else { return self }
        let kept = Set(excludedApps.map(\.bundle))
        var next = self
        next.excludedApps = excludedApps + protectedApps.filter { !kept.contains($0.bundle) }
        next.defaultAppsAdded = true
        return next
    }

    /// As a JSON object, for the palette's code.
    public var dictionary: [String: Any] {
        (try? JSONSerialization.jsonObject(with: JSONEncoder().encode(self)) as? [String: Any]) ?? [:]
    }

    public static func decode(_ json: String) throws -> Settings {
        try JSONDecoder().decode(Settings.self, from: Data(json.utf8))
    }

    public func json() -> String {
        (try? String(decoding: JSONEncoder().encode(self), as: UTF8.self)) ?? "{}"
    }
}

/// Apps whose copies are secrets more often than not, left out from the first launch, as
/// Raycast and PasteNow do. Each can be let go in the settings.
public let protectedApps = [
    SourceApp(name: "Passwords", bundle: "com.apple.Passwords"),
    SourceApp(name: "Keychain Access", bundle: "com.apple.keychainaccess"),
    SourceApp(name: "1Password", bundle: "com.1password.1password"),
    SourceApp(name: "1Password 7", bundle: "com.agilebits.onepassword7"),
    SourceApp(name: "Bitwarden", bundle: "com.bitwarden.desktop"),
    SourceApp(name: "KeePassXC", bundle: "org.keepassxc.keepassxc"),
]

/// The opening shortcuts offered, as the settings name them.
public let openShortcuts = ["Cmd+P", "Cmd+Shift+V", "Cmd+Alt+V", "Cmd+Ctrl+V"]

/// The shortcuts offered to paste the second copy, after "Off": 2 for the second; none is an opening one.
public let pasteSecondShortcuts = ["Cmd+Shift+2", "Cmd+Alt+2", "Cmd+Ctrl+2", "Cmd+Alt+B"]
public let keepDayChoices = [0, 1, 7, 30, 90]
/// As app/src/lock.ts offers them.
public let lockAfterChoices = [0, 1, 5, 15, 60]

/// ⌘⇧V for "Cmd+Shift+V".
public func prettyShortcut(_ accel: String) -> String {
    accel.replacingOccurrences(of: "Cmd+", with: "⌘").replacingOccurrences(of: "Shift+", with: "⇧")
        .replacingOccurrences(of: "Alt+", with: "⌥").replacingOccurrences(of: "Ctrl+", with: "⌃")
}
