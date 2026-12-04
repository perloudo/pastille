// SPDX-License-Identifier: MIT
// The list of the palette: sections and copies as the view describes them. The pointer
// focuses a row, a click acts on it (⇧ and ⌘ select), and the focused row stays in sight.
// Only the rows on screen are built: the palette sends a window of them, and the list asks for
// the others page by page as they scroll into sight.

import AppKit
import PastilleKit

final class RowList: NSScrollView, NSTableViewDataSource, NSTableViewDelegate {
    private let table = ClickTable()
    /// The rows built so far, by row, and how many rows the whole list has.
    private var rows: [Int: ViewRow] = [:]
    private var rowCount = 0
    /// The rows the palette sent with its drawing, kept; and the pages asked for since, oldest first,
    /// a few kept: scrolling 10,000 copies keeps the rows around those in sight, not all of them (TASK-7).
    private var sent = 0..<0
    private var pages: [Int] = []
    private static let keptPages = 6
    private var sectionRows: Set<Int> = []
    /// Rows of the list as the palette's script last computed it, for rows scrolled into sight.
    var rowsAt: (Range<Int>) -> [ViewRow] = { _ in [] }
    private static let page = 40
    var onHover: (Int, NSView) -> Void = { _, _ in }
    var onClick: (Int, Bool, Bool) -> Void = { _, _, _ in }
    var onLeave: () -> Void = {}
    var thumbnail: (String) -> NSImage? = { _ in nil }
    /// Whether a redraw scrolls the focused row into sight: yes after a key, not after the pointer.
    var followsFocus = true

    override init(frame: NSRect) {
        super.init(frame: frame)
        let column = NSTableColumn(identifier: .init("row"))
        column.resizingMask = .autoresizingMask
        table.addTableColumn(column)
        table.headerView = nil
        table.backgroundColor = .clear
        table.intercellSpacing = .zero
        table.selectionHighlightStyle = .none
        table.columnAutoresizingStyle = .uniformColumnAutoresizingStyle
        table.style = .plain
        table.dataSource = self
        table.delegate = self
        table.onClick = { [weak self] row, event in
            guard let self, let index = self.row(row)?.index else { return }
            let flags = event.modifierFlags
            self.onClick(index, flags.contains(.shift), flags.contains(.command))
        }
        table.onMove = { [weak self] row in
            guard let self, let index = self.row(row)?.index,
                  let cell = self.table.view(atColumn: 0, row: row, makeIfNecessary: false) else { return }
            self.onHover(index, cell)
        }
        table.onExit = { [weak self] in self?.onLeave() }
        documentView = table
        drawsBackground = false
        hasVerticalScroller = true
        autohidesScrollers = true
        contentInsets = NSEdgeInsets(top: 4, left: 6, bottom: 6, right: 6)
    }

    required init?(coder: NSCoder) { fatalError("not from a nib") }

    /// The rows the palette needs drawn: a window of them, from `from`, in a list of `count` rows.
    func show(_ window: [ViewRow], from: Int, count: Int, sections: [Int], focusRow: Int) {
        let changedShape = count != rowCount || Set(sections) != sectionRows
            || window.enumerated().contains { offset, next in rows[from + offset].map { !sameShape($0, next) } ?? true }
        rowCount = count
        sectionRows = Set(sections)
        rows = Dictionary(uniqueKeysWithValues: window.enumerated().map { (from + $0.offset, $0.element) })
        sent = from..<from + window.count
        pages = []
        if changedShape {
            table.reloadData()
        } else if !window.isEmpty {
            table.reloadData(forRowIndexes: IndexSet(integersIn: from..<from + window.count), columnIndexes: IndexSet(integer: 0))
        }
        if followsFocus, focusRow >= 0, focusRow < rowCount { table.scrollRowToVisible(focusRow) }
    }

    /// The rows to ask for at the next drawing: those on screen, and a page around them.
    var wantedRows: Range<Int> {
        let visible = table.rows(in: table.visibleRect)
        let first = max(0, visible.location - RowList.page / 2)
        return first..<(first + max(visible.length, 15) + RowList.page)
    }

    /// A row, built now if it was not sent with the drawing.
    private func row(_ row: Int) -> ViewRow? {
        guard row >= 0, row < rowCount else { return nil }
        if let built = rows[row] { return built }
        let start = row / RowList.page * RowList.page
        for (offset, fetched) in rowsAt(start..<min(rowCount, start + RowList.page)).enumerated() { rows[start + offset] = fetched }
        pages.append(start)
        if pages.count > RowList.keptPages {
            let oldest = pages.removeFirst()
            for index in oldest..<oldest + RowList.page where !sent.contains(index) && !pages.contains(index / RowList.page * RowList.page) {
                rows[index] = nil
            }
        }
        return rows[row]
    }

    /// The focused copy's image and its row, when it has one.
    func focusedImage() -> (path: String, cell: NSView)? {
        guard let row = rows.first(where: { isFocused($0.value) })?.key, case .item(let item) = rows[row], let path = item.imagePath,
              let cell = table.view(atColumn: 0, row: row, makeIfNecessary: true) else { return nil }
        return (path, cell)
    }

    func imagePath(at index: Int) -> String? {
        for row in rows.values { if case .item(let item) = row, item.index == index { return item.imagePath } }
        return nil
    }

    private func isFocused(_ row: ViewRow) -> Bool {
        switch row {
        case .item(let i): return i.focused
        case .section: return false
        }
    }

    private func sameShape(_ a: ViewRow, _ b: ViewRow) -> Bool {
        switch (a, b) {
        case (.section(let x), .section(let y)): return x == y
        case (.item(let x), .item(let y)): return x.id == y.id
        default: return false
        }
    }

    /// For tests: the rows in sight now, and for each whether it is drawn complete (a cell, and an image
    /// row with its thumbnail), with the pixels of that thumbnail.
    var debugRowsInSight: [(complete: Bool, thumbnailPixels: Int?)] {
        let visible = table.rows(in: table.visibleRect)
        return (visible.location..<visible.location + visible.length).map { index in
            guard let view = table.view(atColumn: 0, row: index, makeIfNecessary: false) else { return (false, nil) }
            guard case .item(let item)? = row(index), item.imagePath != nil, let cell = view as? ItemCell else { return (true, nil) }
            let pixels = cell.debugThumbnailPixels
            return (pixels != nil, pixels)
        }
    }

    /// The copies in sight now, by id, for the scroll test.
    var debugIdsInSight: [String] {
        let visible = table.rows(in: table.visibleRect)
        return (visible.location..<visible.location + visible.length).compactMap { index in
            if case .item(let item)? = row(index) { return item.id }
            return nil
        }
    }

    /// How many rows the list holds built, for the scroll test.
    var debugRowsHeld: Int { rows.count }

    /// The height of the whole list, for tests that scroll it to its end.
    var debugContentHeight: CGFloat { table.frame.height }

    /// The cells on screen now, for tests.
    var debugCells: [NSView] {
        (0..<table.numberOfRows).compactMap { table.view(atColumn: 0, row: $0, makeIfNecessary: false) }
    }

    /// Cells of rows the table let go, used again: the table did not reuse its own, and making a
    /// cell (its fields, layers and constraints) was most of what drawing a list cost.
    private var spareCells: [ItemCell] = []

    func tableView(_ tableView: NSTableView, didRemove rowView: NSTableRowView, forRow row: Int) {
        if let cell = rowView.view(atColumn: 0) as? ItemCell {
            cell.removeFromSuperview()
            spareCells.append(cell)
        }
    }

    func numberOfRows(in tableView: NSTableView) -> Int { rowCount }

    func tableView(_ tableView: NSTableView, heightOfRow row: Int) -> CGFloat {
        sectionRows.contains(row) ? Style.sectionHeight : Style.rowHeight
    }

    func tableView(_ tableView: NSTableView, shouldSelectRow row: Int) -> Bool { false }

    func tableView(_ tableView: NSTableView, viewFor tableColumn: NSTableColumn?, row: Int) -> NSView? {
        switch self.row(row) {
        case nil:
            return nil
        case .section(let title)?:
            let cell = tableView.makeView(withIdentifier: .init("section"), owner: nil) as? SectionCell ?? SectionCell()
            cell.identifier = .init("section")
            cell.show(title)
            return cell
        case .item(let item)?:
            let cell = spareCells.popLast() ?? ItemCell()
            cell.show(item, thumbnail: item.imagePath.flatMap(thumbnail))
            return cell
        }
    }
}

/// A table that reports clicks with their modifiers, and where the pointer moves.
final class ClickTable: NSTableView {
    var onClick: (Int, NSEvent) -> Void = { _, _ in }
    var onMove: (Int) -> Void = { _ in }
    var onExit: () -> Void = {}
    private var lastRow = -1

    override func updateTrackingAreas() {
        super.updateTrackingAreas()
        trackingAreas.forEach(removeTrackingArea)
        addTrackingArea(NSTrackingArea(rect: bounds, options: [.mouseMoved, .mouseEnteredAndExited, .activeAlways, .inVisibleRect],
                                       owner: self, userInfo: nil))
    }

    override func mouseMoved(with event: NSEvent) {
        let row = self.row(at: convert(event.locationInWindow, from: nil))
        guard row != lastRow else { return }
        lastRow = row
        if row >= 0 { onMove(row) }
    }

    override func mouseExited(with event: NSEvent) {
        lastRow = -1
        onExit()
    }

    override func mouseDown(with event: NSEvent) {
        let row = self.row(at: convert(event.locationInWindow, from: nil))
        if row >= 0 { onClick(row, event) }
    }
}

extension Array {
    subscript(safe index: Int) -> Element? { indices.contains(index) ? self[index] : nil }
}
