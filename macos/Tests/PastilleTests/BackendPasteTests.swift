import AppKit
import Foundation
import Testing
@testable import Pastille
@testable import PastilleKit

// What the Mac app does with the palette's `paste` and `copy`: the clipboard is written, then the
// palette closes (AppDelegate: onHide closes it). The panel never activates Pastille, so the app the
// person was in is still in front once it closes, and ⌘V lands there (TASK-8).

@MainActor @Test func aCopyWritesTheClipboardThenClosesThePalette() throws {
    let board = NSPasteboard(name: NSPasteboard.Name("pastille-test-\(UUID().uuidString)"))
    defer { board.releaseGlobally() }
    let dir = FileManager.default.temporaryDirectory.appendingPathComponent("pastille-paste-\(UUID().uuidString)")
    let backend = try Backend(store: Store(dir: dir, key: nil), clipboard: Clipboard(board))
    var hidden = 0
    var written: String?
    backend.onHide = {
        hidden += 1
        written = board.string(forType: .string)
    }
    var succeeded = false
    backend.invoke("copy", args: ["clip": ["text": "one\ntwo"]]) { if case .success = $0 { succeeded = true } }
    #expect(succeeded)
    #expect(hidden == 1)
    #expect(written == "one\ntwo", "the clipboard is written before the palette closes")
}

/// Without the Accessibility permission nothing is pressed and the palette stays open: its code shows
/// the card that explains why (HostTests). With it, `paste` closes the palette as `copy` does, then
/// presses ⌘V; that branch is not run here, since it would paste into the app in front of the tests.
@MainActor @Test func aPasteWithoutThePermissionLeavesThePaletteOpen() throws {
    guard !Accessibility.trusted else { return }
    let board = NSPasteboard(name: NSPasteboard.Name("pastille-test-\(UUID().uuidString)"))
    defer { board.releaseGlobally() }
    let dir = FileManager.default.temporaryDirectory.appendingPathComponent("pastille-paste-\(UUID().uuidString)")
    let backend = try Backend(store: Store(dir: dir, key: nil), clipboard: Clipboard(board))
    var hidden = 0
    backend.onHide = { hidden += 1 }
    var failed = false
    backend.invoke("paste", args: ["clip": ["text": "one"]]) { if case .failure = $0 { failed = true } }
    #expect(failed)
    #expect(hidden == 0)
}
