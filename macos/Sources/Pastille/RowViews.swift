// SPDX-License-Identifier: MIT
// The rows of the palette, drawn as the web palette draws them: a glyph, the title, the detail
// line, the ⌘ number; the focused row wears the pastille.

import AppKit
import PastilleKit

enum Style {
    static let rowHeight: CGFloat = 40
    static let sectionHeight: CGFloat = 26
    static let radius: CGFloat = 12
    static let accent = NSColor(name: nil) { $0.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua
        ? NSColor(red: 0.545, green: 0.522, blue: 1, alpha: 1) : NSColor(red: 0.31, green: 0.275, blue: 0.898, alpha: 1) }
    static let soft = NSColor.labelColor.withAlphaComponent(0.06)
    static let marked = NSColor(name: nil) { $0.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua
        ? NSColor(red: 0.545, green: 0.522, blue: 1, alpha: 0.17) : NSColor(red: 0.31, green: 0.275, blue: 0.898, alpha: 0.11) }
    static let line = NSColor.labelColor.withAlphaComponent(0.09)

    static func symbol(for kind: String) -> String {
        switch kind {
        case "link": return "link"
        case "code": return "chevron.left.forwardslash.chevron.right"
        case "image": return "photo"
        case "file": return "doc"
        default: return "text.alignleft"
        }
    }
}

final class SectionCell: NSTableCellView {
    private let label = NSTextField(labelWithString: "")

    init() {
        super.init(frame: .zero)
        label.font = .systemFont(ofSize: 10.5, weight: .semibold)
        label.textColor = .tertiaryLabelColor
        label.translatesAutoresizingMaskIntoConstraints = false
        addSubview(label)
        NSLayoutConstraint.activate([
            label.leadingAnchor.constraint(equalTo: leadingAnchor, constant: 14),
            label.bottomAnchor.constraint(equalTo: bottomAnchor, constant: -4),
        ])
    }

    required init?(coder: NSCoder) { fatalError("not from a nib") }

    func show(_ title: String) { label.stringValue = title.uppercased() }
}

final class ItemCell: NSTableCellView {
    private let glyph = NSImageView()
    private let swatch = NSView()
    private let title = NSTextField(labelWithString: "")
    private let detail = NSTextField(labelWithString: "")
    private let number = NSTextField(labelWithString: "")
    private let dot = NSView()

    init() {
        super.init(frame: .zero)
        wantsLayer = true
        layer?.cornerRadius = 8
        for v in [glyph, swatch, title, detail, number, dot] as [NSView] {
            v.translatesAutoresizingMaskIntoConstraints = false
            addSubview(v)
        }
        glyph.wantsLayer = true
        glyph.layer?.cornerRadius = 6
        glyph.layer?.masksToBounds = true
        glyph.imageScaling = .scaleProportionallyUpOrDown
        glyph.contentTintColor = .secondaryLabelColor
        swatch.wantsLayer = true
        swatch.layer?.cornerRadius = 9
        swatch.layer?.borderWidth = 1
        swatch.layer?.borderColor = Style.line.cgColor
        dot.wantsLayer = true
        dot.layer?.cornerRadius = 3
        title.font = .systemFont(ofSize: 13)
        title.lineBreakMode = .byTruncatingTail
        detail.font = .systemFont(ofSize: 11)
        detail.textColor = .secondaryLabelColor
        detail.lineBreakMode = .byTruncatingTail
        number.font = .monospacedSystemFont(ofSize: 10.5, weight: .medium)
        number.textColor = .tertiaryLabelColor
        for f in [title, detail] { f.setContentCompressionResistancePriority(.defaultLow, for: .horizontal) }
        NSLayoutConstraint.activate([
            glyph.leadingAnchor.constraint(equalTo: leadingAnchor, constant: 14),
            dot.leadingAnchor.constraint(equalTo: leadingAnchor, constant: 5),
            dot.centerYAnchor.constraint(equalTo: centerYAnchor),
            dot.widthAnchor.constraint(equalToConstant: 6), dot.heightAnchor.constraint(equalToConstant: 6),
            glyph.centerYAnchor.constraint(equalTo: centerYAnchor),
            glyph.widthAnchor.constraint(equalToConstant: 24), glyph.heightAnchor.constraint(equalToConstant: 24),
            swatch.centerXAnchor.constraint(equalTo: glyph.centerXAnchor),
            swatch.centerYAnchor.constraint(equalTo: glyph.centerYAnchor),
            swatch.widthAnchor.constraint(equalToConstant: 18), swatch.heightAnchor.constraint(equalToConstant: 18),
            title.leadingAnchor.constraint(equalTo: glyph.trailingAnchor, constant: 10),
            title.trailingAnchor.constraint(lessThanOrEqualTo: number.leadingAnchor, constant: -8),
            title.bottomAnchor.constraint(equalTo: centerYAnchor, constant: 1),
            detail.leadingAnchor.constraint(equalTo: title.leadingAnchor),
            detail.trailingAnchor.constraint(lessThanOrEqualTo: number.leadingAnchor, constant: -8),
            detail.topAnchor.constraint(equalTo: centerYAnchor, constant: 2),
            number.trailingAnchor.constraint(equalTo: trailingAnchor, constant: -10),
            number.centerYAnchor.constraint(equalTo: centerYAnchor),
        ])
    }

    required init?(coder: NSCoder) { fatalError("not from a nib") }

    private static let monoFont = NSFont.monospacedSystemFont(ofSize: 12, weight: .regular)
    /// The places of the title shown in bold, to set the title again only when they change.
    private var shownFound: [Found] = []
    private static let textFont = NSFont.systemFont(ofSize: 13)
    /// One symbol image per kind of copy, made once rather than for every row at every key.
    private static var symbols: [String: NSImage] = [:]
    private static func symbol(for kind: String) -> NSImage? {
        if let made = symbols[kind] { return made }
        let made = NSImage(systemSymbolName: Style.symbol(for: kind), accessibilityDescription: kind)?
            .withSymbolConfiguration(.init(pointSize: 11, weight: .medium))
        symbols[kind] = made
        return made
    }

    /// Sets what changed only: a text or a font set again, even unchanged, lays the row out again.
    func show(_ row: ViewRow.Item, thumbnail: NSImage?) {
        let focused = row.focused
        let font = row.mono ? ItemCell.monoFont : ItemCell.textFont
        let found = row.found ?? []
        if !found.isEmpty {
            // The places a search found, in bold (TASK-59.5).
            if title.stringValue != row.title || shownFound != found || title.font != font {
                let bold = row.mono ? NSFont.monospacedSystemFont(ofSize: 12, weight: .bold) : NSFont.boldSystemFont(ofSize: 13)
                title.font = font
                title.attributedStringValue = OverlayView.bold(found, in: NSAttributedString(string: row.title, attributes: [
                    .font: font, .foregroundColor: title.textColor ?? .labelColor]), font: bold)
            }
        } else if title.stringValue != row.title || !shownFound.isEmpty || title.font != font {
            title.stringValue = row.title
            title.font = font
        }
        shownFound = found
        if detail.stringValue != row.detail { detail.stringValue = row.detail }
        if number.stringValue != row.number ?? "" { number.stringValue = row.number ?? "" }
        number.textColor = focused ? .secondaryLabelColor : .tertiaryLabelColor
        if let swatch = row.swatch, let color = NSColor(hex: swatch) {
            self.swatch.isHidden = false
            self.swatch.layer?.backgroundColor = color.cgColor
            glyph.image = nil
            glyph.layer?.backgroundColor = nil
        } else {
            self.swatch.isHidden = true
            if let thumbnail {
                glyph.image = thumbnail
                glyph.layer?.backgroundColor = nil
            } else {
                glyph.image = ItemCell.symbol(for: row.kind)
                glyph.imageScaling = .scaleNone
                glyph.layer?.backgroundColor = Style.soft.cgColor
            }
            if thumbnail != nil { glyph.imageScaling = .scaleProportionallyUpOrDown }
        }
        layer?.backgroundColor = row.marked ? Style.marked.cgColor : focused ? Style.soft.cgColor : nil
        dot.layer?.backgroundColor = focused ? Style.accent.cgColor : nil
    }

}

extension NSColor {
    /// #rgb, #rrggbb, rgb(…) and hsl(…) as the core recognises colours; nil otherwise.
    convenience init?(hex: String) {
        var s = hex.trimmingCharacters(in: .whitespaces).lowercased()
        guard s.hasPrefix("#") else { return nil }
        s.removeFirst()
        if s.count == 3 { s = s.map { "\($0)\($0)" }.joined() }
        guard s.count == 6 || s.count == 8, let v = UInt64(s, radix: 16) else { return nil }
        let (r, g, b, a): (UInt64, UInt64, UInt64, UInt64) = s.count == 6
            ? (v >> 16 & 0xff, v >> 8 & 0xff, v & 0xff, 0xff) : (v >> 24 & 0xff, v >> 16 & 0xff, v >> 8 & 0xff, v & 0xff)
        self.init(srgbRed: CGFloat(r) / 255, green: CGFloat(g) / 255, blue: CGFloat(b) / 255, alpha: CGFloat(a) / 255)
    }
}
