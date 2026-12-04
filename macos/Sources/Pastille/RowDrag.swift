// SPDX-License-Identifier: MIT
// Dragging a copy out of the palette's list (TASK-16): a press becomes a drag once the pointer moves,
// and what is dragged carries the copy as pasting it would write it, plus the row it came from, for
// a drop on a board or in its own board.

import AppKit
import PastilleKit

/// A press on a row: a click when the button comes up, or a drag once the pointer moves far enough.
struct PressTracker {
    enum Release: Equatable {
        case click(Int)
        case dragged
    }

    /// How far, in points, the pointer moves with the button down before a press becomes a drag.
    static let threshold: CGFloat = 5
    private var start: (row: Int, point: CGPoint)?
    private(set) var isDragging = false

    mutating func down(row: Int, at point: CGPoint) {
        start = (row, point)
        isDragging = false
    }

    /// The row whose drag this move starts, if it starts one.
    mutating func moved(to point: CGPoint) -> Int? {
        guard let start, !isDragging, hypot(point.x - start.point.x, point.y - start.point.y) >= PressTracker.threshold else { return nil }
        isDragging = true
        return start.row
    }

    /// The button came up: the row clicked, or a drag that ended; nil when nothing was pressed.
    mutating func up() -> Release? {
        defer { (start, isDragging) = (nil, false) }
        guard let start else { return nil }
        return isDragging ? .dragged : .click(start.row)
    }
}

enum RowDrag {
    /// The palette's own type: the copy's place in the list, for a drop inside the palette.
    static let type = NSPasteboard.PasteboardType("io.github.perloudo.pastille.row")

    /// What a dragged copy carries: its files, its image or its text with its formats, as a paste writes
    /// them (Clipboard.write), and on the first item the copy's place in the list.
    static func items(index: Int, content: PasteContent, image: Data?) -> [NSPasteboardItem] {
        var items: [NSPasteboardItem]
        if let files = content.files, !files.isEmpty {
            items = files.map { path in
                let item = NSPasteboardItem()
                item.setString(URL(fileURLWithPath: path).absoluteString, forType: .fileURL)
                return item
            }
        } else if let image {
            let item = NSPasteboardItem()
            item.setData(image, forType: .png)
            items = [item]
        } else {
            let item = NSPasteboardItem()
            item.setString(content.text ?? "", forType: .string)
            if let html = content.html { item.setString(html, forType: .html) }
            if let rtf = content.rtf { item.setData(Data(rtf.utf8), forType: .rtf) }
            items = [item]
        }
        items[0].setString(String(index), forType: type)
        return items
    }

    static func index(in item: NSPasteboardItem) -> Int? { item.string(forType: type).flatMap { Int($0) } }

    /// The dragged copy's place in the list, when the drag came from the palette.
    static func index(in pasteboard: NSPasteboard) -> Int? { pasteboard.pasteboardItems?.first.flatMap { index(in: $0) } }
}

/// The boards a dragged copy can be dropped on, shown over the search field while it is dragged.
final class BoardDropBar: NSStackView {
    var onDrop: (String, Int) -> Void = { _, _ in }

    init() {
        super.init(frame: .zero)
        orientation = .horizontal
        spacing = 6
        edgeInsets = NSEdgeInsets(top: 4, left: 8, bottom: 4, right: 8)
        wantsLayer = true
        layer?.cornerRadius = 10
        isHidden = true
    }

    required init?(coder: NSCoder) { fatalError("not from a nib") }

    var boards: [String] { arrangedSubviews.compactMap { ($0 as? BoardDropTarget)?.board } }

    func show(_ boards: [ViewModel.Board.Choice]) {
        clear()
        for board in boards {
            let target = BoardDropTarget(board: board.id, label: board.label)
            target.onDrop = { [weak self] id, index in self?.drop(id, index) }
            addArrangedSubview(target)
        }
        isHidden = boards.isEmpty
        layer?.backgroundColor = layerColor(NSColor.windowBackgroundColor)
    }

    func clear() {
        arrangedSubviews.forEach { $0.removeFromSuperview() }
        isHidden = true
    }

    /// A copy (its place in the list) dropped on board `id`, read from the drag's pasteboard.
    func accept(_ pasteboard: NSPasteboard, on id: String) -> Bool {
        guard boards.contains(id), let index = RowDrag.index(in: pasteboard) else { return false }
        drop(id, index)
        return true
    }

    private func drop(_ id: String, _ index: Int) {
        clear()
        onDrop(id, index)
    }
}

/// One board to drop a dragged copy on: it lights up while the copy is over it.
final class BoardDropTarget: NSTextField {
    let board: String
    var onDrop: (String, Int) -> Void = { _, _ in }

    init(board: String, label: String) {
        self.board = board
        super.init(frame: .zero)
        stringValue = label
        isEditable = false
        isSelectable = false
        isBordered = false
        drawsBackground = false
        font = .systemFont(ofSize: 12, weight: .medium)
        wantsLayer = true
        layer?.cornerRadius = 8
        registerForDraggedTypes([RowDrag.type])
        light(false)
    }

    required init?(coder: NSCoder) { fatalError("not from a nib") }

    private func light(_ on: Bool) {
        layer?.backgroundColor = layerColor(on ? Style.accent.withAlphaComponent(0.4) : Style.marked)
    }

    override func draggingEntered(_ sender: NSDraggingInfo) -> NSDragOperation {
        guard RowDrag.index(in: sender.draggingPasteboard) != nil else { return [] }
        light(true)
        return .copy
    }

    override func draggingExited(_ sender: NSDraggingInfo?) { light(false) }

    override func performDragOperation(_ sender: NSDraggingInfo) -> Bool {
        light(false)
        guard let index = RowDrag.index(in: sender.draggingPasteboard) else { return false }
        onDrop(board, index)
        return true
    }
}
