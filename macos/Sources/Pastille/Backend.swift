// SPDX-License-Identifier: MIT
// The native side of the palette, as linux/lib/backend.js is in GNOME Shell: it answers the palette's
// commands (the history on disk, pasting, reading images, opening a source) and records copies.

import AppKit
import PastilleKit

final class Backend: HostBackend {
    let store: Store
    let clipboard: Clipboard
    weak var host: PaletteHost?
    /// The palette draws again; set by the app.
    var onRedraw: () -> Void = {}
    var onHide: () -> Void = {}
    /// The palette opened on a copy to be seen before it is pasted (TASK-5).
    var onShow: () -> Void = {}
    /// For the scroll test: told of each row image decoded (nil in the app).
    var onRowDecode: ((String) -> Void)?
    var onPasted: () -> Void = {}
    /// Copies wait to be pasted one by one: ⌘V, in any app, asks the palette for the next one.
    var onPasteKey: (Bool) -> Void = { _ in }
    var onQueue: (QueueProgress?) -> Void = { _ in }
    var onSettings: (Settings) -> Void = { _ in }
    private(set) var settings: Settings
    private var waiting: [[String: Any]] = []
    private var lastChange: Int
    /// The next copy is let go, whatever it is (the menu's "don't keep the next copy").
    private(set) var skipsNextCopy = false
    private let ocrQueue = DispatchQueue(label: "pastille.ocr", qos: .utility)
    private let thumbnails = NSCache<NSString, NSImage>()
    /// Rows' images, a few kilobytes each: those of a few pages around the rows in sight (TASK-7).
    private let rowThumbnails: NSCache<NSString, NSImage> = {
        let cache = NSCache<NSString, NSImage>()
        cache.countLimit = 120
        return cache
    }()

    init(store: Store, clipboard: Clipboard = Clipboard()) throws {
        self.store = store
        self.clipboard = clipboard
        settings = Settings.restore(store.loadSettings(), lang: Backend.systemLang())
        lastChange = clipboard.changeCount
    }

    /// French when it comes first in the system's languages, English otherwise.
    static func systemLang() -> String { Locale.preferredLanguages.first?.hasPrefix("fr") == true ? "fr" : "en" }

    /// Fills the fields an older settings file lacks, so it decodes; the palette normalises the rest.
    static func complete(_ json: String) -> String {
        let raw = (try? JSONSerialization.jsonObject(with: Data(json.utf8))) as? [String: Any] ?? [:]
        let full = Settings.defaults(lang: systemLang()).dictionary.merging(raw) { _, new in new }
        return (try? JSONSerialization.data(withJSONObject: full)).map { String(decoding: $0, as: UTF8.self) } ?? "{}"
    }

    // MARK: Recording

    /// How often the app checks the clipboard: macOS tells no one when something is copied.
    static let pollInterval: TimeInterval = 0.4

    /// Called every `pollInterval`: records what was copied since, or says why not.
    func poll() {
        let change = clipboard.changeCount
        guard change != lastChange else { return }
        lastChange = change
        let snapshot = clipboard.snapshot()
        if isOwn(snapshot) || settings.captureRules.paused(at: Date()) { return }
        if skipsNextCopy { skipsNextCopy = false; return }
        if let reason = refusal(snapshot, settings.captureRules) {
            host?.emit("ignored", ["reason": reason.rawValue])
            return
        }
        guard var clip = clipboard.read(snapshot, saveImage: { [store] hash, png in
            do { return try store.savePNG(hash: hash, png: png) } catch {
                Log.error("image not kept: \(error)")
                return nil
            }
        }) else { return }
        clip.copiedAt = (Date().timeIntervalSince1970 * 1000).rounded()
        guard let data = try? JSONEncoder().encode(clip),
              let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return }
        waiting.append(json)
        host?.emit("clips")
    }

    func forgetThumbnails() {
        thumbnails.removeAllObjects()
        rowThumbnails.removeAllObjects()
    }

    /// An image of the history, or an image file copied as a file (a capture), read where it lies, as
    /// the preview shows it.
    func thumbnail(_ path: String) -> NSImage? {
        image(path, maxPixels: ImageFile.shownPixels, in: thumbnails) { NSImage(cgImage: $0.image, size: $0.size) }
    }

    /// The same image as its row shows it: decoded at the row's size, never the preview's 1024 pixels
    /// (4 MB for a screenshot) for 24 points. Its size is its pixels: the row scales it to its 24 points.
    func rowThumbnail(_ path: String) -> NSImage? {
        image(path, maxPixels: ImageFile.rowPixels, in: rowThumbnails) { shown in
            self.onRowDecode?(path)
            return NSImage(cgImage: shown.image, size: CGSize(width: shown.image.width, height: shown.image.height))
        }
    }

    private func image(_ path: String, maxPixels: Int, in cache: NSCache<NSString, NSImage>,
                       made: ((image: CGImage, size: CGSize)) -> NSImage) -> NSImage? {
        if let cached = cache.object(forKey: path as NSString) { return cached }
        guard let data = (try? store.readPNG(path: path)) ?? ImageFile.read(path),
              let shown = ImageFile.downsampled(data, maxPixels: maxPixels) else { return nil }
        let image = made(shown)
        cache.setObject(image, forKey: path as NSString)
        return image
    }

    // MARK: HostBackend

    func redraw() { onRedraw() }

    func invoke(_ command: String, args: [String: Any], reply: @escaping (Result<Any?, Error>) -> Void) {
        switch command {
        case "load_state": reply(.success(store.loadState()))
        case "save_state": reply(saveState(args))
        case "take_clips":
            reply(.success(waiting))
            waiting = []
        case "load_settings": reply(.success(settings.dictionary))
        case "save_settings": reply(saveSettings(args["settings"]))
        case "open_shortcut": reply(.success(settings.openShortcut))
        case "ocr_engine": reply(.success("vision"))
        case "ocr": readImage(args["path"] as? String, reply: reply)
        case "ocr_file": readImageFile(args["path"] as? String, reply: reply)
        case "target_app": reply(.success(targetApp()))
        case "accessibility_status": reply(.success(Accessibility.trusted))
        case "open_accessibility_settings": Accessibility.request(); reply(.success(nil))
        case "paste": reply(paste(args["clip"], press: true))
        case "copy": reply(paste(args["clip"], press: false))
        case "press_paste": reply(pressPaste())
        case "paste_key":
            onPasteKey(args["armed"] as? Bool == true)
            reply(.success(nil))
        case "hide_window": onHide(); reply(.success(nil))
        case "show_window": onShow(); reply(.success(nil))
        case "tray_state":
            if args["pasted"] as? Bool == true { onPasted() }
            if args.keys.contains("queue") { onQueue(QueueProgress(json: args["queue"])) }
            reply(.success(nil))
        case "open_source": reply(openSource(url: args["url"] as? String, bundle: args["bundle"] as? String))
        case "report_open":
            Log.info("slow opening: \(args["ms"] ?? "?") ms")
            reply(.success(nil))
        case "authenticate": authenticate(args["reason"] as? String, reply: reply)
        case "ready": reply(.success(nil))
        default:
            Log.error("unknown command \(command)")
            reply(.failure(BackendError("unknown command \(command)")))
        }
    }

    /// Touch ID or the password, for the palette's lock; macOS shows `reason` in its prompt.
    private func authenticate(_ reason: String?, reply: @escaping (Result<Any?, Error>) -> Void) {
        guard let reason, !reason.isEmpty else { reply(.failure(BackendError("authenticate: no reason"))); return }
        Owner.authenticate(reason: reason) { answer in reply(answer.map { opened -> Any? in opened }) }
    }

    private func saveState(_ args: [String: Any]) -> Result<Any?, Error> {
        do {
            try store.saveState(args["json"] as? String ?? "")
            let pending = waiting.compactMap { $0["imagePath"] as? String }
            _ = store.gcImages(keep: (args["images"] as? [String] ?? []) + pending)
            return .success(nil)
        } catch {
            Log.error("history not saved: \(error)")
            return .failure(error)
        }
    }

    private func saveSettings(_ raw: Any?) -> Result<Any?, Error> {
        do {
            let data = try JSONSerialization.data(withJSONObject: raw ?? [:])
            let next = try Settings.decode(Backend.complete(String(decoding: data, as: UTF8.self)))
            try store.saveSettings(next.json())
            try LoginAgent.apply(enabled: next.openAtLogin)
            settings = next
            onSettings(next)
            return .success(next.dictionary)
        } catch {
            Log.error("settings not saved: \(error)")
            return .failure(error)
        }
    }

    /// The menu's pause: an hour without recording, or recording again.
    func togglePause() {
        var next = settings
        let now = Date().timeIntervalSince1970 * 1000
        next.pausedUntil = settings.pausedUntil > now ? 0 : now + 3_600_000
        _ = saveSettings(next.dictionary)
        host?.emit("settings-changed")
    }

    var paused: Bool { settings.captureRules.paused(at: Date()) }

    func toggleSkipNextCopy() { skipsNextCopy.toggle() }

    private func readImage(_ path: String?, reply: @escaping (Result<Any?, Error>) -> Void) {
        guard let path else { reply(.failure(BackendError("no image"))); return }
        ocrQueue.async { [store] in
            let text = (try? store.readPNG(path: path)).map(OCR.text(png:)) ?? ""
            DispatchQueue.main.async { reply(.success(text)) }
        }
    }

    /// Reads an image file copied as a file (a capture, a Finder copy), where it lies.
    private func readImageFile(_ path: String?, reply: @escaping (Result<Any?, Error>) -> Void) {
        guard let path else { reply(.failure(BackendError("no file"))); return }
        ocrQueue.async {
            let text = OCR.text(file: path)
            DispatchQueue.main.async { reply(.success(text)) }
        }
    }

    /// The app a paste goes to: the one in front, since the palette is a panel that never takes the
    /// focus; nil when Pastille itself is in front (its settings window).
    private func targetApp() -> String? {
        let bundle = NSWorkspace.shared.frontmostApplication?.bundleIdentifier
        return bundle == ownBundle ? nil : bundle
    }

    /// Writes the paste and, when asked, presses ⌘V in the app in front, once the palette is gone.
    private func paste(_ raw: Any?, press: Bool) -> Result<Any?, Error> {
        let content = PasteContent(json: raw as? [String: Any] ?? [:])
        if press && !Accessibility.trusted { return .failure(BackendError("accessibility")) }
        do {
            let image = content.imagePath.flatMap { try? store.readPNG(path: $0) }
            try clipboard.write(content, image: image)
            lastChange = clipboard.changeCount
        } catch {
            return .failure(error)
        }
        onHide()
        if press {
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.05) {
                do { try Accessibility.pressPaste() } catch { Log.error("simulated paste failed: \(error)") }
            }
        }
        return .success(nil)
    }

    /// The next copy of the queue is on the pasteboard already: only ⌘V is pressed.
    private func pressPaste() -> Result<Any?, Error> {
        do {
            try Accessibility.pressPaste()
            return .success(nil)
        } catch {
            return .failure(error)
        }
    }

    /// Opens the web page a copy came from, or else the app it was made in.
    private func openSource(url: String?, bundle: String?) -> Result<Any?, Error> {
        if let url, let link = URL(string: url), ["http", "https"].contains(link.scheme ?? "") {
            NSWorkspace.shared.open(link)
            return .success(nil)
        }
        if let bundle, let app = NSWorkspace.shared.urlForApplication(withBundleIdentifier: bundle) {
            NSWorkspace.shared.openApplication(at: app, configuration: .init())
            return .success(nil)
        }
        return .failure(BackendError("nothing to open"))
    }
}
