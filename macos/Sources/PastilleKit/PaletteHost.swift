// SPDX-License-Identifier: MIT
// The palette's code (app/src/host.ts: the web palette's controller without a screen) run by
// JavaScriptCore, a JavaScript engine with no web page and no extra process. Swift answers its
// commands (app/src/native.ts), as the GNOME Shell extension does, and draws the view it describes.

import CryptoKit
import Foundation
import JavaScriptCore

public enum HostError: Error, CustomStringConvertible {
    case script(String)

    public var description: String {
        switch self { case .script(let m): return "palette script: \(m)" }
    }
}

/// What the palette's code asks of the system.
public protocol HostBackend: AnyObject {
    /// Answers a command (load_state, paste, ocr…) with a JSON value, now or later, on the main thread.
    func invoke(_ command: String, args: [String: Any], reply: @escaping (Result<Any?, Error>) -> Void)
    /// The palette changed: draw `PaletteHost.view()` again.
    func redraw()
}

public struct BackendError: Error, CustomStringConvertible {
    public let description: String
    public init(_ description: String) { self.description = description }
}

/// A key as the palette's code reads it (KeyboardEvent.key and its modifiers).
public struct Press: Encodable {
    public let key: String
    public let meta, ctrl, alt, shift: Bool
    /// The key is held down and this press is its automatic repeat.
    public let isRepeat: Bool
    public init(key: String, meta: Bool = false, ctrl: Bool = false, alt: Bool = false, shift: Bool = false,
                isRepeat: Bool = false) {
        (self.key, self.meta, self.ctrl, self.alt, self.shift, self.isRepeat) = (key, meta, ctrl, alt, shift, isRepeat)
    }
}

public final class PaletteHost {
    private let context: JSContext
    private let api: JSValue
    private weak var backend: HostBackend?
    private var timers: [Int: Timer] = [:]
    private var nextTimer = 1
    private var lastError: String?

    public init(script: String, backend: HostBackend) throws {
        guard let context = JSContext() else { throw HostError.script("no JavaScript context") }
        self.context = context
        self.backend = backend
        var failure: String?
        context.exceptionHandler = { _, exception in failure = exception?.toString() }
        let native = JSValue(newObjectIn: context)!
        context.setObject(native, forKeyedSubscript: "__native" as NSString)
        context.evaluateScript(script)
        guard failure == nil, let api = context.objectForKeyedSubscript("PastilleBundle")?.objectForKeyedSubscript("PastilleHost"),
              api.isObject else {
            throw HostError.script(failure ?? "PastilleHost missing")
        }
        self.api = api
        context.exceptionHandler = { [weak self] _, exception in
            let message = exception?.toString() ?? "unknown"
            self?.lastError = message
            Log.error("palette script: \(message)")
        }
        install(native)
    }

    // MARK: What the script calls

    private func install(_ native: JSValue) {
        let log: @convention(block) (String) -> Void = { Log.info($0) }
        let uuid: @convention(block) () -> String = { UUID().uuidString.lowercased() }
        let sha256: @convention(block) ([UInt8]) -> String = { Hex.encode(Data(SHA256.hash(data: Data($0)))) }
        let redraw: @convention(block) () -> Void = { [weak self] in self?.backend?.redraw() }
        let timer: @convention(block) (JSValue, Double, Bool) -> Int = { [weak self] fn, ms, repeats in
            self?.schedule(fn, ms: ms, repeats: repeats) ?? 0
        }
        let clearTimer: @convention(block) (Int) -> Void = { [weak self] id in
            self?.timers.removeValue(forKey: id)?.invalidate()
        }
        let invoke: @convention(block) (String, String, JSValue, JSValue) -> Void = { [weak self] command, json, resolve, reject in
            self?.invoke(command, json: json, resolve: resolve, reject: reject)
        }
        for (name, block) in [("log", log), ("uuid", uuid), ("sha256", sha256), ("redraw", redraw), ("timer", timer),
                              ("clearTimer", clearTimer), ("invoke", invoke)] as [(String, Any)] {
            native.setObject(block, forKeyedSubscript: name as NSString)
        }
    }

    /// A host let go stops its script's timers: otherwise they would keep running its code (the
    /// retention every few minutes, the search being prepared) for nobody.
    deinit {
        timers.values.forEach { $0.invalidate() }
    }

    private func schedule(_ fn: JSValue, ms: Double, repeats: Bool) -> Int {
        let id = nextTimer
        nextTimer += 1
        let timer = Timer(timeInterval: max(ms, 0) / 1000, repeats: repeats) { [weak self] _ in
            if !repeats { self?.timers.removeValue(forKey: id) }
            fn.call(withArguments: [])
        }
        RunLoop.main.add(timer, forMode: .common)
        timers[id] = timer
        return id
    }

    private func invoke(_ command: String, json: String, resolve: JSValue, reject: JSValue) {
        let args = (try? JSONSerialization.jsonObject(with: Data(json.utf8))) as? [String: Any] ?? [:]
        guard let backend else { reject.call(withArguments: ["no backend"]); return }
        backend.invoke(command, args: args) { result in
            switch result {
            case .success(let value):
                let data = (try? JSONSerialization.data(withJSONObject: value ?? NSNull(), options: [.fragmentsAllowed])) ?? Data("null".utf8)
                resolve.call(withArguments: [String(decoding: data, as: UTF8.self)])
            case .failure(let error):
                reject.call(withArguments: [String(describing: error)])
            }
        }
    }

    // MARK: What Swift calls

    @discardableResult
    private func call(_ name: String, _ args: Any...) -> JSValue? {
        lastError = nil
        return api.invokeMethod(name, withArguments: args)
    }

    public func start() { call("start") }

    /// Lets the copies' search texts go, for a palette that stays closed; they come back at the next search.
    public func forgetSearches() { call("forgetSearches") }

    /// JavaScriptCore's synchronous collection, when this macOS exports it. The public
    /// `JSGarbageCollect` only reports an abandoned object graph: the heap then stays as large as the
    /// palette left it (20 MB instead of 10 with 10,000 copies, measured). Found once; when a macOS
    /// stops exporting it, `JSGarbageCollect` alone still runs.
    static let synchronousCollection: (@convention(c) (JSContextRef?) -> Void)? = {
        guard let symbol = dlsym(UnsafeMutableRawPointer(bitPattern: -2), "JSSynchronousGarbageCollectForDebugging") else { return nil }
        return unsafeBitCast(symbol, to: (@convention(c) (JSContextRef?) -> Void).self)
    }()

    /// Lets JavaScriptCore free, now, what the palette's code no longer holds.
    public func collectGarbage() {
        PaletteHost.synchronousCollection?(context.jsGlobalContextRef)
        JSGarbageCollect(context.jsGlobalContextRef)
    }

    /// The palette as the script computes it now; with `rows`, only that window of the list.
    public func view(rows window: Range<Int>? = nil) throws -> ViewModel {
        let value = window.map { call("view", $0.lowerBound, $0.count) } ?? call("view")
        guard let json = value?.toString(), lastError == nil else { throw HostError.script(lastError ?? "no view") }
        return try JSONDecoder().decode(ViewModel.self, from: Data(json.utf8))
    }

    /// Rows of the list as last computed, for a list being scrolled.
    public func rows(_ window: Range<Int>) throws -> [ViewRow] {
        guard let json = call("rows", window.lowerBound, window.count)?.toString(), lastError == nil else {
            throw HostError.script(lastError ?? "no rows")
        }
        return try JSONDecoder().decode([ViewRow].self, from: Data(json.utf8))
    }

    /// True when the key was the palette's.
    public func key(_ press: Press, typingElsewhere: Bool = false, queryTextSelected: Bool = false,
                    queryAllSelected: Bool = false) -> Bool {
        let where_: [String: Any] = ["typingElsewhere": typingElsewhere, "queryTextSelected": queryTextSelected,
                                     "queryAllSelected": queryAllSelected]
        let p: [String: Any] = ["key": press.key, "meta": press.meta, "ctrl": press.ctrl, "alt": press.alt, "shift": press.shift,
                                "repeat": press.isRepeat]
        return call("key", p, where_)?.toBool() ?? false
    }

    public func setQuery(_ q: String) { call("setQuery", q) }
    public func setOverlayQuery(_ q: String) { call("setOverlayQuery", q) }
    public func choose(_ index: Int) { call("choose", index) }
    public func hover(_ index: Int) { call("hover", index) }
    public func click(_ index: Int, shift: Bool, command: Bool) { call("click", index, shift, command) }
    public func setTab(_ tab: String) { call("setTab", tab) }
    /// A copy dropped on a board, and one dragged to another place of the board shown (TASK-16).
    public func pinToBoard(_ index: Int, _ board: String) { call("pinToBoard", index, board) }
    public func moveInBoard(_ index: Int, to: Int) { call("moveInBoard", index, to) }
    /// What copy `index` carries when dragged out: what pasting it would write; nil for no copy.
    public func dragContent(_ index: Int) -> PasteContent? {
        guard let json = call("dragContent", index)?.toString(),
              let raw = (try? JSONSerialization.jsonObject(with: Data(json.utf8), options: .fragmentsAllowed)) as? [String: Any]
        else { return nil }
        return PasteContent(json: raw)
    }
    public func setBoard(_ id: String) { call("setBoard", id) }
    public func newBoard() { call("newBoard") }
    public func addSnippet(_ text: String) { call("addSnippet", text) }
    public func openActions() { call("openActions") }
    public func closeOverlay() { call("closeOverlay") }
    public func saveEdit() { call("saveEdit") }
    public func openAccessSettings() { call("openAccessSettings") }
    public func copyInstead() { call("copyInstead") }
    public func pasteAnyway() { call("pasteAnyway") }
    public func allow(_ bundle: String) { call("allow", bundle) }
    public func exclude(_ app: SourceApp) {
        call("exclude", (try? JSONEncoder().encode(app)).map { String(decoding: $0, as: UTF8.self) } ?? "{}")
    }
    public func word(_ key: String, _ vars: [String: Any] = [:]) -> String { call("word", key, vars)?.toString() ?? key }

    public func settings() throws -> SettingsView {
        guard let json = call("settings")?.toString() else { throw HostError.script("no settings") }
        return try JSONDecoder().decode(SettingsView.self, from: Data(json.utf8))
    }

    public func saveSettings(_ settings: Settings) { call("saveSettings", settings.json()) }

    /// An event of the native side (clips, opened, search…), delivered through native.ts.
    public func emit(_ name: String, _ payload: [String: Any]? = nil) {
        let json = payload.flatMap { try? JSONSerialization.data(withJSONObject: $0) }.map { String(decoding: $0, as: UTF8.self) } ?? ""
        call("emit", name, json)
    }
}
