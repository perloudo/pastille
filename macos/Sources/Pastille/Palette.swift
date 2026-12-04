// SPDX-License-Identifier: MIT
// The palette, drawn with AppKit from the view the palette's code describes (app/src/viewmodel.ts).
// Keys go to the same routing as the web interface's (app/src/routing.ts); what it leaves alone
// belongs to the field it was typed in. A non-activating panel, as Maccy does it: the app you were
// in stays in front, so ⌘V lands there without any focus juggling.

import AppKit
import PastilleKit

/// A borderless panel that takes the keyboard without activating Pastille.
final class PalettePanel: NSPanel {
    override var canBecomeKey: Bool { true }
}

final class Palette: NSObject, NSWindowDelegate, NSTextFieldDelegate, NSTextViewDelegate {
    private let host: PaletteHost
    private let backend: Backend
    let panel: PalettePanel
    private let search = NSTextField()
    private let chips = NSStackView()
    private let tabs = NSStackView()
    private let boardBar = BoardBar()
    private let list = RowList()
    private let empty = NSTextField(wrappingLabelWithString: "")
    private let status = NSTextField(labelWithString: "")
    private let actionsButton = NSButton(title: "", target: nil, action: nil)
    /// What the tabs, chips and Actions button show now: rebuilt only when it changes, not at every
    /// key (a button made again, or given its title again, measures itself again).
    private var drawnTabs: ([ViewModel.Tab], String)?
    private var drawnChips: [ViewModel.Chip]?
    private var drawnActions: String?
    private let overlay = OverlayView()
    private let peek = Peek()
    private var keyMonitor: Any?
    private var drawnOverlay: Overlay?
    private var redrawPending = false
    /// The image shown larger beside the palette, if any.
    private var peeked: String?
    /// ↑ or ↓ moved the focus: the next drawing shows the focused copy's image, as the pointer does.
    private var peekFollowsKeys = false
    var onSettings: () -> Void = {}
    var onClosed: () -> Void = {}
    /// Where the menu bar icon is now, for a palette placed again after the screens changed.
    var iconFrame: () -> NSRect? = { nil }
    private var openedFromIcon = false

    init(host: PaletteHost, backend: Backend) {
        self.host = host
        self.backend = backend
        panel = PalettePanel(contentRect: NSRect(origin: .zero, size: Palette.size),
                             styleMask: [.nonactivatingPanel, .borderless], backing: .buffered, defer: false)
        super.init()
        build()
        NotificationCenter.default.addObserver(self, selector: #selector(screensChanged),
                                               name: NSApplication.didChangeScreenParametersNotification, object: nil)
    }

    /// The palette's size, fixed: the web palette's.
    static let size = NSSize(width: 360, height: 480)

    var isOpen: Bool { panel.isVisible }

    /// For the lifetime tests.
    var debugList: NSView { list }

    /// For the key tests: the row of the overlay's list drawn as chosen.
    var debugChosenAction: Int? { overlay.drawnChoice }
    func debugRender() { render() }
    var debugCells: [NSView] { list.debugCells }
    var debugRowsInSight: [(complete: Bool, thumbnailPixels: Int?)] { list.debugRowsInSight }
    var debugListHeight: CGFloat { list.debugContentHeight }
    var debugRowsHeld: Int { list.debugRowsHeld }
    var debugIdsInSight: [String] { list.debugIdsInSight }
    /// The panel itself, for the focus and screen tests.
    var debugPanel: NSPanel { panel }
    /// Lays out and draws the whole window, as AppKit does before a frame reaches the screen.
    func debugDisplay() {
        debugLayout()
        panel.display()
    }
    func debugLayout() { panel.contentView?.layoutSubtreeIfNeeded() }
    var debugOverlayContent: NSView? { overlay.subviews.first }
    var debugOverlayText: String { overlay.debugBodyText }
    func debugHover(_ index: Int) { pointed(at: index) }
    var debugPeeked: String? { peeked }
    func debugKey(_ press: Press) -> Bool { send(press) }
    func debugEdit(_ event: NSEvent) -> Bool { edit(event) }
    /// The search field holding `text`, with the keyboard in it, as after typing.
    func debugType(_ text: String) -> NSText? {
        search.stringValue = text
        host.setQuery(text)
        panel.makeFirstResponder(search)
        (search.currentEditor() as? NSTextView)?.setSelectedRange(NSRange(location: text.utf16.count, length: 0))
        return search.currentEditor()
    }
    var debugScrollY: CGFloat {
        get { list.contentView.bounds.origin.y }
        set { list.contentView.scroll(to: NSPoint(x: 0, y: newValue)); list.reflectScrolledClipView(list.contentView) }
    }

    // MARK: Building

    private func build() {
        panel.isReleasedWhenClosed = false
        panel.isFloatingPanel = true
        panel.level = .popUpMenu
        panel.hidesOnDeactivate = false
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.hasShadow = true
        panel.delegate = self
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
        panel.contentMinSize = Palette.size
        panel.contentMaxSize = Palette.size

        let background = NSVisualEffectView()
        background.material = .popover
        background.state = .active
        background.blendingMode = .behindWindow
        // The blur behind the window ignores the layer's rounded corners: without this mask, its
        // square corners showed around the rounded border.
        background.maskImage = Palette.roundedMask(radius: Style.radius)
        background.wantsLayer = true
        background.layer?.cornerRadius = Style.radius
        background.layer?.masksToBounds = true
        background.layer?.borderWidth = 1
        background.layer?.borderColor = Style.line.cgColor
        panel.contentView = background

        let lens = NSImageView(image: NSImage(systemSymbolName: "magnifyingglass", accessibilityDescription: nil)!)
        lens.contentTintColor = .tertiaryLabelColor
        search.isBordered = false
        search.drawsBackground = false
        search.focusRingType = .none
        search.font = .systemFont(ofSize: 15)
        search.delegate = self
        search.cell?.isScrollable = true
        chips.spacing = 6
        tabs.spacing = 14
        let headRule = NSBox()
        headRule.boxType = .separator

        list.onHover = { [weak self] index, cell in self?.hovered(index, cell) }
        list.onClick = { [weak self] index, shift, command in self?.host.click(index, shift: shift, command: command) }
        list.onLeave = { [weak self] in self?.hidePeek() }
        list.thumbnail = { [weak self] in self?.backend.rowThumbnail($0) }
        list.rowsAt = { [weak self] window in (try? self?.host.rows(window)) ?? [] }
        boardBar.onPick = { [weak self] in self?.host.setBoard($0) }
        boardBar.onNew = { [weak self] in self?.host.newBoard() }
        boardBar.onSnippet = { [weak self] in self?.host.addSnippet($0) }

        empty.alignment = .center
        empty.textColor = .secondaryLabelColor
        status.font = .systemFont(ofSize: 11)
        status.textColor = .tertiaryLabelColor
        status.lineBreakMode = .byTruncatingTail
        status.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        actionsButton.isBordered = false
        actionsButton.target = self
        actionsButton.action = #selector(openActions)
        actionsButton.contentTintColor = .secondaryLabelColor
        let footRule = NSBox()
        footRule.boxType = .separator

        overlay.isHidden = true
        overlay.onQuery = { [weak self] in self?.host.setOverlayQuery($0) }
        overlay.onChoose = { [weak self] in self?.host.choose($0) }
        overlay.onOpenAccess = { [weak self] in self?.host.openAccessSettings() }
        overlay.onCopyOnly = { [weak self] in self?.host.copyInstead() }
        overlay.onCancel = { [weak self] in self?.host.closeOverlay() }
        overlay.onProceed = { [weak self] in self?.host.pasteAnyway() }
        overlay.thumbnail = { [weak self] in self?.backend.thumbnail($0) }

        let head = NSStackView(views: [chips, tabs, boardBar])
        head.orientation = .vertical
        head.alignment = .leading
        head.spacing = 8
        for v in [lens, search, head, headRule, list, empty, footRule, status, actionsButton, overlay] as [NSView] {
            v.translatesAutoresizingMaskIntoConstraints = false
            background.addSubview(v)
        }
        NSLayoutConstraint.activate([
            lens.leadingAnchor.constraint(equalTo: background.leadingAnchor, constant: 14),
            lens.centerYAnchor.constraint(equalTo: search.centerYAnchor),
            search.leadingAnchor.constraint(equalTo: lens.trailingAnchor, constant: 8),
            search.trailingAnchor.constraint(equalTo: background.trailingAnchor, constant: -12),
            search.topAnchor.constraint(equalTo: background.topAnchor, constant: 12),
            head.topAnchor.constraint(equalTo: search.bottomAnchor, constant: 8),
            head.leadingAnchor.constraint(equalTo: background.leadingAnchor, constant: 14),
            head.trailingAnchor.constraint(equalTo: background.trailingAnchor, constant: -14),
            headRule.topAnchor.constraint(equalTo: head.bottomAnchor, constant: 6),
            headRule.leadingAnchor.constraint(equalTo: background.leadingAnchor),
            headRule.trailingAnchor.constraint(equalTo: background.trailingAnchor),
            list.topAnchor.constraint(equalTo: headRule.bottomAnchor),
            list.leadingAnchor.constraint(equalTo: background.leadingAnchor),
            list.trailingAnchor.constraint(equalTo: background.trailingAnchor),
            list.bottomAnchor.constraint(equalTo: footRule.topAnchor),
            empty.centerYAnchor.constraint(equalTo: list.centerYAnchor),
            empty.leadingAnchor.constraint(equalTo: background.leadingAnchor, constant: 32),
            empty.trailingAnchor.constraint(equalTo: background.trailingAnchor, constant: -32),
            footRule.leadingAnchor.constraint(equalTo: background.leadingAnchor),
            footRule.trailingAnchor.constraint(equalTo: background.trailingAnchor),
            footRule.bottomAnchor.constraint(equalTo: status.topAnchor, constant: -8),
            status.leadingAnchor.constraint(equalTo: background.leadingAnchor, constant: 14),
            status.trailingAnchor.constraint(lessThanOrEqualTo: actionsButton.leadingAnchor, constant: -8),
            status.bottomAnchor.constraint(equalTo: background.bottomAnchor, constant: -9),
            actionsButton.trailingAnchor.constraint(equalTo: background.trailingAnchor, constant: -12),
            actionsButton.centerYAnchor.constraint(equalTo: status.centerYAnchor),
            overlay.topAnchor.constraint(equalTo: search.bottomAnchor, constant: 10),
            overlay.leadingAnchor.constraint(equalTo: background.leadingAnchor),
            overlay.trailingAnchor.constraint(equalTo: background.trailingAnchor),
            overlay.bottomAnchor.constraint(equalTo: background.bottomAnchor),
        ])
    }

    // MARK: Opening and closing

    /// Opens where the person works: on the active window's screen (or the pointer's), under `anchor`
    /// (the menu bar icon) when it is on that screen; opened `fromIcon`, under the icon. The palette's
    /// code resets its view.
    func open(under anchor: NSRect?, fromIcon: Bool = false) {
        openedFromIcon = fromIcon
        place(under: anchor, fromIcon: fromIcon)
        present()
    }

    /// Shows the panel where it stands, with the keyboard, and draws it.
    func present() {
        if !panel.isVisible { fade(panel, from: 0, to: 1) }
        panel.makeKeyAndOrderFront(nil)
        panel.invalidateShadow()
        panel.makeFirstResponder(search)
        if keyMonitor == nil {
            keyMonitor = NSEvent.addLocalMonitorForEvents(matching: .keyDown) { [weak self] event in
                guard let self, event.window === self.panel else { return event }
                return self.key(event) || self.edit(event) ? nil : event
            }
        }
        host.emit("opened", ["at": (Date().timeIntervalSince1970 * 1000).rounded()])
        render()
    }

    /// The panel goes at once, with the keyboard; only a picture of it fades out.
    func close() {
        hidePeek()
        let picture = panel.isVisible && !Palette.reducesMotion() ? self.picture() : nil
        stopFade()
        panel.orderOut(nil)
        panel.alphaValue = 1
        onClosed()
        if let picture {
            picture.orderFront(nil)
            fade(picture, from: 1, to: 0) { picture.orderOut(nil) }
        }
    }

    // MARK: Fading

    /// The fade on opening and closing (TASK-12): as short as the system's own, and nothing waits for
    /// it: opened, the panel is there and takes the keys from the start; closed, it is gone at once.
    static let fadeSeconds = 0.08
    /// The system's Reduce motion removes the fade. Replaced in the tests.
    static var reducesMotion: () -> Bool = { NSWorkspace.shared.accessibilityDisplayShouldReduceMotion }
    private var fadeTimer: Timer?

    /// Moves `window`'s alpha from `start` to `end` over `fadeSeconds`, a step a frame, then calls `done`.
    private func fade(_ window: NSWindow, from start: CGFloat, to end: CGFloat, done: @escaping () -> Void = {}) {
        guard !Palette.reducesMotion() else {
            window.alphaValue = end
            done()
            return
        }
        let began = Date()
        window.alphaValue = start
        let timer = Timer(timeInterval: 1.0 / 120, repeats: true) { timer in
            let progress = min(1, Date().timeIntervalSince(began) / Palette.fadeSeconds)
            window.alphaValue = start + (end - start) * progress
            if progress >= 1 {
                timer.invalidate()
                done()
            }
        }
        RunLoop.main.add(timer, forMode: .common)
        if window === panel { fadeTimer = timer }
    }

    private func stopFade() {
        fadeTimer?.invalidate()
        fadeTimer = nil
    }

    /// The panel as it is drawn now, in a window of its own that takes no keys nor clicks.
    private func picture() -> NSWindow? {
        guard let content = panel.contentView, let pixels = content.bitmapImageRepForCachingDisplay(in: content.bounds)
        else { return nil }
        content.cacheDisplay(in: content.bounds, to: pixels)
        let image = NSImage(size: content.bounds.size)
        image.addRepresentation(pixels)
        let window = NSWindow(contentRect: panel.frame, styleMask: [.borderless], backing: .buffered, defer: false)
        window.isReleasedWhenClosed = false
        window.isOpaque = false
        window.backgroundColor = .clear
        window.hasShadow = panel.hasShadow
        window.level = panel.level
        window.ignoresMouseEvents = true
        window.collectionBehavior = panel.collectionBehavior
        let view = NSImageView(frame: NSRect(origin: .zero, size: content.bounds.size))
        view.image = image
        view.imageScaling = .scaleNone
        window.contentView = view
        return window
    }

    /// AppKit may keep the panel a while after it closes: its content goes now, with every view.
    deinit {
        fadeTimer?.invalidate()
        NotificationCenter.default.removeObserver(self)
        if let keyMonitor { NSEvent.removeMonitor(keyMonitor) }
        hidePeek()
        panel.delegate = nil
        panel.contentView = nil
        panel.close()
    }

    func windowDidResignKey(_ notification: Notification) {
        if case .access = drawnOverlay { return }
        close()
    }

    private func place(under anchor: NSRect?, fromIcon: Bool) {
        let size = panel.frame.size
        let iconScreen = anchor.flatMap { StatusItem.screen(of: $0) }
        let screens = NSScreen.screens
        let active = fromIcon ? iconScreen
            : Palette.screenIndex(window: Palette.activeWindowFrame(), pointer: NSEvent.mouseLocation, among: screens.map(\.frame))
                .map { screens[$0] }
        if let anchor, let iconScreen, active == nil || active == iconScreen {
            panel.setFrameOrigin(Palette.origin(of: size, under: anchor, screen: iconScreen.frame, visible: iconScreen.visibleFrame,
                                                bar: StatusItem.bar(on: iconScreen)))
        } else if let active {
            panel.setFrameOrigin(Palette.origin(of: size, atTopOf: active.visibleFrame))
        } else {
            panel.center()
        }
    }

    /// A screen plugged in or out, or rearranged, while the palette is open: it moves to where it is seen.
    @objc private func screensChanged() {
        guard isOpen else { return }
        place(under: iconFrame(), fromIcon: openedFromIcon)
    }

    /// Which of `screens` the palette opens on: the one under the active window's centre, or else the
    /// pointer's (its top edge included); nil when neither is on a screen.
    static func screenIndex(window: NSRect?, pointer: NSPoint, among screens: [NSRect]) -> Int? {
        if let window, let index = screens.firstIndex(where: { $0.contains(NSPoint(x: window.midX, y: window.midY)) }) {
            return index
        }
        return screens.firstIndex { $0.insetBy(dx: -1, dy: -1).contains(pointer) }
    }

    /// At the top of `visible` (a screen less its menu bar and Dock), in the middle.
    static func origin(of size: NSSize, atTopOf visible: NSRect) -> NSPoint {
        let gap = min(6, max(0, visible.height - size.height))
        return NSPoint(x: visible.midX - size.width / 2, y: visible.maxY - size.height - gap)
    }

    /// The front window of the app in front, in AppKit's screen coordinates. Its bounds need no
    /// permission (its title would). Nil when that app shows no window.
    static func activeWindowFrame() -> NSRect? {
        guard let pid = NSWorkspace.shared.frontmostApplication?.processIdentifier,
              let primary = NSScreen.screens.first,
              let windows = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID)
                as? [[String: Any]] else { return nil }
        for info in windows {
            guard info[kCGWindowOwnerPID as String] as? Int32 == pid, info[kCGWindowLayer as String] as? Int == 0,
                  let bounds = info[kCGWindowBounds as String] as? [String: Double],
                  let x = bounds["X"], let y = bounds["Y"], let width = bounds["Width"], let height = bounds["Height"]
            else { continue }
            // Quartz counts from the top of the primary screen, AppKit from its bottom.
            return NSRect(x: x, y: primary.frame.maxY - y - height, width: width, height: height)
        }
        return nil
    }

    /// Centred under `icon`, inside the visible area. A hidden menu bar keeps the icon above the
    /// screen: the palette then stays below the bar's place and the notch.
    static func origin(of size: NSSize, under icon: NSRect, screen: NSRect, visible: NSRect, bar: CGFloat) -> NSPoint {
        let x = min(max(icon.midX - size.width / 2, visible.minX + 6), visible.maxX - size.width - 6)
        let top = icon.minY > screen.maxY ? screen.maxY - bar : icon.minY
        return NSPoint(x: x, y: top - size.height - 6)
    }

    // MARK: Drawing

    /// Draws again once the current change is complete (the palette's code may change several things).
    /// A closed palette is not drawn: the next opening draws it as it is then.
    func setNeedsRender() {
        guard isOpen, !redrawPending else { return }
        redrawPending = true
        DispatchQueue.main.async { [weak self] in
            self?.redrawPending = false
            self?.render()
        }
    }

    private func render() {
        let vm: ViewModel
        do { vm = try host.view(rows: list.wantedRows) } catch {
            Log.error("palette not drawn: \(error)")
            return
        }
        search.placeholderString = vm.placeholder
        if search.stringValue != vm.query { search.stringValue = vm.query }
        drawChips(vm.chips)
        drawTabs(vm.tabs, active: vm.tab)
        boardBar.show(vm.board)
        list.show(vm.rows, from: vm.rowsFrom, count: vm.rowCount, sections: vm.sectionRows, focusRow: vm.focusRow)
        empty.isHidden = vm.empty == nil
        empty.stringValue = vm.empty.map { "\($0.title)\n\($0.text)" } ?? ""
        status.stringValue = vm.status
        status.textColor = vm.flash ? .secondaryLabelColor : .tertiaryLabelColor
        let actions = "\(vm.actionsKeys)  \(vm.actionsLabel)"
        if actions != drawnActions {
            drawnActions = actions
            actionsButton.attributedTitle = NSAttributedString(string: actions,
                attributes: [.font: NSFont.systemFont(ofSize: 11), .foregroundColor: NSColor.secondaryLabelColor])
        }
        drawOverlay(vm.overlay)
        if peekFollowsKeys {
            peekFollowsKeys = false
            let focused = drawnOverlay == nil ? list.focusedImage() : nil
            showPeek(focused?.path, beside: focused?.cell)
        } else if let shown = peeked, drawnOverlay != nil || !vm.rows.contains(where: { row in
            if case .item(let item) = row { return item.imagePath == shown } else { return false }
        }) {
            // ⌘K covers the list, or the copy was deleted: its larger image goes too.
            hidePeek()
        }
    }

    /// Shows `path` larger beside `cell`, or nothing. A palette not on screen shows no image.
    private func showPeek(_ path: String?, beside cell: NSView?) {
        peeked = path
        guard let path, let cell, panel.isVisible, let image = backend.thumbnail(path) else {
            peek.hide()
            return
        }
        peek.show(image, beside: cell, in: panel)
    }

    private func hidePeek() { showPeek(nil, beside: nil) }

    private func drawChips(_ items: [ViewModel.Chip]) {
        guard items != drawnChips else { return }
        drawnChips = items
        chips.arrangedSubviews.forEach { $0.removeFromSuperview() }
        chips.isHidden = items.isEmpty
        for chip in items {
            let button = ClosureButton(title: "\(chip.token)  ×") { [weak self] in self?.host.setQuery(chip.without) }
            button.bezelStyle = .inline
            button.controlSize = .small
            chips.addArrangedSubview(button)
        }
    }

    /// The tab shown reads at a glance: semibold, in full colour, underlined with the accent; the
    /// other is regular and grey (a weight alone, under the blur, could look the other way round).
    private func drawTabs(_ items: [ViewModel.Tab], active: String) {
        if let drawn = drawnTabs, drawn.0 == items, drawn.1 == active { return }
        drawnTabs = (items, active)
        tabs.arrangedSubviews.forEach { $0.removeFromSuperview() }
        for tab in items {
            let shown = tab.id == active
            let button = ClosureButton(title: tab.label) { [weak self] in self?.host.setTab(tab.id) }
            button.isBordered = false
            button.attributedTitle = NSAttributedString(string: tab.label, attributes: [
                .font: NSFont.systemFont(ofSize: 12, weight: shown ? .semibold : .regular),
                .foregroundColor: shown ? NSColor.labelColor : NSColor.secondaryLabelColor,
            ])
            tabs.addArrangedSubview(button)
            if shown { underline(button) }
        }
    }

    private func underline(_ button: NSButton) {
        let bar = NSView()
        bar.wantsLayer = true
        bar.layer?.backgroundColor = Style.accent.cgColor
        bar.layer?.cornerRadius = 1
        bar.translatesAutoresizingMaskIntoConstraints = false
        button.addSubview(bar)
        NSLayoutConstraint.activate([
            bar.leadingAnchor.constraint(equalTo: button.leadingAnchor),
            bar.trailingAnchor.constraint(equalTo: button.trailingAnchor),
            bar.topAnchor.constraint(equalTo: button.bottomAnchor, constant: 2),
            bar.heightAnchor.constraint(equalToConstant: 2),
        ])
    }

    /// A rounded rectangle that stretches: the shape of the palette, for the blur behind it.
    static func roundedMask(radius: CGFloat) -> NSImage {
        let side = radius * 2 + 1
        let image = NSImage(size: NSSize(width: side, height: side), flipped: false) { rect in
            NSColor.black.setFill()
            NSBezierPath(roundedRect: rect, xRadius: radius, yRadius: radius).fill()
            return true
        }
        image.capInsets = NSEdgeInsets(top: radius, left: radius, bottom: radius, right: radius)
        image.resizingMode = .stretch
        return image
    }

    private func drawOverlay(_ next: Overlay?) {
        if case .settings = next {
            host.closeOverlay()
            onSettings()
            return
        }
        let opened = next != nil && (drawnOverlay == nil || !sameKind(next, drawnOverlay))
        drawnOverlay = next
        overlay.isHidden = next == nil
        guard let next else {
            if panel.firstResponder !== search.currentEditor() { panel.makeFirstResponder(search) }
            return
        }
        overlay.show(next)
        if opened { overlay.focus(in: panel) }
    }

    private func sameKind(_ a: Overlay?, _ b: Overlay?) -> Bool {
        switch (a, b) {
        case (.list(let k1, _, _, _, _, _), .list(let k2, _, _, _, _, _)): return k1 == k2
        case (.preview, .preview), (.edit, .edit), (.access, .access), (.warn, .warn), (.settings, .settings): return true
        default: return false
        }
    }

    /// The pointer over a row: ignored while an overlay covers the list, so ⌘K keeps its subject.
    private func hovered(_ index: Int, _ cell: NSView) {
        guard pointed(at: index) else { return }
        showPeek(list.imagePath(at: index), beside: cell)
    }

    /// The pointer focuses the row under it, where it is: the list does not scroll to it, or the
    /// row brought under the pointer would be focused in turn, and so on up the list.
    @discardableResult
    private func pointed(at index: Int) -> Bool {
        guard drawnOverlay == nil else { return false }
        list.followsFocus = false
        host.hover(index)
        return true
    }

    @objc private func openActions() { host.openActions() }

    // MARK: Typing and keys

    func controlTextDidChange(_ obj: Notification) {
        guard (obj.object as? NSTextField) === search else { return }
        hidePeek()
        host.setQuery(search.stringValue)
    }

    /// Sends the key to the palette's routing; true when it was the palette's.
    private func key(_ event: NSEvent) -> Bool {
        let flags = event.modifierFlags.intersection(.deviceIndependentFlagsMask)
        let press = Press(key: Palette.keyName(event), meta: flags.contains(.command), ctrl: flags.contains(.control),
                          alt: flags.contains(.option), shift: flags.contains(.shift), isRepeat: event.isARepeat)
        return send(press)
    }

    /// ⌘A, ⌘C, ⌘X, ⌘V, ⌘Z, ⇧⌘Z in a text field: without an Edit menu, the field never gets them
    /// unless they are handed to it. True when a field took the action.
    private func edit(_ event: NSEvent) -> Bool {
        let flags = event.modifierFlags.intersection(.deviceIndependentFlagsMask)
        guard let action = TextEditing.action(key: event.charactersIgnoringModifiers ?? "", command: flags.contains(.command),
                                              shift: flags.contains(.shift), option: flags.contains(.option),
                                              control: flags.contains(.control)),
              let field = panel.firstResponder as? NSText else { return false }
        return field.tryToPerform(action, with: nil)
    }

    /// A key moves the focus where the list must follow it.
    private func send(_ press: Press) -> Bool {
        let editor = search.currentEditor()
        let inSearch = panel.firstResponder === editor
        let range = editor?.selectedRange ?? NSRange(location: 0, length: 0)
        let selected = inSearch && range.length > 0
        let all = selected && range.location == 0 && range.length == search.stringValue.utf16.count
        list.followsFocus = true
        peekFollowsKeys = press.key == "ArrowUp" || press.key == "ArrowDown"
        return host.key(press, typingElsewhere: boardBar.isTyping(in: panel), queryTextSelected: selected,
                        queryAllSelected: all)
    }

    /// The name KeyboardEvent.key gives the key.
    static func keyName(_ event: NSEvent) -> String {
        switch Int(event.keyCode) {
        case 125: return "ArrowDown"
        case 126: return "ArrowUp"
        case 123: return "ArrowLeft"
        case 124: return "ArrowRight"
        case 36, 76: return "Enter"
        case 53: return "Escape"
        case 48: return "Tab"
        case 51: return "Backspace"
        case 117: return "Delete"
        default: return event.charactersIgnoringModifiers ?? ""
        }
    }
}

/// An AppKit button whose action is a closure.
final class ClosureButton: NSButton {
    private var handler: () -> Void = {}

    convenience init(title: String, _ handler: @escaping () -> Void) {
        self.init(title: title, target: nil, action: nil)
        self.handler = handler
        target = self
        action = #selector(fire)
    }

    @objc private func fire() { handler() }
}
