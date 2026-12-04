// SPDX-License-Identifier: MIT
// What opens over the list, one at a time, as the palette's code describes it: the ⌘K actions and
// the boards (a filter and a list), the preview, the editor, the Accessibility card. And the bar
// of the Boards tab, and the larger look at an image under the pointer.

import AppKit
import PastilleKit

/// The Boards tab's bar: which board, a new one, and a snippet to add (or the search a saved board runs).
final class BoardBar: NSStackView, NSTextFieldDelegate {
    private let popup = NSPopUpButton()
    private let keys = NSTextField(labelWithString: "")
    private let saved = NSTextField(labelWithString: "")
    private let snippet = NSTextField()
    private var boards: [ViewModel.Board.Choice] = []
    var onPick: (String) -> Void = { _ in }
    var onNew: () -> Void = {}
    var onSnippet: (String) -> Void = { _ in }

    init() {
        super.init(frame: .zero)
        orientation = .horizontal
        spacing = 8
        popup.controlSize = .small
        popup.font = .systemFont(ofSize: 12, weight: .semibold)
        popup.isBordered = false
        popup.target = self
        popup.action = #selector(picked)
        keys.font = .monospacedSystemFont(ofSize: 10.5, weight: .medium)
        keys.textColor = .tertiaryLabelColor
        saved.font = .systemFont(ofSize: 12)
        saved.textColor = .secondaryLabelColor
        saved.lineBreakMode = .byTruncatingTail
        snippet.font = .systemFont(ofSize: 12)
        snippet.isBordered = false
        snippet.drawsBackground = false
        snippet.focusRingType = .none
        snippet.delegate = self
        for v in [popup, keys, saved, snippet] { addArrangedSubview(v) }
        isHidden = true
    }

    required init?(coder: NSCoder) { fatalError("not from a nib") }

    func show(_ board: ViewModel.Board?) {
        isHidden = board == nil
        guard let board else { return }
        if boards != board.boards {
            boards = board.boards
            popup.removeAllItems()
            board.boards.forEach { popup.addItem(withTitle: $0.label) }
            popup.menu?.addItem(.separator())
            popup.addItem(withTitle: board.newLabel)
        }
        popup.selectItem(at: board.boards.firstIndex { $0.id == board.active } ?? 0)
        keys.stringValue = board.keys
        saved.isHidden = board.saved == nil
        saved.stringValue = board.saved ?? ""
        snippet.isHidden = board.saved != nil
        snippet.placeholderString = board.snippetPlaceholder
    }

    /// The snippet field has the keyboard: only Escape is the palette's there.
    func isTyping(in window: NSWindow) -> Bool {
        !isHidden && !snippet.isHidden && window.firstResponder === snippet.currentEditor()
    }

    @objc private func picked() {
        let index = popup.indexOfSelectedItem
        if let board = boards[safe: index] { onPick(board.id) } else { onNew() }
    }

    func control(_ control: NSControl, textView: NSTextView, doCommandBy selector: Selector) -> Bool {
        guard selector == #selector(NSResponder.insertNewline(_:)), !snippet.stringValue.trimmingCharacters(in: .whitespaces).isEmpty
        else { return false }
        onSnippet(snippet.stringValue)
        snippet.stringValue = ""
        return true
    }
}

final class OverlayView: NSVisualEffectView, NSTextFieldDelegate, NSTextViewDelegate, NSTableViewDataSource, NSTableViewDelegate {
    private let title = NSTextField(labelWithString: "")
    private let keys = NSTextField(labelWithString: "")
    private let filter = NSTextField()
    /// The password of a backup (TASK-38): masked, its text never copied out of the field.
    private let secret = NSSecureTextField()
    private let choicesTable = ClickTable()
    private let choicesScroll = NSScrollView()
    private let body = NSTextField(wrappingLabelWithString: "")
    private let image = NSImageView()
    private let swatch = NSView()
    private let editor = NSTextView()
    private let editorScroll = NSScrollView()
    private let openButton = NSButton(title: "", target: nil, action: nil)
    private let copyButton = NSButton(title: "", target: nil, action: nil)
    private var choices: [Overlay.Choice] = []
    private var chosen = 0
    private var focusTarget: NSView?
    private var arranged: String?
    private let note = NSTextField(labelWithString: "")
    var onQuery: (String) -> Void = { _ in }
    var onChoose: (Int) -> Void = { _ in }
    var onOpenAccess: () -> Void = {}
    var onCopyOnly: () -> Void = {}
    /// The two buttons of the card that holds back a risky command: don't paste (↵), paste anyway.
    var onCancel: () -> Void = {}
    var onProceed: () -> Void = {}
    /// The card's buttons are those of the risk card, not of the permission card.
    private var warning = false
    var thumbnail: (String) -> NSImage? = { _ in nil }

    override init(frame: NSRect) {
        super.init(frame: frame)
        material = .popover
        state = .active
        blendingMode = .withinWindow
        title.font = .systemFont(ofSize: 13, weight: .semibold)
        keys.font = .monospacedSystemFont(ofSize: 10.5, weight: .medium)
        keys.textColor = .tertiaryLabelColor
        filter.font = .systemFont(ofSize: 15)
        filter.isBordered = false
        filter.drawsBackground = false
        filter.focusRingType = .none
        filter.delegate = self
        secret.font = .systemFont(ofSize: 15)
        secret.isBordered = false
        secret.drawsBackground = false
        secret.focusRingType = .none
        secret.delegate = self
        let column = NSTableColumn(identifier: .init("choice"))
        choicesTable.addTableColumn(column)
        choicesTable.headerView = nil
        choicesTable.backgroundColor = .clear
        choicesTable.intercellSpacing = .zero
        choicesTable.rowHeight = 32
        choicesTable.selectionHighlightStyle = .none
        choicesTable.columnAutoresizingStyle = .uniformColumnAutoresizingStyle
        choicesTable.style = .plain
        choicesTable.dataSource = self
        choicesTable.delegate = self
        choicesTable.onClick = { [weak self] row, _ in self?.onChoose(row) }
        choicesScroll.documentView = choicesTable
        choicesScroll.drawsBackground = false
        choicesScroll.hasVerticalScroller = true
        choicesScroll.autohidesScrollers = true
        body.textColor = .secondaryLabelColor
        body.isSelectable = true
        // An image smaller than the sheet is shown at its size, never blown up.
        image.imageScaling = .scaleProportionallyDown
        // An image or a text, however large, fits the palette: it never pushes the window out.
        for v in [image, body] as [NSView] {
            v.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
            v.setContentCompressionResistancePriority(.defaultLow, for: .vertical)
        }
        swatch.wantsLayer = true
        swatch.layer?.cornerRadius = 8
        swatch.heightAnchor.constraint(equalToConstant: 120).isActive = true
        note.font = .systemFont(ofSize: 11)
        note.textColor = .tertiaryLabelColor
        editor.font = .monospacedSystemFont(ofSize: 12.5, weight: .regular)
        editor.isRichText = false
        editor.drawsBackground = false
        editor.delegate = self
        editor.textContainerInset = NSSize(width: 10, height: 10)
        editor.isVerticallyResizable = true
        editor.autoresizingMask = [.width]
        editorScroll.documentView = editor
        editorScroll.drawsBackground = false
        editorScroll.hasVerticalScroller = true
        for b in [openButton, copyButton] {
            b.bezelStyle = .rounded
            b.target = self
        }
        openButton.action = #selector(openAccess)
        openButton.keyEquivalent = "\r"
        copyButton.action = #selector(copyOnly)
    }

    required init?(coder: NSCoder) { fatalError("not from a nib") }

    func show(_ overlay: Overlay) {
        switch overlay {
        case .list(_, let title, let placeholder, let query, let index, let choices):
            self.title.stringValue = title
            filter.placeholderString = placeholder
            if filter.stringValue != query { filter.stringValue = query }
            self.choices = choices
            chosen = index
            choicesTable.reloadData()
            arrange("list") { stack([filter, rule(), choicesScroll], fill: choicesScroll, inset: 0) }
            if choices.indices.contains(index) { choicesTable.scrollRowToVisible(index) }
            focusTarget = filter
        case .preview(let title, let keys, let preview):
            self.title.stringValue = title
            self.keys.stringValue = keys
            let views = fill(preview)
            arrange("preview \(views.map { $0 === image ? "image" : $0 === swatch ? "swatch" : "body" })") {
                stack([header()] + views, fill: views.last, inset: 14)
            }
            focusTarget = nil
        case .edit(let title, let hint, let text):
            self.title.stringValue = title
            keys.stringValue = hint
            if editor.string != text { editor.string = text }
            arrange("edit") { stack([header(), editorScroll], fill: editorScroll, inset: 0) }
            focusTarget = editor
        case .secret(let title, let hint, let empty):
            self.title.stringValue = title
            keys.stringValue = ""
            body.stringValue = hint
            body.font = .systemFont(ofSize: 12)
            if empty, !secret.stringValue.isEmpty { secret.stringValue = "" }
            arrange("secret") { stack([self.title, secret, rule(), body], fill: nil, inset: 18) }
            focusTarget = secret
        case .access(let title, let text, let open, let copy, let waiting):
            self.title.stringValue = title
            body.stringValue = text
            body.font = .systemFont(ofSize: 13)
            openButton.title = open
            copyButton.title = copy
            note.stringValue = waiting
            warning = false
            arrange("access") {
                stack([self.title, body, NSStackView(views: [openButton, copyButton]), note], fill: nil, inset: 18)
            }
            focusTarget = nil
        case .warn(let title, let text, let cancel, let proceed, let footnote):
            self.title.stringValue = title
            body.stringValue = text
            body.font = .systemFont(ofSize: 13)
            openButton.title = cancel
            copyButton.title = proceed
            note.stringValue = footnote
            warning = true
            arrange("warn") {
                stack([self.title, body, NSStackView(views: [openButton, copyButton]), note], fill: nil, inset: 18)
            }
            focusTarget = nil
        case .settings:
            break
        }
    }

    /// Lays the overlay out again only when its shape changes: a field rebuilt while it is typed in
    /// loses the keyboard, so the letters after the first went nowhere.
    private func arrange(_ shape: String, _ build: () -> Void) {
        guard shape != arranged else { return }
        arranged = shape
        subviews.forEach { $0.removeFromSuperview() }
        build()
    }

    /// The row of the list drawn tinted, as a person sees it.
    var drawnChoice: Int? {
        layoutSubtreeIfNeeded()
        return (0..<choicesTable.numberOfRows).first {
            (choicesTable.view(atColumn: 0, row: $0, makeIfNecessary: true) as? ChoiceCell)?.layer?.backgroundColor != nil
        }
    }

    /// Gives the keyboard to the overlay's field when it opens.
    func focus(in window: NSWindow) {
        if let target = focusTarget { window.makeFirstResponder(target) }
    }

    /// Puts `preview` in the sheet's views; returns those it shows under the header.
    private func fill(_ preview: CopyPreview) -> [NSView] {
        let mono = NSFont.monospacedSystemFont(ofSize: 12, weight: .regular)
        switch preview {
        case .text(let text, let found):
            body.attributedStringValue = Self.bold(found, in: NSAttributedString(string: text, attributes: [
                .font: NSFont.systemFont(ofSize: 13), .foregroundColor: NSColor.labelColor]), font: .boldSystemFont(ofSize: 13))
            return [body]
        case .code(let text, let marks, let found):
            body.attributedStringValue = Self.bold(found, in: Self.coloured(text, marks, font: mono),
                                                   font: .monospacedSystemFont(ofSize: 12, weight: .bold))
            return [body]
        case .colour(let colour):
            swatch.layer?.backgroundColor = NSColor(hex: colour)?.cgColor
            body.attributedStringValue = NSAttributedString(string: colour, attributes: [.font: mono, .foregroundColor: NSColor.labelColor])
            return [swatch, body]
        case .link(let url, let site):
            body.attributedStringValue = Self.lines([(site, .boldSystemFont(ofSize: 13), .labelColor), (url, mono, .secondaryLabelColor)])
            return [body]
        case .image(let path):
            image.image = thumbnail(path)
            return [image]
        case .file(let files):
            body.attributedStringValue = Self.lines(files.flatMap { file -> [(String, NSFont, NSColor)] in
                let size = Self.size(of: file.path).map { " · \($0)" } ?? ""
                return [(file.name, .boldSystemFont(ofSize: 13), .labelColor), (file.folder + size, .systemFont(ofSize: 11), .secondaryLabelColor)]
            })
            return [body]
        }
    }

    private static func colour(of token: CopyPreview.Token) -> NSColor {
        switch token {
        case .keyword: return .systemPink
        case .string: return .systemRed
        case .number: return .systemBlue
        case .comment: return .secondaryLabelColor
        }
    }

    /// The places a search found (TASK-59.5), in bold.
    static func bold(_ found: [Found], in text: NSAttributedString, font: NSFont) -> NSAttributedString {
        guard !found.isEmpty else { return text }
        let out = NSMutableAttributedString(attributedString: text)
        for place in found where place.from >= 0 && place.to <= out.length && place.from < place.to {
            out.addAttribute(.font, value: font, range: NSRange(location: place.from, length: place.to - place.from))
        }
        return out
    }

    private static func coloured(_ text: String, _ marks: [CopyPreview.CodeMark], font: NSFont) -> NSAttributedString {
        let out = NSMutableAttributedString(string: text, attributes: [.font: font, .foregroundColor: NSColor.labelColor])
        let length = out.length
        for mark in marks where mark.from >= 0 && mark.to <= length && mark.from < mark.to {
            out.addAttribute(.foregroundColor, value: colour(of: mark.token),
                             range: NSRange(location: mark.from, length: mark.to - mark.from))
        }
        return out
    }

    private static func lines(_ parts: [(String, NSFont, NSColor)]) -> NSAttributedString {
        let out = NSMutableAttributedString()
        for (i, (text, font, colour)) in parts.enumerated() {
            out.append(NSAttributedString(string: (i == 0 ? "" : "\n") + text, attributes: [.font: font, .foregroundColor: colour]))
        }
        return out
    }

    /// A file's size as the Finder writes it; nil for a folder or a file no longer there.
    private static func size(of path: String) -> String? {
        let values = try? URL(fileURLWithPath: path).resourceValues(forKeys: [.isRegularFileKey, .fileSizeKey])
        guard values?.isRegularFile == true, let bytes = values?.fileSize else { return nil }
        return ByteCountFormatter.string(fromByteCount: Int64(bytes), countStyle: .file)
    }

    /// For the tests: the text the sheet shows.
    var debugBodyText: String { body.stringValue }

    private func header() -> NSView {
        let row = NSStackView(views: [title, NSView(), keys])
        row.distribution = .fill
        return row
    }

    private func rule() -> NSBox {
        let box = NSBox()
        box.boxType = .separator
        return box
    }

    private func stack(_ views: [NSView], fill: NSView?, inset: CGFloat) {
        let stack = NSStackView(views: views)
        stack.orientation = .vertical
        stack.alignment = .leading
        stack.spacing = 10
        stack.edgeInsets = NSEdgeInsets(top: inset == 0 ? 0 : inset, left: inset, bottom: inset, right: inset)
        stack.translatesAutoresizingMaskIntoConstraints = false
        addSubview(stack)
        NSLayoutConstraint.activate([
            stack.topAnchor.constraint(equalTo: topAnchor),
            stack.leadingAnchor.constraint(equalTo: leadingAnchor),
            stack.trailingAnchor.constraint(equalTo: trailingAnchor),
            fill == nil ? stack.bottomAnchor.constraint(lessThanOrEqualTo: bottomAnchor) : stack.bottomAnchor.constraint(equalTo: bottomAnchor),
        ])
        for v in views where v !== filter {
            v.widthAnchor.constraint(equalTo: stack.widthAnchor, constant: -2 * inset).isActive = true
        }
        filter.widthAnchor.constraint(equalTo: stack.widthAnchor, constant: -28).isActive = views.contains(filter)
        if views.contains(filter) { stack.edgeInsets = NSEdgeInsets(top: 4, left: 14, bottom: 0, right: 0) }
        fill?.setContentHuggingPriority(.defaultLow, for: .vertical)
    }

    @objc private func openAccess() { warning ? onCancel() : onOpenAccess() }
    @objc private func copyOnly() { warning ? onProceed() : onCopyOnly() }

    func controlTextDidChange(_ obj: Notification) { onQuery((obj.object as? NSTextField)?.stringValue ?? filter.stringValue) }

    func textDidChange(_ notification: Notification) { onQuery(editor.string) }

    func numberOfRows(in tableView: NSTableView) -> Int { choices.count }

    func tableView(_ tableView: NSTableView, viewFor tableColumn: NSTableColumn?, row: Int) -> NSView? {
        let cell = ChoiceCell()
        cell.show(choices[row], chosen: row == chosen)
        return cell
    }
}

/// One row of an overlay's list: its label, its shortcut; the chosen one is tinted.
final class ChoiceCell: NSTableCellView {
    private let label = NSTextField(labelWithString: "")
    private let keys = NSTextField(labelWithString: "")

    init() {
        super.init(frame: .zero)
        wantsLayer = true
        keys.font = .monospacedSystemFont(ofSize: 10.5, weight: .medium)
        keys.textColor = .tertiaryLabelColor
        label.lineBreakMode = .byTruncatingTail
        for v in [label, keys] {
            v.translatesAutoresizingMaskIntoConstraints = false
            addSubview(v)
        }
        NSLayoutConstraint.activate([
            label.leadingAnchor.constraint(equalTo: leadingAnchor, constant: 14),
            label.centerYAnchor.constraint(equalTo: centerYAnchor),
            label.trailingAnchor.constraint(lessThanOrEqualTo: keys.leadingAnchor, constant: -8),
            keys.trailingAnchor.constraint(equalTo: trailingAnchor, constant: -14),
            keys.centerYAnchor.constraint(equalTo: centerYAnchor),
        ])
    }

    required init?(coder: NSCoder) { fatalError("not from a nib") }

    func show(_ choice: Overlay.Choice, chosen: Bool) {
        label.stringValue = choice.label
        keys.stringValue = choice.keys
        layer?.backgroundColor = chosen ? Style.soft.cgColor : nil
    }
}

/// An image copy shown larger while the pointer rests on its row.
final class Peek {
    private let window: NSPanel
    private let imageView = NSImageView()

    init() {
        window = NSPanel(contentRect: .zero, styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: true)
        window.isOpaque = false
        window.backgroundColor = .clear
        window.level = .popUpMenu
        window.hasShadow = true
        window.ignoresMouseEvents = true
        let box = NSVisualEffectView()
        box.material = .popover
        box.state = .active
        box.wantsLayer = true
        box.layer?.cornerRadius = 10
        box.layer?.masksToBounds = true
        imageView.imageScaling = .scaleProportionallyUpOrDown
        imageView.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        imageView.setContentCompressionResistancePriority(.defaultLow, for: .vertical)
        imageView.wantsLayer = true
        imageView.layer?.cornerRadius = 7
        imageView.layer?.masksToBounds = true
        imageView.translatesAutoresizingMaskIntoConstraints = false
        box.addSubview(imageView)
        NSLayoutConstraint.activate([
            imageView.leadingAnchor.constraint(equalTo: box.leadingAnchor, constant: 4),
            imageView.trailingAnchor.constraint(equalTo: box.trailingAnchor, constant: -4),
            imageView.topAnchor.constraint(equalTo: box.topAnchor, constant: 4),
            imageView.bottomAnchor.constraint(equalTo: box.bottomAnchor, constant: -4),
        ])
        window.contentView = box
    }

    /// Beside the palette, level with the row, at most 280 × 210.
    func show(_ image: NSImage, beside cell: NSView, in parent: NSWindow) {
        let fit = min(280 / max(image.size.width, 1), 210 / max(image.size.height, 1), 1)
        let size = NSSize(width: max(image.size.width * fit, 40) + 8, height: max(image.size.height * fit, 40) + 8)
        let rowOnScreen = parent.convertToScreen(cell.convert(cell.bounds, to: nil))
        let screen = parent.screen?.visibleFrame ?? .infinite
        var x = parent.frame.maxX + 8
        if x + size.width > screen.maxX { x = parent.frame.minX - size.width - 8 }
        x = max(x, screen.minX)
        let y = min(max(rowOnScreen.midY - size.height / 2, screen.minY), screen.maxY - size.height)
        imageView.image = image
        window.setFrame(NSRect(x: x, y: y, width: size.width, height: size.height), display: true)
        window.orderFront(nil)
    }

    func hide() { window.orderOut(nil) }
}
