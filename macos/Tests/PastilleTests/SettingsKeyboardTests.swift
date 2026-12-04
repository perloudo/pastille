import AppKit
import Foundation
import Testing
@testable import Pastille
@testable import PastilleKit

/// Every control of the settings window, the menus, the checkboxes and the excluded apps' buttons, is
/// on the window's key view loop, once each, so that Tab (with the system's keyboard navigation on, as
/// macOS asks of every app) reaches it; and none hides its focus ring (TASK-4).
@MainActor @Test func tabReachesEveryControlOfTheSettingsAndEachShowsItsFocus() throws {
    let (_, host) = try hiddenPalette(count: 1)
    let window = SettingsWindow(host: host).debugWindow()
    defer { window.close() }
    window.contentView?.layoutSubtreeIfNeeded()
    window.recalculateKeyViewLoop()
    func controls(in view: NSView) -> [NSControl] {
        view.subviews.flatMap { sub -> [NSControl] in
            if let field = sub as? NSTextField, !field.isEditable { return [] }
            if let control = sub as? NSControl, control.isEnabled { return [control] }
            return controls(in: sub)
        }
    }
    let all = controls(in: try #require(window.contentView))
    #expect(all.count >= 9, "only \(all.count) controls: 4 menus, 5 checkboxes and the add button at least")
    var loop: [NSView] = []
    var next = all.first?.nextKeyView
    // The loop goes through the labels too (Tab skips them: they cannot take the keys).
    while let view = next, view !== all.first, loop.count <= 1000 {
        loop.append(view)
        next = view.nextKeyView
    }
    let reached = all.filter { control in control === all.first || loop.contains { $0 === control } }
    let missed = all.filter { c in !reached.contains { $0 === c } }
    #expect(missed.isEmpty, "Tab misses \(missed.map { "\(type(of: $0)) \(($0 as? NSButton)?.title ?? "")" })")
    #expect(next === all.first, "the loop does not come back to the first control")
    #expect(all.allSatisfy { $0.focusRingType != .none }, "a control hides its focus")
}
