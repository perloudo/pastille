import AppKit
import Foundation
import Testing
@testable import Pastille
@testable import PastilleKit

// The palette fades in and out, under 100 ms, and nothing waits for the fade (TASK-12): opened, it is
// on screen, drawn and taking the keys at once while its picture fades in; closed, the panel itself
// goes at once (the keyboard back to the app in front, ⌘V pressed 50 ms later lands there) and only
// a picture of it, which takes no keys and no clicks, fades out. The palette is opened for real here.

/// The windows other than the panel, on screen, faded out of the way: the closing fade's picture.
@MainActor private func fading(besides panel: NSWindow) -> [NSWindow] {
    NSApp.windows.filter { $0 !== panel && $0.isVisible && $0.ignoresMouseEvents && !$0.canBecomeKey }
}

/// The fade with Reduce motion off, whatever the machine's own setting (CI runners may have it on).
@MainActor private func withMotion(_ body: () throws -> Void) rethrows {
    let system = Palette.reducesMotion
    if system() { print("Reduce motion is on here: the fade tests turn it off for themselves") }
    Palette.reducesMotion = { false }
    defer { Palette.reducesMotion = system }
    try body()
}

@MainActor @Test func thePaletteFadesInWithoutMakingAnythingWait() throws { try withMotion {
    let (palette, _) = try hiddenPalette(count: 5)
    defer { palette.close() }
    palette.open(under: nil)
    let panel = palette.debugPanel
    #expect(panel.isVisible, "on screen at once")
    #expect(panel.alphaValue < 1, "no fade in: the panel is opaque from the start")
    spin(0.15)
    #expect(panel.alphaValue == 1, "the fade in lasts more than 100 ms")
} }

@MainActor @Test func thePaletteFadesOutAfterItIsGone() throws { try withMotion {
    let (palette, _) = try hiddenPalette(count: 5)
    palette.open(under: nil)
    spin(0.15)
    let panel = palette.debugPanel
    palette.close()
    #expect(!panel.isVisible, "the panel stays while it fades: it would keep the keys")
    let pictures = fading(besides: panel)
    #expect(pictures.count == 1, "no picture fading out")
    spin(0.15)
    #expect(fading(besides: panel).isEmpty, "the fade out lasts more than 100 ms")
} }

/// With Reduce motion on, there is no fade at all: opened, the panel is opaque at once; closed, no
/// picture is left fading.
@MainActor @Test func reduceMotionRemovesTheFade() throws {
    let system = Palette.reducesMotion
    Palette.reducesMotion = { true }
    defer { Palette.reducesMotion = system }
    let (palette, _) = try hiddenPalette(count: 5)
    palette.open(under: nil)
    let panel = palette.debugPanel
    #expect(panel.alphaValue == 1)
    palette.close()
    #expect(fading(besides: panel).isEmpty)
}

/// The fade is under 100 ms.
@Test func theFadeIsShort() {
    #expect(Palette.fadeSeconds < 0.1)
}
