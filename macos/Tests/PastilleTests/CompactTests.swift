import AppKit
import Testing
@testable import Pastille
@testable import PastilleKit

// Compact mode (TASK-22): lower rows with the title alone, a third more copies in sight.

@MainActor @Test func compactModeShowsAThirdMoreRowsTheTitleAloneAndAsWide() throws {
    let (palette, host) = try hiddenPalette(count: 300)
    palette.debugDisplay()
    let normal = palette.debugRowsInSight
    let normalTitle = try #require(palette.debugCells.compactMap { $0 as? ItemCell }.first).debugTitleWidth
    #expect(try !host.view().compact)

    var settings = Settings.defaults(lang: "en")
    settings.compact = true
    host.saveSettings(settings)
    spin(0.3)
    #expect(try host.view().compact)
    palette.debugRender()
    palette.debugDisplay()
    let cells = palette.debugCells.compactMap { $0 as? ItemCell }
    #expect(!cells.isEmpty)
    #expect(cells.allSatisfy { $0.frame.height == Style.compactRowHeight && !$0.debugShowsDetail })
    #expect(palette.debugRowsInSight * 10 >= normal * 13, "\(palette.debugRowsInSight) rows in sight, \(normal) before")
    #expect(try #require(cells.first).debugTitleWidth >= normalTitle - 1, "the title is not cut shorter")

    settings.compact = false
    host.saveSettings(settings)
    spin(0.3)
    palette.debugRender()
    palette.debugDisplay()
    #expect(palette.debugCells.compactMap { $0 as? ItemCell }.allSatisfy { $0.frame.height == Style.rowHeight })
}
