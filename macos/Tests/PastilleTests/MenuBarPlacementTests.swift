import AppKit
import Testing
@testable import Pastille

// The frames measured on a 1728 × 1117 screen with a notch (menu bar 37 pt high).
private let main = NSRect(x: 0, y: 0, width: 1728, height: 1117)
private let visible = NSRect(x: 0, y: 0, width: 1728, height: 1080)
private let bar: CGFloat = 37
private let size = Palette.size
/// The icon in its place, in the menu bar.
private let placed = NSRect(x: 1034, y: 1087.5, width: 22, height: 22)
/// The same icon while the menu bar hides: just above the screen.
private let hidden = NSRect(x: 1034, y: 1124.5, width: 22, height: 22)
/// The icon just after launch, before the menu bar places it: below the main screen.
private let unplaced = NSRect(x: 8, y: -29.5, width: 22, height: 22)

@Test func anIconInTheMenuBarBelongsToItsScreen() {
    #expect(StatusItem.menuBar(of: placed, among: [(main, bar)]) == 0)
}

@Test func anIconAboveAHiddenMenuBarBelongsToTheScreenBelowIt() {
    #expect(StatusItem.menuBar(of: hidden, among: [(main, bar)]) == 0)
    let above = NSRect(x: 0, y: 1117, width: 1728, height: 1117)
    #expect(StatusItem.menuBar(of: hidden, among: [(above, bar), (main, bar)]) == 1)
}

@Test func anIconNotPlacedYetBelongsToNoScreen() {
    #expect(StatusItem.menuBar(of: unplaced, among: [(main, bar)]) == nil)
}

@Test func thePaletteHangsUnderItsIcon() {
    let origin = Palette.origin(of: size, under: placed, screen: main, visible: visible, bar: bar)
    #expect(origin == NSPoint(x: placed.midX - size.width / 2, y: placed.minY - size.height - 6))
}

@Test func underAHiddenMenuBarThePaletteStaysBelowTheNotch() {
    let origin = Palette.origin(of: size, under: hidden, screen: main, visible: main, bar: bar)
    #expect(origin.y + size.height == main.maxY - bar - 6)
}

@Test func thePaletteStaysInsideTheVisibleArea() {
    let corner = NSRect(x: 1700, y: 1087.5, width: 22, height: 22)
    let origin = Palette.origin(of: size, under: corner, screen: main, visible: visible, bar: bar)
    #expect(origin.x == visible.maxX - size.width - 6)
}

// A second screen, right of the main one, without the icon (TASK-11).
private let side = NSRect(x: 1728, y: 0, width: 2560, height: 1440)

@Test func thePaletteOpensOnTheScreenOfTheActiveWindowOrElseThePointers() {
    let screens = [main, side]
    let window = NSRect(x: 2000, y: 200, width: 800, height: 600)
    #expect(Palette.screenIndex(window: window, pointer: NSPoint(x: 10, y: 10), among: screens) == 1, "the window wins")
    #expect(Palette.screenIndex(window: nil, pointer: NSPoint(x: 2000, y: 10), among: screens) == 1, "no window: the pointer")
    #expect(Palette.screenIndex(window: nil, pointer: NSPoint(x: 10, y: main.maxY), among: screens) == 0, "the pointer at the top edge")
    let unplugged = NSRect(x: 5000, y: 0, width: 100, height: 100)
    #expect(Palette.screenIndex(window: unplugged, pointer: NSPoint(x: 2000, y: 10), among: screens) == 1,
            "a window on a screen gone: the pointer")
    #expect(Palette.screenIndex(window: nil, pointer: NSPoint(x: -500, y: -500), among: screens) == nil)
}

@Test func onAScreenWithoutTheIconThePaletteHangsAtTheTopInTheMiddle() {
    let sideVisible = NSRect(x: 1728, y: 0, width: 2560, height: 1415)
    let origin = Palette.origin(of: size, atTopOf: sideVisible)
    #expect(origin == NSPoint(x: sideVisible.midX - size.width / 2, y: sideVisible.maxY - size.height - 6))
    let short = NSRect(x: 0, y: 0, width: 800, height: 400)
    #expect(Palette.origin(of: size, atTopOf: short).y + size.height == short.maxY, "a screen shorter than the palette: from its top")
}
