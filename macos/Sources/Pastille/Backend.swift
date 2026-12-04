// SPDX-License-Identifier: MIT
// The native side of the palette, as linux/lib/backend.js is in GNOME Shell: it answers the palette's
// commands (the history on disk, pasting, reading images, opening a source) and records copies.

import AppKit
import PastilleKit
import UniformTypeIdentifiers

final class Backend: HostBackend {
    let store: Store
    let clipboard: Clipboard
    weak var host: PaletteHost?
    /// The palette draws again; set by the app.
    var onRedraw: () -> Void = {}
    var onHide: () -> Void = {}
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
    /// The folder a board is exported to, or imported from (TASK-37): the person picks it, nil when
    /// cancelled. A panel of the system by default; the tests answer for the person.
    var pickFolder: (_ mode: String, _ lang: String, _ done: @escaping (URL?) -> Void) -> Void = Backend.folderPanel
    /// Where a backup goes (`backup`, with the name proposed), or which one to restore (`restore`)
    /// (TASK-38): the person picks it, nil when cancelled. A panel of the system by default.
    var pickFile: (_ mode: String, _ name: String, _ lang: String, _ done: @escaping (URL?) -> Void) -> Void = Backend.filePanel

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

    func forgetThumbnails() { thumbnails.removeAllObjects() }

    /// An image of the history, or an image file copied as a file (a capture), read where it lies.
    func thumbnail(_ path: String) -> NSImage? {
        if let cached = thumbnails.object(forKey: path as NSString) { return cached }
        guard let data = (try? store.readPNG(path: path)) ?? ImageFile.read(path), let shown = ImageFile.downsampled(data) else { return nil }
        let image = NSImage(cgImage: shown.image, size: shown.size)
        thumbnails.setObject(image, forKey: path as NSString)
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
        case "tray_state":
            if args["pasted"] as? Bool == true { onPasted() }
            if args.keys.contains("queue") { onQueue(QueueProgress(json: args["queue"])) }
            reply(.success(nil))
        case "open_source": reply(openSource(url: args["url"] as? String, bundle: args["bundle"] as? String))
        case "export_board": exportBoard(args, reply: reply)
        case "import_board": importBoard(reply: reply)
        case "read_image": reply(Result { try BackupFile.image(at: args["path"] as? String ?? "", store: store) as Any? })
        case "save_image": reply(Result { try BackupFile.storeImage(args["png"] as? String ?? "", store: store) as Any? })
        case "save_backup": saveBackup(args, reply: reply)
        case "open_backup": openBackup(reply: reply)
        case "report_open":
            Log.info("slow opening: \(args["ms"] ?? "?") ms")
            reply(.success(nil))
        case "authenticate": authenticate(args["reason"] as? String, reply: reply)
        case "ready": reply(.success(nil))
        // After a backup's key (TASK-38): scrypt's 128 MB let go now, once the palette's call is over.
        case "release_memory":
            DispatchQueue.main.async { [weak self] in self?.host?.collectGarbage() }
            reply(.success(nil))
        default:
            Log.error("unknown command \(command)")
            reply(.failure(BackendError("unknown command \(command)")))
        }
    }

    /// A board's folder, written where the person picks; nil when no folder was picked.
    private func exportBoard(_ args: [String: Any], reply: @escaping (Result<Any?, Error>) -> Void) {
        pickFolder("export", settings.lang) { [store] parent in
            guard let parent else { reply(.success(nil)); return }
            reply(Result {
                try BoardFolder.write(to: parent, folder: args["folder"] as? String ?? "", files: args["files"] as? [[String: Any]] ?? [],
                                      images: args["images"] as? [[String: Any]] ?? [], store: store).path as Any?
            })
        }
    }

    /// The folder of an exported board, read back: board.json and its images, stored again.
    private func importBoard(reply: @escaping (Result<Any?, Error>) -> Void) {
        pickFolder("import", settings.lang) { [store] dir in
            guard let dir else { reply(.success(nil)); return }
            reply(Result { try BoardFolder.read(from: dir, store: store) as Any? })
        }
    }

    /// A backup, written where the person picks; nil when nothing was picked.
    private func saveBackup(_ args: [String: Any], reply: @escaping (Result<Any?, Error>) -> Void) {
        guard let name = args["name"] as? String, BackupFile.validName(name), let data = args["data"] as? String else {
            reply(.failure(BackendError("save_backup: invalid backup")))
            return
        }
        pickFile("backup", name, settings.lang) { url in
            guard let url else { reply(.success(nil)); return }
            reply(Result<Any?, Error> { try BackupFile.write(data, to: url); return url.path })
        }
    }

    /// The backup the person picks, in base64; nil when nothing was picked.
    private func openBackup(reply: @escaping (Result<Any?, Error>) -> Void) {
        pickFile("restore", "", settings.lang) { url in
            guard let url else { reply(.success(nil)); return }
            reply(Result { try BackupFile.read(url) as Any? })
        }
    }

    static func filePanel(_ mode: String, _ name: String, _ lang: String, _ done: @escaping (URL?) -> Void) {
        let french = lang == "fr"
        let type = UTType(filenameExtension: "pastille") ?? .data
        let panel: NSSavePanel
        if mode == "backup" {
            panel = NSSavePanel()
            panel.nameFieldStringValue = name
            panel.message = french ? "Sauvegarder l’historique dans" : "Back up the history to"
            panel.prompt = french ? "Sauvegarder" : "Back up"
        } else {
            let open = NSOpenPanel()
            open.canChooseFiles = true
            open.canChooseDirectories = false
            open.allowsMultipleSelection = false
            open.message = french ? "Restaurer une sauvegarde de Pastille" : "Restore a Pastille backup"
            open.prompt = french ? "Restaurer" : "Restore"
            panel = open
        }
        panel.allowedContentTypes = [type]
        NSApp.activate(ignoringOtherApps: true)
        panel.begin { response in done(response == .OK ? panel.url : nil) }
    }

    static func folderPanel(_ mode: String, _ lang: String, _ done: @escaping (URL?) -> Void) {
        let panel = NSOpenPanel()
        panel.canChooseDirectories = true
        panel.canChooseFiles = false
        panel.allowsMultipleSelection = false
        panel.canCreateDirectories = mode == "export"
        let french = lang == "fr"
        panel.message = mode == "export"
            ? (french ? "Exporter le tableau dans" : "Export the board to")
            : (french ? "Importer le tableau d’un dossier" : "Import the board of a folder")
        panel.prompt = mode == "export" ? (french ? "Exporter" : "Export") : (french ? "Importer" : "Import")
        NSApp.activate(ignoringOtherApps: true)
        panel.begin { response in done(response == .OK ? panel.url : nil) }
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
