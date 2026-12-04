import AppKit
import Foundation
import Testing
@testable import Pastille
@testable import PastilleKit

/// The count of copies pasted one by one is written beside the menu bar icon, then the icon is alone
/// again (TASK-10); GNOME's top bar is checked in a real GNOME Shell (linux/test/shell.sh).
@MainActor @Test func theMenuBarIconShowsHowFarTheQueueIs() throws {
    _ = NSApplication.shared
    let dir = FileManager.default.temporaryDirectory.appendingPathComponent("pastille-status-\(UUID().uuidString)")
    let board = NSPasteboard(name: NSPasteboard.Name("pastille-test-\(UUID().uuidString)"))
    defer { board.releaseGlobally() }
    let backend = try Backend(store: Store(dir: dir, key: nil), clipboard: Clipboard(board))
    let status = StatusItem(backend: backend, updater: nil, persists: true)
    status.showQueue(QueueProgress(json: "2/3"))
    #expect(status.debugTitle.trimmingCharacters(in: .whitespaces) == "2/3")
    status.showQueue(QueueProgress(json: "3/3 ✓"))
    #expect(status.debugTitle.trimmingCharacters(in: .whitespaces) == "3/3 ✓")
    status.showQueue(nil)
    #expect(status.debugTitle.isEmpty)
}
