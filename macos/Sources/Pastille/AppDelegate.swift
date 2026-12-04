// SPDX-License-Identifier: MIT
// The app: a menu bar icon, the palette behind a global shortcut, the clipboard read a few times
// a second, and nothing else on screen. The palette's behaviour is the web palette's code, run by
// JavaScriptCore; Swift draws it and does what it asks of the system.

import AppKit
import PastilleKit

final class AppDelegate: NSObject, NSApplicationDelegate {
    private var backend: Backend!
    private var host: PaletteHost!
    /// The palette exists while it is used: a few seconds after it closes, it is let go.
    private var palette: Palette?
    private var reliefWork: DispatchWorkItem?
    private var status: StatusItem!
    private var settingsWindow: SettingsWindow!
    private var hotKey: HotKey!
    private var shortcut = ""
    /// The second copy's shortcut (TASK-5), and whether macOS took it.
    private var secondKey: HotKey!
    private var secondShortcut = ""
    private var secondTaken = false
    private var poller: Timer?
    private var pasteKey: PasteKeyTap!
    private let updater = Updater.make()

    /// The history key is read away from the main thread: macOS may ask for the keychain, and the
    /// app must not freeze while the question waits for an answer.
    func applicationDidFinishLaunching(_ notification: Notification) {
        let bundle = Bundle.main.bundleIdentifier ?? ownBundle
        let dir = Store.defaultDir(bundle: bundle)
        let build = Build(bundle: bundle)
        DispatchQueue.global(qos: .userInitiated).async {
            let key = build.keyInFile ? try? Store.devKey(dir: dir) : Keychain.historyKey()
            DispatchQueue.main.async {
                do {
                    try self.start(dir: dir, key: key, build: build)
                } catch {
                    Log.error("could not start: \(error)")
                    NSApp.terminate(nil)
                }
            }
        }
    }

    private func start(dir: URL, key: Data?, build: Build) throws {
        let store = try Store(dir: dir, key: key)
        let board = build.pasteboardName.map { NSPasteboard(name: NSPasteboard.Name($0)) } ?? .general
        backend = try Backend(store: store, clipboard: Clipboard(board))
        guard let script = Bundle.main.url(forResource: "engine", withExtension: "js") else {
            throw HostError.script("engine.js missing from the app")
        }
        host = try PaletteHost(script: String(contentsOf: script, encoding: .utf8), backend: backend)
        backend.host = host
        status = StatusItem(backend: backend, updater: updater, persists: store.persists)
        settingsWindow = SettingsWindow(host: host, updater: updater)
        hotKey = HotKey { [weak self] in self?.toggle() }
        // Not while the palette is open: its keys are its own then.
        secondKey = HotKey(id: 2) { [weak self] in if self?.palette?.isOpen != true { self?.host.pasteSecond() } }
        settingsWindow.pasteSecondTaken = { [weak self] in self?.secondTaken ?? false }

        backend.onRedraw = { [weak self] in self?.palette?.setNeedsRender() }
        backend.onHide = { [weak self] in self?.palette?.close() }
        backend.onShow = { [weak self] in if self?.palette?.isOpen != true { self?.openPalette() } }
        backend.onPasted = { [weak self] in self?.status.showPasted() }
        // In the palette's own search field, ⌘V stays a paste of text.
        pasteKey = PasteKeyTap(onPress: { [weak self] in self?.host.emit("paste-key") },
                               letThrough: { [weak self] in self?.palette?.isOpen ?? false })
        backend.onPasteKey = { [weak self] on in if on { self?.pasteKey.arm() } else { self?.pasteKey.disarm() } }
        backend.onQueue = { [weak self] in self?.status.showQueue($0) }
        backend.onSettings = { [weak self] in self?.apply($0) }
        status.onOpen = { [weak self] in self?.toggle(fromIcon: true) }
        status.onSettings = { [weak self] in self?.openSettings() }
        status.onMenu = { [weak self] in self?.palette?.close() }
        settingsWindow.onChange = { [weak self] in self?.palette?.setNeedsRender() }

        apply(backend.settings)
        host.start()
        // Loading the history leaves free pages behind: give them back once it is done.
        DispatchQueue.main.asyncAfter(deadline: .now() + 2) { [weak self] in
            self?.host.collectGarbage()
            Memory.relieve()
        }
        poller = Timer.scheduledTimer(withTimeInterval: Backend.pollInterval, repeats: true) { [weak self] _ in self?.backend.poll() }
        NSAppleEventManager.shared().setEventHandler(self, andSelector: #selector(openURL(_:reply:)),
                                                     forEventClass: AEEventClass(kInternetEventClass), andEventID: AEEventID(kAEGetURL))
        try? LoginAgent.apply(enabled: backend.settings.openAtLogin)
        if !store.persists { warnUnsealed() }
        // A pastille:// link or the shortcut may have opened the palette during the wait.
        if !CommandLine.arguments.contains("--hidden") {
            status.whenPlaced { [weak self] in if self?.palette?.isOpen != true { self?.openPalette(fromIcon: true) } }
        }
        Log.info("ready")
    }

    /// The keychain gave no key: say so once, plainly, rather than keep a history in clear.
    private func warnUnsealed() {
        Log.error("no history key: the history stays in memory for this session")
        let words = NativeWords.unsealed(backend.settings.lang)
        let alert = NSAlert()
        alert.alertStyle = .warning
        alert.messageText = words.title
        alert.informativeText = words.body
        alert.addButton(withTitle: words.keep)
        alert.addButton(withTitle: words.quit)
        NSApp.activate(ignoringOtherApps: true)
        if alert.runModal() == .alertSecondButtonReturn { NSApp.terminate(nil) }
    }

    /// What acts outside the palette: the shortcut that opens it, and the one that pastes the second copy.
    private func apply(_ settings: Settings) {
        if settings.openShortcut != shortcut {
            shortcut = settings.openShortcut
            hotKey.register(shortcut)
        }
        if settings.pasteSecondShortcut != secondShortcut {
            secondShortcut = settings.pasteSecondShortcut
            secondTaken = !secondKey.register(secondShortcut)
        }
    }

    /// `fromIcon` when the menu bar icon was clicked: the palette then hangs under it, on its screen.
    private func toggle(fromIcon: Bool = false) {
        if palette?.isOpen == true { palette?.close() } else { openPalette(fromIcon: fromIcon) }
    }

    private func openPalette(fromIcon: Bool = false) {
        reliefWork?.cancel()
        let palette = self.palette ?? makePalette()
        self.palette = palette
        palette.open(under: status.frame, fromIcon: fromIcon)
        status.showOpen(true)
    }

    private func makePalette() -> Palette {
        let palette = Palette(host: host, backend: backend)
        palette.onSettings = { [weak self] in self?.openSettings() }
        palette.iconFrame = { [weak self] in self?.status.frame }
        palette.onClosed = { [weak self] in
            self?.status.showOpen(false)
            self?.scheduleRelief()
        }
        return palette
    }

    /// How long a closed palette is kept, for a quick reopening.
    private static let reliefDelay: TimeInterval = 3

    /// Once the palette has stayed closed a moment, it goes, with the images it showed, and the
    /// memory they took goes back to the system: a closed palette costs only the history.
    private func scheduleRelief() {
        reliefWork?.cancel()
        let work = DispatchWorkItem { [weak self] in
            guard let self, self.palette?.isOpen != true else { return }
            self.palette = nil
            self.backend.forgetThumbnails()
            self.host.forgetSearches()
            self.host.collectGarbage()
            Memory.relieve()
            // AppKit lets the palette's views go a moment later: their pages go back then.
            DispatchQueue.main.asyncAfter(deadline: .now() + 2) { Memory.relieve() }
        }
        reliefWork = work
        DispatchQueue.main.asyncAfter(deadline: .now() + AppDelegate.reliefDelay, execute: work)
    }

    private func openSettings() {
        palette?.close()
        settingsWindow.show()
    }

    /// pastille://open shows the palette; pastille://search?q=… shows it on that search.
    @objc private func openURL(_ event: NSAppleEventDescriptor, reply: NSAppleEventDescriptor) {
        guard let text = event.paramDescriptor(forKeyword: keyDirectObject)?.stringValue,
              let url = URLComponents(string: text), url.scheme?.hasPrefix("pastille") == true else { return }
        openPalette()
        if url.host == "search", let q = url.queryItems?.first(where: { $0.name == "q" })?.value {
            host.emit("search", ["q": q])
        }
    }
}
