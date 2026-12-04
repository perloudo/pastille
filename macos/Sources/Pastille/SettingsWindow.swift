// SPDX-License-Identifier: MIT
// The settings, in a native window: the language, the shortcut, how long copies stay, the lock,
// the paste tidying and privacy options, opening at login, the apps left out, and who reads images.

import AppKit
import PastilleKit

/// The settings' window. Pastille lives in the menu bar and has no File menu to bring ⌘W, so the
/// window closes on it itself, as every Mac window does.
final class SettingsKeyWindow: NSWindow {
    override func performKeyEquivalent(with event: NSEvent) -> Bool {
        let flags = event.modifierFlags.intersection(.deviceIndependentFlagsMask)
        if flags == .command, event.charactersIgnoringModifiers?.lowercased() == "w" {
            performClose(nil)
            return true
        }
        return super.performKeyEquivalent(with: event)
    }
}

final class SettingsWindow: NSObject, NSWindowDelegate {
    private let host: PaletteHost
    private let updater: Updater?
    private var window: NSWindow?
    var onChange: () -> Void = {}

    init(host: PaletteHost, updater: Updater? = nil) {
        self.host = host
        self.updater = updater
    }

    /// The window's width, fixed; what it holds wraps inside its margins.
    static let width: CGFloat = 460
    private static let margin: CGFloat = 24
    private static var inner: CGFloat { width - 2 * margin }

    /// For the layout test: the content, built but shown nowhere.
    var debugContent: NSView { content() }

    func show() {
        window?.close()
        let w = SettingsKeyWindow(contentRect: NSRect(x: 0, y: 0, width: SettingsWindow.width, height: 400), styleMask: [.titled, .closable],
                         backing: .buffered, defer: false)
        w.title = host.word("settings.title")
        w.isReleasedWhenClosed = false
        w.delegate = self
        w.contentView = content()
        w.center()
        window = w
        NSApp.activate(ignoringOtherApps: true)
        w.makeKeyAndOrderFront(nil)
    }

    private func content() -> NSView {
        guard let view = try? host.settings() else { return NSView() }
        let s = view.settings
        let w = { (key: String) in self.host.word(key) }
        // The window lives as long as the app: its controls may hold it strongly.
        let lang = popup([("en", "English"), ("fr", "Français")], selected: s.lang) { v in self.apply(rebuild: true) { $0.lang = v } }
        let shortcut = popup(openShortcuts.map { ($0, prettyShortcut($0)) }, selected: s.openShortcut) { v in
            self.apply { $0.openShortcut = v }
        }
        let keep = popup(keepDayChoices.map { (String($0), w("keep.\($0)")) }, selected: String(s.keepDays)) { v in
            self.apply { $0.keepDays = Int(v) ?? 0 }
        }
        let lock = popup(lockAfterChoices.map { (String($0), w("lock.\($0)")) }, selected: String(s.lockAfterMinutes)) { v in
            self.changeLock(to: Int(v) ?? 0, from: s.lockAfterMinutes)
        }
        let grid = NSGridView(views: [
            [label(w("settings.language")), lang],
            [label(w("settings.open")), shortcut],
            [label(w("settings.keep")), keep],
            [label(w("settings.lock")), lock],
        ])
        grid.rowSpacing = 10
        // Each label on its menu's text line, and the menus as wide as the widest one.
        grid.rowAlignment = .firstBaseline
        grid.column(at: 0).xPlacement = .trailing
        grid.column(at: 1).xPlacement = .fill

        let checks = [
            check(w("settings.cleanLinks"), s.cleanLinks) { on in self.apply { $0.cleanLinks = on } },
            check(w("settings.rejoinPdf"), s.rejoinPdf) { on in self.apply { $0.rejoinPdf = on } },
            check(w("settings.tidyAi"), s.tidyAi) { on in self.apply { $0.tidyAi = on } },
            check(w("settings.hideSecrets"), s.hideSecrets) { on in self.apply { $0.hideSecrets = on } },
            check(w("settings.openAtLogin"), s.openAtLogin) { on in self.apply { $0.openAtLogin = on } },
            check(w("settings.tips"), s.tips) { on in self.apply { $0.tips = on } },
            check(w("settings.compact"), s.compact) { on in self.apply { $0.compact = on } },
        ] + updateCheck(w("settings.autoUpdate"))
        let excluded = [heading(w("settings.excluded"))] + ExcludedAppsList.views(
            s.excludedApps, host: host, width: SettingsWindow.inner,
            retain: { self.actions.append($0) },
            changed: { self.rebuild() })
        let ocr = [heading(w("settings.ocr")), muted(view.ocr)]
        let stack = NSStackView(views: [grid] + checks + excluded + ocr + [muted(view.speed)])
        stack.orientation = .vertical
        stack.alignment = .leading
        stack.spacing = 10
        let m = SettingsWindow.margin
        stack.edgeInsets = NSEdgeInsets(top: 20, left: m, bottom: 20, right: m)
        stack.widthAnchor.constraint(equalToConstant: SettingsWindow.width).isActive = true
        return stack
    }

    /// Sparkle keeps this answer itself: it is not one of the palette's settings.
    private func updateCheck(_ title: String) -> [NSButton] {
        guard let updater else { return [] }
        return [check(title, updater.automaticChecks) { on in updater.automaticChecks = on }]
    }

    /// Saves a change through the palette, as its settings sheet does; the window is drawn again
    /// when its words or its list change.
    private func apply(rebuild: Bool = false, _ change: (inout Settings) -> Void) {
        guard var next = try? host.settings().settings else { return }
        change(&next)
        host.saveSettings(next)
        onChange()
        if rebuild { DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { self.rebuild() } }
    }

    /// Locking sooner needs nothing; locking later or never asks for Touch ID or the password first,
    /// so that whoever finds the session open cannot switch the lock off.
    private func changeLock(to minutes: Int, from current: Int) {
        let loosens = current != 0 && (minutes == 0 || minutes > current)
        guard loosens else { apply { $0.lockAfterMinutes = minutes }; return }
        Owner.authenticate(reason: host.word("lock.reasonSettings")) { answer in
            if case .success(true) = answer { self.apply { $0.lockAfterMinutes = minutes } } else { self.rebuild() }
        }
    }

    private func rebuild() {
        window?.title = host.word("settings.title")
        actions.removeAll()
        window?.contentView = content()
    }

    // MARK: Controls

    private var actions: [Action] = []

    private func label(_ text: String) -> NSTextField { NSTextField(labelWithString: text) }

    private func heading(_ text: String) -> NSTextField {
        let f = NSTextField(labelWithString: text)
        f.font = .systemFont(ofSize: 13, weight: .semibold)
        return f
    }

    private func muted(_ text: String) -> NSTextField {
        let f = NSTextField(wrappingLabelWithString: text)
        f.textColor = .secondaryLabelColor
        f.preferredMaxLayoutWidth = SettingsWindow.inner
        return f
    }

    private func popup(_ options: [(String, String)], selected: String, _ onPick: @escaping (String) -> Void) -> NSPopUpButton {
        let p = NSPopUpButton()
        for (value, title) in options {
            p.addItem(withTitle: title)
            p.lastItem?.representedObject = value
        }
        p.selectItem(at: options.firstIndex { $0.0 == selected } ?? 0)
        let action = Action { [weak p] in if let v = p?.selectedItem?.representedObject as? String { onPick(v) } }
        actions.append(action)
        p.target = action
        p.action = #selector(Action.fire)
        return p
    }

    private func check(_ title: String, _ on: Bool, _ onToggle: @escaping (Bool) -> Void) -> NSButton {
        let b = NSButton(checkboxWithTitle: title, target: nil, action: nil)
        // A long label wraps under itself instead of pushing the box out of line.
        b.lineBreakMode = .byWordWrapping
        (b.cell as? NSButtonCell)?.wraps = true
        b.widthAnchor.constraint(lessThanOrEqualToConstant: SettingsWindow.inner).isActive = true
        b.state = on ? .on : .off
        let action = Action { [weak b] in onToggle(b?.state == .on) }
        actions.append(action)
        b.target = action
        b.action = #selector(Action.fire)
        return b
    }

    /// A control's action as a closure: AppKit targets need an object.
    final class Action: NSObject {
        private let handler: () -> Void
        let button: NSButton

        init(_ title: String = "", _ handler: @escaping () -> Void) {
            self.handler = handler
            button = NSButton(title: title, target: nil, action: nil)
            super.init()
            button.bezelStyle = .inline
            button.target = self
            button.action = #selector(fire)
        }

        @objc func fire() { handler() }
    }
}
