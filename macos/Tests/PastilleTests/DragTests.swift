import AppKit
import Testing
@testable import Pastille
@testable import PastilleKit

// Drag and drop in the palette (TASK-16): a row pastes when the button comes up, so that a press can
// become a drag; dragged, a copy shows the boards to drop it on, reorders a board, or goes to an app.

@Test func aRowPastesWhenTheButtonComesUpUnlessItWasDragged() {
    var press = PressTracker()
    press.down(row: 3, at: CGPoint(x: 100, y: 100))
    #expect(press.moved(to: CGPoint(x: 103, y: 100)) == nil, "a tremor is not a drag")
    #expect(press.up() == .click(3))
    #expect(press.up() == nil, "nothing pressed")
    press.down(row: 2, at: .zero)
    #expect(press.moved(to: CGPoint(x: 0, y: 10)) == 2)
    #expect(press.isDragging)
    #expect(press.moved(to: CGPoint(x: 0, y: 40)) == nil, "started once")
    #expect(press.up() == .dragged)
}

@MainActor private func mouse(_ type: NSEvent.EventType, at row: Int, in table: NSTableView) throws -> NSEvent {
    let rect = table.rect(ofRow: row)
    let point = table.convert(NSPoint(x: rect.midX, y: rect.midY), to: nil)
    return try #require(NSEvent.mouseEvent(with: type, location: point, modifierFlags: [], timestamp: 0,
                                           windowNumber: table.window?.windowNumber ?? 0, context: nil, eventNumber: 0,
                                           clickCount: 1, pressure: type == .leftMouseUp ? 0 : 1))
}

@MainActor @Test func theListPastesOnMouseUpNotOnMouseDown() throws {
    let (palette, _) = try hiddenPalette(count: 5)
    palette.debugDisplay()
    let list = try #require(palette.debugList as? RowList)
    var clicked: [Int] = []
    list.onClick = { index, _, _ in clicked.append(index) }
    let table = list.debugTable
    let row = try #require((0..<table.numberOfRows).first { if case .item = list.debugRow($0) { true } else { false } })
    table.mouseDown(with: try mouse(.leftMouseDown, at: row, in: table))
    #expect(clicked.isEmpty, "the button going down pastes nothing")
    table.mouseUp(with: try mouse(.leftMouseUp, at: row, in: table))
    #expect(clicked.count == 1, "the button coming up pastes")
}

@Test func aCopyDraggedOutCarriesItsFormatsAndItsRow() throws {
    let text = RowDrag.items(index: 4, content: PasteContent(text: "hi", html: "<b>hi</b>"), image: nil)
    #expect(text.count == 1)
    #expect(text[0].string(forType: .string) == "hi")
    #expect(text[0].string(forType: .html) == "<b>hi</b>")
    #expect(RowDrag.index(in: text[0]) == 4)
    let files = RowDrag.items(index: 1, content: PasteContent(files: ["/tmp/a.txt", "/tmp/b c.txt"]), image: nil)
    #expect(files.compactMap { $0.string(forType: .fileURL) } == ["file:///tmp/a.txt", "file:///tmp/b%20c.txt"])
    let png = Data([0x89, 0x50, 0x4E, 0x47])
    let image = RowDrag.items(index: 0, content: PasteContent(imagePath: "/x.png"), image: png)
    #expect(image.first?.data(forType: .png) == png)
}

@MainActor private func pasteboard(carrying index: Int) -> NSPasteboard {
    let board = NSPasteboard(name: .init("pastille-drag-test-\(UUID().uuidString)"))
    board.clearContents()
    board.writeObjects(RowDrag.items(index: index, content: PasteContent(text: "x"), image: nil))
    return board
}

@MainActor private func titles(_ host: PaletteHost) throws -> [String] {
    try host.view().rows.compactMap { if case .item(let item) = $0 { item.title } else { nil } }
}

@MainActor @Test func aCopyDroppedOnABoardIsPinnedThereAndTheBoardsGoAway() throws {
    let (palette, host) = try hiddenPalette(count: 5)
    palette.debugRender()
    let second = try titles(host)[1]
    palette.debugBeginDrag(index: 1)
    #expect(palette.debugDropBoards.contains("favoris"), "\(palette.debugDropBoards)")
    #expect(palette.debugDrop(on: "favoris", pasteboard(carrying: 1)))
    #expect(palette.debugDropBoards.isEmpty, "the boards go once the copy is dropped")
    host.setTab("boards")
    host.setBoard("favoris")
    #expect(try titles(host).contains(second))
}

@MainActor @Test func copiesReorderInTheirBoardByDraggingAndCommandZUndoes() throws {
    let (palette, host) = try hiddenPalette(count: 5)
    for index in 0..<3 { host.pinToBoard(index, "favoris") }
    host.setTab("boards")
    host.setBoard("favoris")
    palette.debugRender()
    let before = try titles(host)
    #expect(before.count == 3)
    let list = try #require(palette.debugList as? RowList)
    let rows = (0..<list.debugTable.numberOfRows).filter { if case .item = list.debugRow($0) { true } else { false } }
    // The last copy dropped above the first.
    #expect(list.acceptMove(pasteboard(carrying: 2), above: rows[0]))
    #expect(try titles(host) == [before[2], before[0], before[1]])
    #expect(host.key(Press(key: "z", meta: true)))
    #expect(try titles(host) == before)
    // Not in the history, where the order is the time's.
    host.setTab("history")
    palette.debugRender()
    #expect(!list.acceptMove(pasteboard(carrying: 2), above: rows[0]))
}
