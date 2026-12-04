import AppKit
import Testing
@testable import Pastille

// Dark mode and Increase contrast, followed while Pastille runs (TASK-23): the palette's own colours
// are dynamic, and a layer is painted again in the appearance of its view.

@MainActor @Test func increaseContrastDrawsThePalettesLinesAndFocusStronger() throws {
    let shades: [(Bool, Bool) -> NSColor] = [Style.lineColor(dark:highContrast:), Style.softColor(dark:highContrast:), Style.markedColor(dark:highContrast:)]
    for shade in shades {
        for dark in [false, true] {
            #expect(shade(dark, true).alphaComponent > shade(dark, false).alphaComponent)
        }
    }
    // The high-contrast names come from bestMatch while Increase contrast is on.
    #expect(Style.tone(NSAppearance.Name.accessibilityHighContrastDarkAqua) == (dark: true, highContrast: true))
    #expect(Style.tone(NSAppearance.Name.accessibilityHighContrastAqua) == (dark: false, highContrast: true))
    #expect(Style.tone(NSAppearance.Name.darkAqua) == (dark: true, highContrast: false))
    #expect(Style.tone(NSAppearance.Name.aqua) == (dark: false, highContrast: false))
    #expect(try Style.tone(#require(NSAppearance(named: .darkAqua))) == (dark: true, highContrast: false))
}

@MainActor @Test func aLayerColourFollowsTheViewsAppearance() throws {
    let view = NSView()
    view.appearance = NSAppearance(named: .darkAqua)
    let onDark = try #require(view.layerColor(Style.soft)?.components)
    view.appearance = NSAppearance(named: .aqua)
    let onLight = try #require(view.layerColor(Style.soft)?.components)
    #expect(onDark[0] > 0.9, "white, faded, on dark")
    #expect(onLight[0] < 0.2, "near black, faded, on light")
    #expect(view.layerColor(nil) == nil)
}
