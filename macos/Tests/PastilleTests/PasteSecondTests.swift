import AppKit
import Foundation
import Testing
@testable import Pastille
@testable import PastilleKit

// The global shortcut that pastes the second copy without the palette (TASK-5): off until set in the
// settings, each hot key running its own action, and a copy to be seen first opening the palette on it.

@Test func theSecondCopyShortcutIsOffUntilSet() throws {
    #expect(Settings.defaults(lang: "en").pasteSecondShortcut == "")
    #expect(Settings.restore("{}", lang: "en").pasteSecondShortcut == "")
    #expect(Settings.restore(#"{"pasteSecondShortcut":"Cmd+Alt+2"}"#, lang: "en").pasteSecondShortcut == "Cmd+Alt+2")
    #expect(!pasteSecondShortcuts.contains { openShortcuts.contains($0) }, "an opening shortcut offered twice")
}

/// Two hot keys: a press of one runs its action only, never the other's.
@MainActor @Test func eachHotKeyRunsOnlyItsOwnAction() {
    _ = NSApplication.shared
    var opened = 0, second = 0
    let open = HotKey(id: 1) { opened += 1 }
    let paste = HotKey(id: 2) { second += 1 }
    HotKey.debugPress(id: 2)
    #expect(second == 1 && opened == 0, "the second copy's shortcut ran \(opened) opening(s)")
    HotKey.debugPress(id: 1)
    #expect(opened == 1 && second == 1)
    withExtendedLifetime((open, paste)) {}
}

/// Off, the shortcut takes no key; a key macOS cannot hold is said so, for the settings to show it.
@MainActor @Test func aShortcutMacOSDoesNotTakeIsSaidSo() {
    _ = NSApplication.shared
    let key = HotKey(id: 3) {}
    #expect(key.register(""), "off is not a failure")
    #expect(!key.register("Cmd+Alt+Ü"), "a key not understood was taken")
}

/// `show_window` asks the app to open the palette.
@MainActor @Test func showWindowOpensThePalette() throws {
    let dir = FileManager.default.temporaryDirectory.appendingPathComponent("pastille-show-\(UUID().uuidString)")
    let backend = try Backend(store: Store(dir: dir, key: nil))
    var shown = 0
    backend.onShow = { shown += 1 }
    var succeeded = false
    backend.invoke("show_window", args: [:]) { if case .success = $0 { succeeded = true } }
    #expect(succeeded && shown == 1)
}

/// Without the Accessibility permission nothing can be pasted for the person: the shortcut opens the
/// palette instead, on the second copy, which ↵ then pastes once the permission is given.
@MainActor @Test func withoutThePermissionTheShortcutOpensThePaletteOnTheSecondCopy() throws {
    guard !Accessibility.trusted else { return }
    _ = NSApplication.shared
    let dir = FileManager.default.temporaryDirectory.appendingPathComponent("pastille-second-\(UUID().uuidString)")
    try realisticHistory(in: dir, count: 5)
    let backend = try Backend(store: Store(dir: dir, key: nil))
    let host = try PaletteHost(script: paletteScript(), backend: backend)
    backend.host = host
    host.start()
    let deadline = Date().addingTimeInterval(5)
    while (try? host.view().rows.isEmpty) ?? true, Date() < deadline { spin(0.05) }
    let palette = Palette(host: host, backend: backend)
    var shown = 0, hidden = 0
    backend.onShow = { shown += 1; palette.open(under: nil) }
    backend.onHide = { hidden += 1 }
    host.pasteSecond()
    let until = Date().addingTimeInterval(2)
    while shown == 0, Date() < until { spin(0.05) }
    spin(0.2)
    defer { palette.close() }
    #expect(shown == 1 && hidden == 0, "shown \(shown), pasted \(hidden)")
    let focused = try host.view().rows.compactMap { row -> String? in
        if case let .item(item) = row, item.focused { return item.id }
        return nil
    }
    #expect(focused == ["i1"], "the palette opened on \(focused), not on the second copy")
}
