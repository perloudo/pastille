// SPDX-License-Identifier: MIT
// The menu bar icon: a click opens the palette, a right click shows the menu (with "don't keep
// the next copy", Maccy's ⌥⇧-click made visible); a check for a moment after each paste, and
// "2/4" beside it while copies wait to be pasted one by one.

import AppKit
import PastilleKit

final class StatusItem: NSObject, NSMenuDelegate {
    private let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
    private let backend: Backend
    private let updater: Updater?
    /// False when the keychain gave no key: the menu then says the history is not saved.
    private let persists: Bool
    var onOpen: () -> Void = {}
    var onSettings: () -> Void = {}
    /// The menu is about to show: the palette, which floats above menus, closes first.
    var onMenu: () -> Void = {}

    init(backend: Backend, updater: Updater?, persists: Bool) {
        self.backend = backend
        self.updater = updater
        self.persists = persists
        super.init()
        item.button?.image = StatusItem.glyph("tray")
        item.button?.target = self
        item.button?.action = #selector(clicked)
        item.button?.sendAction(on: [.leftMouseUp, .rightMouseUp])
        item.button?.toolTip = persists ? "Pastille" : "Pastille — \(NativeWords.unsealed(backend.settings.lang).menu)"
    }

    /// For the tests: what is written beside the icon.
    var debugTitle: String { item.button?.title ?? "" }

    /// Where the palette drops down from, on screen.
    var frame: NSRect? {
        guard let button = item.button, let window = button.window else { return nil }
        return window.convertToScreen(button.convert(button.bounds, to: nil))
    }

    /// Runs `action` once the menu bar has moved the new icon to its place, or after a second.
    /// Just after launch, the icon waits below the main screen, where a screen below it may be.
    func whenPlaced(_ action: @escaping () -> Void) {
        waitForPlace(from: frame, tries: 20, action)
    }

    private func waitForPlace(from start: NSRect?, tries: Int, _ action: @escaping () -> Void) {
        guard frame == start, tries > 0 else { return action() }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.05) { [weak self] in
            self?.waitForPlace(from: start, tries: tries - 1, action)
        }
    }

    /// The screen whose menu bar holds `icon`, if any.
    static func screen(of icon: NSRect) -> NSScreen? {
        let screens = NSScreen.screens
        return menuBar(of: icon, among: screens.map { ($0.frame, bar(on: $0)) }).map { screens[$0] }
    }

    /// Which of `screens` has `icon` in its menu bar: the icon is near the screen's top edge,
    /// below it, or just above it when the menu bar hides. A screen above does not count.
    static func menuBar(of icon: NSRect, among screens: [(frame: NSRect, bar: CGFloat)]) -> Int? {
        screens.firstIndex { screen in
            (screen.frame.minX..<screen.frame.maxX).contains(icon.midX) && abs(icon.midY - screen.frame.maxY) <= screen.bar
        }
    }

    /// The menu bar's height on `screen`: taller beside a notch.
    static func bar(on screen: NSScreen) -> CGFloat {
        max(NSStatusBar.system.thickness, screen.safeAreaInsets.top)
    }

    /// The template glyphs drawn for 18 pt (app/assets/tray*.svg).
    static func glyph(_ name: String) -> NSImage? {
        guard let url = Bundle.main.url(forResource: name, withExtension: "png"), let image = NSImage(contentsOf: url) else {
            return NSImage(systemSymbolName: "doc.on.clipboard", accessibilityDescription: "Pastille")
        }
        image.size = NSSize(width: 18, height: 18)
        image.isTemplate = true
        return image
    }

    func showPasted() {
        item.button?.image = StatusItem.glyph("tray-check")
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.7) { [weak self] in self?.item.button?.image = StatusItem.glyph("tray") }
    }

    /// The icon stays pressed, its grey square around it, while the palette is open, as the icon
    /// of an open menu does. Pressed after the click that opened it, which lets go of the button.
    func showOpen(_ open: Bool) {
        guard open else {
            item.button?.highlight(false)
            return
        }
        DispatchQueue.main.async { [weak self] in self?.item.button?.highlight(true) }
    }

    /// How far the copies pasted one by one are, or the icon alone once none wait.
    func showQueue(_ progress: QueueProgress?) {
        guard let button = item.button else { return }
        item.length = progress == nil ? NSStatusItem.squareLength : NSStatusItem.variableLength
        button.font = .monospacedDigitSystemFont(ofSize: NSFont.systemFontSize, weight: .medium)
        button.title = progress.map { " \($0.label)" } ?? ""
        button.imagePosition = progress == nil ? .imageOnly : .imageLeading
    }

    @objc private func clicked() {
        if NSApp.currentEvent?.type == .rightMouseUp { showMenu() } else { onOpen() }
    }

    private func showMenu() {
        onMenu()
        let words = NativeWords.menu(backend.settings.lang, paused: backend.paused)
        let menu = NSMenu()
        if !persists {
            menu.addItem(withTitle: NativeWords.unsealed(backend.settings.lang).menu, action: nil, keyEquivalent: "")
            menu.addItem(.separator())
        }
        menu.addItem(withTitle: words.open, action: #selector(open), keyEquivalent: "").target = self
        let skip = menu.addItem(withTitle: words.skipNext, action: #selector(skipNext), keyEquivalent: "")
        skip.target = self
        skip.state = backend.skipsNextCopy ? .on : .off
        menu.addItem(withTitle: words.pause, action: #selector(pause), keyEquivalent: "").target = self
        if updater != nil {
            menu.addItem(withTitle: words.update, action: #selector(checkForUpdates), keyEquivalent: "").target = self
        }
        menu.addItem(withTitle: words.settings, action: #selector(settings), keyEquivalent: ",").target = self
        menu.addItem(.separator())
        menu.addItem(withTitle: words.quit, action: #selector(quit), keyEquivalent: "q").target = self
        item.menu = menu
        item.button?.performClick(nil)
        item.menu = nil
    }

    @objc private func open() { onOpen() }
    @objc private func pause() { backend.togglePause() }
    @objc private func skipNext() { backend.toggleSkipNextCopy() }
    @objc private func settings() { onSettings() }
    @objc private func checkForUpdates() { updater?.checkNow() }
    @objc private func quit() { NSApp.terminate(nil) }
}
