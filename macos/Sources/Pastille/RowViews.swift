// SPDX-License-Identifier: MIT
// The rows of the palette, drawn as the web palette draws them: a glyph, the title, the detail
// line, the ⌘ number; the focused row wears the pastille.

import AppKit
import PastilleKit

enum Style {
    static let rowHeight: CGFloat = 40
    static let sectionHeight: CGFloat = 26
    /// Compact mode (settings.compact): the title alone on one line, a third more rows in sight.
    static let compactRowHeight: CGFloat = 30
    static let compactSectionHeight: CGFloat = 20
    static let radius: CGFloat = 12
    /// How an appearance shows the palette: dark or light, and whether Increase contrast is on.
    static func tone(_ appearance: NSAppearance) -> (dark: Bool, highContrast: Bool) {
        tone(appearance.bestMatch(from: [.aqua, .darkAqua, .accessibilityHighContrastAqua, .accessibilityHighContrastDarkAqua]))
    }

    /// The same from the name an appearance matches best. The high-contrast names come only from
    /// bestMatch, while Increase contrast is on: no NSAppearance can be made with them.
    static func tone(_ name: NSAppearance.Name?) -> (dark: Bool, highContrast: Bool) {
        let high = name == .accessibilityHighContrastAqua || name == .accessibilityHighContrastDarkAqua
        return (name == .darkAqua || name == .accessibilityHighContrastDarkAqua, high)
    }

    /// A colour of the palette for each appearance, the web palette's (app/src/styles.css), drawn
    /// stronger when Increase contrast is on.
    private static func dynamic(_ pick: @escaping (_ dark: Bool, _ highContrast: Bool) -> NSColor) -> NSColor {
        NSColor(name: nil) { appearance in
            let (dark, high) = tone(appearance)
            return pick(dark, high)
        }
    }

    /// The text colour, faded: white on dark, near black on light.
    private static func ink(_ dark: Bool, _ alpha: CGFloat) -> NSColor {
        dark ? NSColor(white: 1, alpha: alpha) : NSColor(red: 0.11, green: 0.106, blue: 0.133, alpha: alpha)
    }

    static func accentColor(dark: Bool, highContrast high: Bool) -> NSColor {
        dark ? NSColor(red: 0.545, green: 0.522, blue: 1, alpha: 1)
            : high ? NSColor(red: 0.216, green: 0.188, blue: 0.639, alpha: 1) : NSColor(red: 0.31, green: 0.275, blue: 0.898, alpha: 1)
    }
    static func softColor(dark: Bool, highContrast high: Bool) -> NSColor { ink(dark, high ? 0.18 : 0.06) }
    static func markedColor(dark: Bool, highContrast high: Bool) -> NSColor {
        dark ? NSColor(red: 0.545, green: 0.522, blue: 1, alpha: high ? 0.32 : 0.17)
            : NSColor(red: 0.31, green: 0.275, blue: 0.898, alpha: high ? 0.24 : 0.11)
    }
    static func lineColor(dark: Bool, highContrast high: Bool) -> NSColor { ink(dark, high ? 0.55 : 0.09) }

    static let accent = dynamic(accentColor(dark:highContrast:))
    static let soft = dynamic(softColor(dark:highContrast:))
    static let marked = dynamic(markedColor(dark:highContrast:))
    static let line = dynamic(lineColor(dark:highContrast:))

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
            titleAboveDetail,
            detail.leadingAnchor.constraint(equalTo: title.leadingAnchor),
            detail.trailingAnchor.constraint(lessThanOrEqualTo: number.leadingAnchor, constant: -8),
            detail.topAnchor.constraint(equalTo: centerYAnchor, constant: 2),
            number.trailingAnchor.constraint(equalTo: trailingAnchor, constant: -10),
            number.centerYAnchor.constraint(equalTo: centerYAnchor),
        ])
    }

    required init?(coder: NSCoder) { fatalError("not from a nib") }

    /// The title above the detail, or alone and centred in a compact row.
    private lazy var titleAboveDetail = title.bottomAnchor.constraint(equalTo: centerYAnchor, constant: 1)
    private lazy var titleAlone = title.centerYAnchor.constraint(equalTo: centerYAnchor)
    private var compact = false
    var debugTitleWidth: CGFloat { title.frame.width }
    var debugShowsDetail: Bool { !detail.isHidden }

    private func setCompact(_ on: Bool) {
        guard on != compact else { return }
        compact = on
        detail.isHidden = on
        titleAboveDetail.isActive = !on
        titleAlone.isActive = on
    }

    private static let monoFont = NSFont.monospacedSystemFont(ofSize: 12, weight: .regular)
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
    func show(_ row: ViewRow.Item, thumbnail: NSImage?, compact: Bool = false) {
        let focused = row.focused
        setCompact(compact)
        if title.stringValue != row.title { title.stringValue = row.title }
        let font = row.mono ? ItemCell.monoFont : ItemCell.textFont
        if title.font != font { title.font = font }
        if detail.stringValue != row.detail { detail.stringValue = row.detail }
        if number.stringValue != row.number ?? "" { number.stringValue = row.number ?? "" }
        number.textColor = focused ? .secondaryLabelColor : .tertiaryLabelColor
        if let swatch = row.swatch, let color = NSColor(hex: swatch) {
            self.swatch.isHidden = false
            self.swatch.layer?.backgroundColor = color.cgColor
            glyph.image = nil
        } else {
            self.swatch.isHidden = true
            if let thumbnail {
                glyph.image = thumbnail
            } else {
                glyph.image = ItemCell.symbol(for: row.kind)
                glyph.imageScaling = .scaleNone
            }
            if thumbnail != nil { glyph.imageScaling = .scaleProportionallyUpOrDown }
        }
        let next = (marked: row.marked, focused: focused, softGlyph: thumbnail == nil && row.swatch.flatMap { NSColor(hex: $0) } == nil)
        // Painted only when it changes: resolving a colour for its appearance costs, at every key.
        if let painted, painted == next { return }
        painted = next
        paint()
    }

    /// What the layers show: kept to paint them again when the appearance changes.
    private var painted: (marked: Bool, focused: Bool, softGlyph: Bool)?

    private func paint() {
        guard let painted else { return }
        layer?.backgroundColor = layerColor(painted.marked ? Style.marked : painted.focused ? Style.soft : nil)
        dot.layer?.backgroundColor = layerColor(painted.focused ? Style.accent : nil)
        glyph.layer?.backgroundColor = layerColor(painted.softGlyph ? Style.soft : nil)
        swatch.layer?.borderColor = layerColor(Style.line)
    }

    override func viewDidChangeEffectiveAppearance() {
        super.viewDidChangeEffectiveAppearance()
        paint()
    }

}

extension NSView {
    /// A colour as this view's appearance shows it now: a layer keeps a fixed CGColor, so a view
    /// paints its layers again from viewDidChangeEffectiveAppearance when dark mode or Increase
    /// contrast changes.
    func layerColor(_ color: NSColor?) -> CGColor? {
        guard let color else { return nil }
        var resolved = color.cgColor
        effectiveAppearance.performAsCurrentDrawingAppearance { resolved = color.cgColor }
        return resolved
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
