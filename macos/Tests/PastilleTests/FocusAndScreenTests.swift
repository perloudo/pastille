import AppKit
import Foundation
import Testing
@testable import Pastille
@testable import PastilleKit

// The palette is opened for real here, on the test machine's screen, then closed.

/// Opened, then closed by a copy as by a paste, the palette never makes Pastille the active app: the
/// app the person was in keeps the focus, so ⌘V lands there and the keyboard is its own again (TASK-8).
/// The panel takes the keys without activating Pastille (a non-activating panel); an activating
/// window would bring Pastille in front, and the app the person was in would lose the keyboard.
/// What is checked is the frontmost app, as the system sees it: `NSApp.isActive` reads true in this
/// unbundled test process once any window of it is key, while the frontmost app stays the same.
@MainActor @Test func openingAndClosingThePaletteNeverTakesTheFocusFromTheAppInFront() throws {
    let (palette, _) = try hiddenPalette(count: 5)
    let front = NSWorkspace.shared.frontmostApplication?.processIdentifier
    palette.open(under: nil)
    spin(0.2)
    #expect(palette.debugPanel.styleMask.contains(.nonactivatingPanel))
    #expect(NSWorkspace.shared.frontmostApplication?.processIdentifier == front, "opening brought Pastille in front")
    // A paste or a copy closes it so (BackendPasteTests: both hide the palette).
    palette.close()
    spin(0.2)
    #expect(NSWorkspace.shared.frontmostApplication?.processIdentifier == front)
}

/// A screen unplugged under the open palette: AppKit says the screens changed, and the palette, left
/// where that screen was, comes back on a screen still there, in its visible area (TASK-11).
@MainActor @Test func aScreenChangeBringsTheOpenPaletteBackInSight() throws {
    let (palette, _) = try hiddenPalette(count: 5)
    palette.open(under: nil)
    defer { palette.close() }
    spin(0.1)
    try #require(palette.isOpen)
    palette.debugPanel.setFrameOrigin(NSPoint(x: -20_000, y: -20_000))
    NotificationCenter.default.post(name: NSApplication.didChangeScreenParametersNotification, object: NSApp)
    let frame = palette.debugPanel.frame
    let seen = NSScreen.screens.contains { $0.visibleFrame.contains(NSPoint(x: frame.midX, y: frame.maxY - 1)) }
    #expect(seen, "the palette is at \(frame), the screens at \(NSScreen.screens.map(\.visibleFrame))")
}
