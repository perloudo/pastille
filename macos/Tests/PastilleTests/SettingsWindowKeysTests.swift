import AppKit
import Testing
@testable import Pastille

// Pastille has no menu, so no File → Close brings ⌘W: the settings' window answers it itself (TASK-23).

@MainActor private func key(_ characters: String, _ flags: NSEvent.ModifierFlags, in window: NSWindow) throws -> NSEvent {
    try #require(NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: flags, timestamp: 0,
                                  windowNumber: window.windowNumber, context: nil, characters: characters,
                                  charactersIgnoringModifiers: characters, isARepeat: false, keyCode: 13))
}

@MainActor @Test func commandWClosesTheSettingsWindow() throws {
    _ = NSApplication.shared
    let window = SettingsKeyWindow(contentRect: NSRect(x: -10_000, y: -10_000, width: 200, height: 100),
                                   styleMask: [.titled, .closable], backing: .buffered, defer: false)
    window.isReleasedWhenClosed = false
    window.orderFront(nil)
    #expect(window.isVisible)
    #expect(!window.performKeyEquivalent(with: try key("w", [.command, .shift], in: window)), "⇧⌘W is not ⌘W")
    #expect(window.isVisible)
    #expect(window.performKeyEquivalent(with: try key("w", .command, in: window)))
    #expect(!window.isVisible)
}
