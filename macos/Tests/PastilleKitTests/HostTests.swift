import Foundation
import Testing
@testable import PastilleKit

/// Answers the palette's commands as the app does, in memory, and records what it was asked.
final class FakeBackend: HostBackend {
    var state = ""
    var settings: [String: Any] = ["lang": "en"]
    var waiting: [[String: Any]] = []
    var asked: [(String, [String: Any])] = []
    var redraws = 0
    var trusted = true
    var ocrText = ""
    /// The app in front when pasting.
    var target: String?
    /// What Touch ID or the password answers.
    var authenticates = false

    func invoke(_ command: String, args: [String: Any], reply: @escaping (Result<Any?, Error>) -> Void) {
        asked.append((command, args))
        switch command {
        case "load_state": reply(.success(state))
        case "save_state": state = args["json"] as? String ?? ""; reply(.success(nil))
        case "load_settings": reply(.success(settings))
        case "save_settings": settings = args["settings"] as? [String: Any] ?? [:]; reply(.success(settings))
        case "open_shortcut": reply(.success("Cmd+Shift+V"))
        case "ocr_engine": reply(.success("vision"))
        case "take_clips": reply(.success(waiting)); waiting = []
        case "accessibility_status": reply(.success(trusted))
        case "ocr", "ocr_file": reply(.success(ocrText))
        case "target_app": reply(.success(target))
        case "authenticate": reply(.success(authenticates))
        default: reply(.success(nil))
        }
    }

    func redraw() { redraws += 1 }
    func pasted() -> [String] { asked.filter { $0.0 == "paste" }.compactMap { ($0.1["clip"] as? [String: Any])?["text"] as? String } }
}

/// The bundled palette (macos/scripts/bundle-engine.sh) with a fake backend, started.
@MainActor
func startedHost(_ backend: FakeBackend) throws -> PaletteHost {
    let url = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
        .appendingPathComponent("build/engine.js")
    let host = try PaletteHost(script: String(contentsOf: url, encoding: .utf8), backend: backend)
    host.start()
    return host
}

/// Lets timers and pending replies run.
@MainActor
func settle(_ seconds: Double = 0.05) { RunLoop.main.run(until: Date().addingTimeInterval(seconds)) }

func copy(_ text: String, ago: Double = 0) -> [String: Any] {
    ["kind": "text", "text": text, "hash": "h-\(text)", "copiedAt": (Date().timeIntervalSince1970 - ago) * 1000]
}

@MainActor @Test func theWebPaletteRunsInJavaScriptCoreAndPastes() throws {
    let backend = FakeBackend()
    backend.waiting = [copy("first", ago: 60), copy("second")]
    let host = try startedHost(backend)
    settle()
    #expect(backend.asked.contains { $0.0 == "ready" })
    let view = try host.view()
    #expect(view.empty == nil)
    let titles = view.rows.compactMap { if case .item(let i) = $0 { return i.title } else { return nil } }
    #expect(titles == ["second", "first"])
    #expect(host.key(Press(key: "ArrowDown")))
    #expect(host.key(Press(key: "Enter")))
    settle()
    #expect(backend.pasted() == ["first"])
}

@MainActor @Test func commandKOpensTheActionsAndTheyRun() throws {
    let backend = FakeBackend()
    backend.waiting = [copy("only")]
    let host = try startedHost(backend)
    settle()
    #expect(host.key(Press(key: "k", meta: true)))
    guard case .list(let kind, _, _, _, _, let choices) = try host.view().overlay else { Issue.record("no actions"); return }
    #expect(kind == "actions" && choices.contains { $0.label == "Paste" })
    host.setOverlayQuery("delete")
    guard case .list(_, _, _, _, _, let found) = try host.view().overlay else { Issue.record("no actions"); return }
    #expect(found.map(\.label) == ["Delete"])
    host.choose(0)
    settle()
    #expect(try host.view().empty != nil)
    #expect(host.key(Press(key: "z", meta: true)))
    #expect(try host.view().empty == nil)
}

@MainActor @Test func shiftArrowSelectsAndEnterPastesTheSelectionAsOneBlock() throws {
    let backend = FakeBackend()
    backend.waiting = [copy("a", ago: 2), copy("b", ago: 1), copy("c")]
    let host = try startedHost(backend)
    settle()
    #expect(host.key(Press(key: "ArrowDown", shift: true)))
    #expect(host.key(Press(key: "k", meta: true)))
    guard case .list(_, _, _, _, _, let choices) = try host.view().overlay else { Issue.record("no actions"); return }
    let joined = try #require(choices.firstIndex { $0.label.contains("2") })
    host.choose(joined)
    settle()
    #expect(backend.pasted() == ["c\nb"])
}

/// ⌘C on several copies puts them on the clipboard as one block, in the block paste's order, without
/// pasting; the menu bar says how many (TASK-9).
@MainActor @Test func commandCCopiesTheSelectionAsOneBlockWithoutPasting() throws {
    let backend = FakeBackend()
    backend.waiting = [copy("a", ago: 2), copy("b", ago: 1), copy("c")]
    let host = try startedHost(backend)
    settle()
    #expect(host.key(Press(key: "a", meta: true)))
    #expect(host.key(Press(key: "c", meta: true)))
    settle()
    let copied = backend.asked.filter { $0.0 == "copy" }.compactMap { ($0.1["clip"] as? [String: Any])?["text"] as? String }
    #expect(copied == ["c\nb\na"])
    #expect(backend.pasted().isEmpty)
    let labels = backend.asked.filter { $0.0 == "tray_state" && $0.1.keys.contains("queue") }.map { QueueProgress(json: $0.1["queue"])?.label }
    #expect(labels == ["3 copied"])
}

/// Every way to paste ends in one `paste` command, which closes the palette; the app in front, which
/// the non-activating panel never left, gets ⌘V (Backend.paste, BackendPasteTests) (TASK-8).
@MainActor @Test func everyPastePathPastesOnceWhichClosesThePalette() throws {
    let backend = FakeBackend()
    backend.waiting = [copy("one", ago: 2), copy("two", ago: 1),
                       copy("three").merging(["html": "<b>three</b>"]) { a, _ in a }]
    let host = try startedHost(backend)
    settle()
    func clips() -> [[String: Any]] { backend.asked.filter { $0.0 == "paste" }.compactMap { $0.1["clip"] as? [String: Any] } }
    func top() throws -> [String] { try items(host.view()).map(\.title) }
    // Each path is checked against the list just before it: a paste moves its copy to the top.
    let paths: [(String, () -> Void, ([String: Any], [String]) -> Bool)] = [
        ("↵", { _ = host.key(Press(key: "Enter")) }, { c, t in c["text"] as? String == t[0] && c["html"] != nil }),
        ("⌥↵", { _ = host.key(Press(key: "Enter", alt: true)) }, { c, t in c["text"] as? String == t[0] && c["html"] == nil }),
        ("⌘2", { _ = host.key(Press(key: "2", meta: true)) }, { c, t in c["text"] as? String == t[1] }),
        ("⇧↵", {
            _ = host.key(Press(key: "ArrowDown", shift: true))
            _ = host.key(Press(key: "Enter", shift: true))
        }, { c, t in t.prefix(2).contains(c["text"] as? String ?? "") }),
        ("⌘↵ in the editor", {
            _ = host.key(Press(key: "e", meta: true))
            host.setOverlayQuery("edited")
            _ = host.key(Press(key: "Enter", meta: true))
        }, { c, _ in c["text"] as? String == "edited" }),
    ]
    for (name, run, expected) in paths {
        host.emit("opened", ["at": (Date().timeIntervalSince1970 * 1000).rounded()])
        settle()
        let shown = try top()
        let before = clips().count
        run()
        settle()
        let sent = Array(clips().dropFirst(before))
        #expect(sent.count == 1 && expected(sent[0], shown), "\(name): \(sent) with \(shown) on top")
    }
}

@MainActor @Test func aKeyTypedInTheSearchFieldStaysThere() throws {
    let host = try startedHost(FakeBackend())
    settle()
    #expect(!host.key(Press(key: "a")))
    host.setQuery("app:mail")
    #expect(try host.view().chips.map(\.token) == ["app:mail"])
}

// MARK: - Parity with the web palette: the same code, driven from Swift

func items(_ view: ViewModel) -> [ViewRow.Item] {
    view.rows.compactMap { if case .item(let i) = $0 { return i } else { return nil } }
}

@MainActor @Test func commandTAddsToFavoritesAndCommandKPinsACopyToANewBoard() throws {
    let backend = FakeBackend()
    backend.waiting = [copy("pin me")]
    let host = try startedHost(backend)
    settle()
    #expect(host.key(Press(key: "t", meta: true)))
    #expect(try host.view().overlay == nil)
    #expect(host.key(Press(key: "k", meta: true)))
    host.setOverlayQuery("pin to a board")
    guard case .list(_, _, _, _, _, let actions) = try host.view().overlay else { Issue.record("no actions"); return }
    #expect(actions.map(\.label) == ["Pin to a board…"])
    host.choose(0)
    settle()
    host.setOverlayQuery("Work")
    guard case .list(let kind, _, _, _, _, let choices) = try host.view().overlay else { Issue.record("no picker"); return }
    #expect(kind == "boards" && choices.last?.label.contains("Work") == true)
    host.choose(choices.count - 1)
    settle()
    #expect(host.key(Press(key: "Tab")))
    let view = try host.view()
    #expect(view.tab == "boards" && view.board?.boards.contains { $0.label == "Work" } == true)
    #expect(items(view).map(\.title) == ["pin me"])
}

/// Copies in a row from one app each keep their row, their source and their ⌘ number.
@MainActor @Test func copiesInARowFromOneAppStayApart() throws {
    let backend = FakeBackend()
    let mail = ["name": "Mail", "bundle": "com.apple.mail"]
    backend.waiting = (1...3).map { i in copy("part \(i)", ago: Double(10 - i)).merging(["app": mail]) { a, _ in a } }
    let host = try startedHost(backend)
    settle()
    let rows = items(try host.view())
    #expect(rows.map(\.title) == ["part 3", "part 2", "part 1"])
    #expect(rows.map(\.number) == ["⌘1", "⌘2", "⌘3"])
    #expect(!host.key(Press(key: "ArrowRight")))
}

@MainActor @Test func commandEEditsACopyAndCommandEnterSavesAndPastesIt() throws {
    let backend = FakeBackend()
    backend.waiting = [copy("draft")]
    let host = try startedHost(backend)
    settle()
    #expect(host.key(Press(key: "e", meta: true)))
    guard case .edit(_, _, let text) = try host.view().overlay else { Issue.record("no editor"); return }
    #expect(text == "draft")
    host.setOverlayQuery("final text")
    #expect(!host.key(Press(key: "Enter")), "a plain ↵ makes a new line in the editor")
    #expect(host.key(Press(key: "Enter", meta: true)))
    settle()
    #expect(backend.pasted() == ["final text"])
}

@MainActor @Test func commandYShowsTheCopyInFull() throws {
    let backend = FakeBackend()
    backend.waiting = [copy("line one\nline two")]
    let host = try startedHost(backend)
    settle()
    #expect(host.key(Press(key: "y", meta: true)))
    guard case .preview(_, _, .text(let text)) = try host.view().overlay else { Issue.record("no preview"); return }
    #expect(text == "line one\nline two")
    #expect(host.key(Press(key: "Escape")))
    #expect(try host.view().overlay == nil)
}

/// ⌘Y shows each type of copy its own way: code coloured, a colour, a link with its site, files by name.
@MainActor @Test func commandYShowsEachTypeOfCopyItsOwnWay() throws {
    let backend = FakeBackend()
    let now = Date().timeIntervalSince1970 * 1000
    backend.waiting = [copy("return 42;", ago: 4), copy("#ff8800", ago: 3), copy("https://www.example.org/a", ago: 2),
                       ["kind": "file", "text": "report.pdf", "hash": "f", "files": ["/Users/me/report.pdf"], "copiedAt": now]]
    let host = try startedHost(backend)
    settle()
    func preview(_ index: Int) throws -> CopyPreview? {
        host.hover(index)
        #expect(host.key(Press(key: "y", meta: true)))
        defer { _ = host.key(Press(key: "Escape")) }
        guard case .preview(_, _, let shown) = try host.view().overlay else { return nil }
        return shown
    }
    #expect(try preview(0) == .file([.init(path: "/Users/me/report.pdf", name: "report.pdf", folder: "/Users/me")]))
    #expect(try preview(1) == .link(url: "https://www.example.org/a", site: "example.org"))
    #expect(try preview(2) == .colour("#ff8800"))
    #expect(try preview(3) == .code("return 42;", marks: [.init(from: 0, to: 6, token: .keyword), .init(from: 7, to: 9, token: .number)]))
}

/// Space opens the preview and closes it, as in the Finder; in a search it is a space.
@MainActor @Test func spaceGlancesAtTheCopyUnlessASearchIsTyped() throws {
    let backend = FakeBackend()
    backend.waiting = [copy("a glance")]
    let host = try startedHost(backend)
    settle()
    #expect(host.key(Press(key: " ")))
    guard case .preview(_, _, .text(let text)) = try host.view().overlay else { Issue.record("no preview"); return }
    #expect(text == "a glance")
    #expect(host.key(Press(key: " ")))
    #expect(try host.view().overlay == nil)
    host.setQuery("a")
    #expect(!host.key(Press(key: " ")), "the space goes into the search")
    #expect(try host.view().overlay == nil)
}

@MainActor @Test func withoutTheAccessibilityPermissionEnterExplainsAndCanCopyInstead() throws {
    let backend = FakeBackend()
    backend.trusted = false
    backend.waiting = [copy("needs permission")]
    let host = try startedHost(backend)
    settle()
    #expect(host.key(Press(key: "Enter")))
    settle()
    guard case .access = try host.view().overlay else { Issue.record("no permission card"); return }
    host.copyInstead()
    settle()
    #expect(backend.asked.contains { $0.0 == "copy" })
    #expect(backend.pasted().isEmpty)
}

@MainActor @Test func aSnippetOnABoardIsATemplateFilledWhenPasted() throws {
    let backend = FakeBackend()
    backend.waiting = [copy("ACME-42")]
    let host = try startedHost(backend)
    settle()
    host.setTab("boards")
    host.addSnippet("Ticket {{clipboard}} is done")
    settle()
    _ = try host.view()
    #expect(host.key(Press(key: "Enter")))
    settle()
    #expect(backend.pasted() == ["Ticket ACME-42 is done"])
}

@MainActor @Test func copiesLeftOutAreCountedWhereTheyCanBeSeen() throws {
    let host = try startedHost(FakeBackend())
    settle()
    host.emit("ignored", ["reason": "secret"])
    settle()
    #expect(try host.view().status.contains("1"))
}

@MainActor @Test func arrowsMoveThroughTheCommandKActions() throws {
    let backend = FakeBackend()
    backend.waiting = [copy("only")]
    let host = try startedHost(backend)
    settle()
    #expect(host.key(Press(key: "k", meta: true)))
    #expect(host.key(Press(key: "ArrowDown")))
    #expect(host.key(Press(key: "ArrowDown")))
    guard case .list(_, _, _, _, let index, _) = try host.view().overlay else { Issue.record("no actions"); return }
    #expect(index == 2)
    #expect(host.key(Press(key: "ArrowUp")))
    guard case .list(_, _, _, _, let back, _) = try host.view().overlay else { Issue.record("no actions"); return }
    #expect(back == 1)
}

@MainActor @Test func thePointerOverTheListLeavesTheCommandKSubjectAlone() throws {
    let backend = FakeBackend()
    backend.waiting = [copy("a", ago: 2), copy("b", ago: 1), copy("c")]
    let host = try startedHost(backend)
    settle()
    #expect(host.key(Press(key: "k", meta: true)))
    host.hover(2)
    #expect(items(try host.view()).first(where: \.focused)?.title == "c")
    host.choose(0)
    settle()
    #expect(backend.pasted() == ["c"])
}

@MainActor @Test func anImageCopiedIsReadAndCommandKOffersItsText() throws {
    let backend = FakeBackend()
    backend.ocrText = "Facture 42"
    let host = try startedHost(backend)
    settle()
    backend.waiting = [["kind": "image", "text": "", "hash": "img1", "imagePath": "/tmp/img1.png",
                        "copiedAt": Date().timeIntervalSince1970 * 1000]]
    host.emit("clips")
    settle(0.2)
    #expect(backend.asked.contains { $0.0 == "ocr" })
    #expect(items(try host.view()).first?.title == "Facture 42")
    #expect(host.key(Press(key: "k", meta: true)))
    guard case .list(_, _, _, _, _, let choices) = try host.view().overlay else { Issue.record("no actions"); return }
    #expect(choices.contains { $0.label == "Paste the text read in the image" })
}

/// A capture copied as a file (CleanShot, the Finder): it stays a file, and its text is read too.
@MainActor @Test func anImageFileCopiedIsReadAndCommandKOffersItsText() throws {
    let backend = FakeBackend()
    backend.ocrText = "Facture 42"
    let host = try startedHost(backend)
    settle()
    let now = Date().timeIntervalSince1970 * 1000
    backend.waiting = [["kind": "file", "text": "notes.pdf", "hash": "f1", "files": ["/Users/me/notes.pdf"], "copiedAt": now - 1000],
                       ["kind": "file", "text": "CleanShot.png", "hash": "f2", "files": ["/Users/me/CleanShot.png"], "copiedAt": now]]
    host.emit("clips")
    settle(0.2)
    let read = backend.asked.filter { $0.0 == "ocr_file" }.compactMap { $0.1["path"] as? String }
    #expect(read == ["/Users/me/CleanShot.png"])
    let first = try #require(items(try host.view()).first)
    #expect(first.title == "CleanShot.png")
    #expect(first.detail.contains("text read"))
    #expect(host.key(Press(key: "k", meta: true)))
    guard case .list(_, _, _, _, _, let choices) = try host.view().overlay else { Issue.record("no actions"); return }
    let pasteRead = try #require(choices.firstIndex { $0.label == "Paste the text read in the image" })
    host.choose(pasteRead)
    settle()
    #expect(backend.pasted() == ["Facture 42"])
}

/// ⇧↵ shows how far the copies pasted one by one are beside the icon, then says how they ended.
@MainActor @Test func theMenuBarCountsTheQueueThenSaysItEnded() throws {
    let backend = FakeBackend()
    backend.waiting = [copy("a", ago: 3), copy("b", ago: 2), copy("c", ago: 1)]
    let host = try startedHost(backend)
    settle()
    #expect(host.key(Press(key: "a", meta: true)))
    #expect(host.key(Press(key: "Enter", shift: true)))
    settle()
    backend.waiting = [copy("a new copy")]
    host.emit("clips")
    settle()
    let labels = backend.asked.filter { $0.0 == "tray_state" && $0.1.keys.contains("queue") }.map { QueueProgress(json: $0.1["queue"])?.label }
    #expect(labels == ["1/3", "1/3 · stopped, new copy"])
}

/// ⌥↵ pastes a formatted copy as plain text: no HTML, no RTF reach the app; ↵ keeps the formatting.
@MainActor @Test func optionEnterPastesAsPlainText() throws {
    let backend = FakeBackend()
    backend.waiting = [copy("Bold words").merging(["html": "<b>Bold words</b>", "rtf": "{\\rtf1 Bold words}"]) { a, _ in a }]
    let host = try startedHost(backend)
    settle()
    #expect(host.key(Press(key: "Enter", alt: true)))
    settle()
    #expect(host.key(Press(key: "Enter")))
    settle()
    let clips = backend.asked.filter { $0.0 == "paste" }.compactMap { $0.1["clip"] as? [String: Any] }
    #expect(clips.count == 2)
    #expect(clips.first?["text"] as? String == "Bold words" && clips.first?["html"] == nil && clips.first?["rtf"] == nil)
    #expect(clips.last?["html"] as? String == "<b>Bold words</b>")
}

/// ⌘K follows the copy: an image offers its text right after Paste, a text offers its original and the editor.
@MainActor @Test func commandKListsOnlyTheActionsThatFitTheCopy() throws {
    let backend = FakeBackend()
    backend.ocrText = "Total 42"
    let host = try startedHost(backend)
    settle()
    let now = Date().timeIntervalSince1970 * 1000
    backend.waiting = [copy("plain words", ago: 5),
                       ["kind": "file", "text": "shot.png", "hash": "f1", "files": ["/Users/me/shot.png"], "copiedAt": now]]
    host.emit("clips")
    settle(0.2)
    #expect(host.key(Press(key: "k", meta: true)))
    guard case .list(_, _, _, _, _, let image) = try host.view().overlay else { Issue.record("no actions"); return }
    #expect(image.prefix(2).map(\.label) == ["Paste", "Paste the text read in the image"], "↵ pastes: Paste stays first, the image's own action next")
    #expect(!image.contains { $0.label == "Edit" || $0.label.hasPrefix("Paste original") })
    #expect(host.key(Press(key: "Escape")))
    #expect(host.key(Press(key: "ArrowDown")))
    #expect(host.key(Press(key: "k", meta: true)))
    guard case .list(_, _, _, _, _, let text) = try host.view().overlay else { Issue.record("no actions"); return }
    #expect(text.first?.label == "Paste")
    #expect(text.contains { $0.label == "Edit" } && text.contains { $0.label.hasPrefix("Paste original") })
    #expect(!text.contains { $0.label == "Paste the text read in the image" })
}

/// The Accessibility card covers the list: the pointer over a row changes nothing.
@MainActor @Test func thePointerOverTheListLeavesTheAccessCardAlone() throws {
    let backend = FakeBackend()
    backend.trusted = false
    backend.waiting = [copy("a", ago: 1), copy("b")]
    let host = try startedHost(backend)
    settle()
    #expect(host.key(Press(key: "Enter")))
    settle()
    guard case .access = try host.view().overlay else { Issue.record("no access card"); return }
    host.hover(1)
    #expect(items(try host.view()).first(where: \.focused)?.title == "b")
}

/// A capture copied as a file shows as an image: its thumbnail, its larger look, its ⌘Y preview.
@MainActor @Test func anImageFileCopiedIsShownAsItsImage() throws {
    let backend = FakeBackend()
    let host = try startedHost(backend)
    settle()
    let now = Date().timeIntervalSince1970 * 1000
    backend.waiting = [["kind": "file", "text": "notes.pdf", "hash": "f1", "files": ["/Users/me/notes.pdf"], "copiedAt": now - 1000],
                       ["kind": "file", "text": "CleanShot.png", "hash": "f2", "files": ["/Users/me/CleanShot.png"], "copiedAt": now]]
    host.emit("clips")
    settle(0.2)
    #expect(items(try host.view()).map(\.imagePath) == ["/Users/me/CleanShot.png", nil])
    #expect(host.key(Press(key: "y", meta: true)))
    guard case .preview(_, _, .image(let imagePath)) = try host.view().overlay else { Issue.record("no preview"); return }
    #expect(imagePath == "/Users/me/CleanShot.png")
}

/// ← goes back from ⌘K to the list, as Escape does; with text in the filter, it is the filter's.
@MainActor @Test func leftArrowGoesBackFromCommandKToTheList() throws {
    let backend = FakeBackend()
    backend.waiting = [copy("only")]
    let host = try startedHost(backend)
    settle()
    #expect(host.key(Press(key: "k", meta: true)))
    host.setOverlayQuery("del")
    #expect(!host.key(Press(key: "ArrowLeft")), "the caret moves in the filter")
    host.setOverlayQuery("")
    #expect(host.key(Press(key: "ArrowLeft")))
    #expect(try host.view().overlay == nil)
}

@MainActor @Test func keepingNothingFromAnAppAlsoForgetsWhatWasKeptAndCanBeUndone() throws {
    let backend = FakeBackend()
    let termius = ["name": "Termius", "bundle": "com.termius-dmg.mac"]
    backend.waiting = [copy("note", ago: 30), copy("ssh key", ago: 20).merging(["app": termius]) { a, _ in a },
                       copy("host", ago: 10).merging(["app": termius]) { a, _ in a }]
    let host = try startedHost(backend)
    settle()
    #expect(host.key(Press(key: "k", meta: true)))
    host.setOverlayQuery("keep nothing")
    guard case .list(_, _, _, _, _, let found) = try host.view().overlay else { Issue.record("no actions"); return }
    #expect(found.map(\.label) == ["Keep nothing from Termius"])
    host.choose(0)
    settle()
    #expect(items(try host.view()).map(\.title) == ["note"])
    let excluded = (backend.settings["excludedApps"] as? [[String: Any]])?.compactMap { $0["bundle"] as? String }
    #expect(excluded == ["com.termius-dmg.mac"])
    #expect(host.key(Press(key: "z", meta: true)))
    #expect(items(try host.view()).map(\.title) == ["host", "ssh key", "note"])
}

@MainActor @Test func anAppPickedInTheSettingsIsExcluded() throws {
    let backend = FakeBackend()
    let host = try startedHost(backend)
    settle()
    host.exclude(SourceApp(name: "Termius", bundle: "com.termius-dmg.mac"))
    settle()
    #expect(try host.settings().settings.captureRules.excluded == ["com.termius-dmg.mac"])
}

/// A closed palette's memory goes back only if JavaScriptCore collects at once: this macOS must still
/// export the synchronous collection, or the history stays twice its size in memory after use.
@Test func javaScriptCoreStillCollectsSynchronously() {
    #expect(PaletteHost.synchronousCollection != nil)
}

/// A host let go stops its script's timers: a later test (or palette) must not run its code.
@MainActor @Test func aHostLetGoStopsItsTimers() throws {
    let backend = FakeBackend()
    var host: PaletteHost? = try startedHost(backend)
    settle()
    weak var gone = host
    host = nil
    settle(0.2)
    #expect(gone == nil, "nothing keeps the host alive")
    let saves = backend.asked.count
    settle(0.5)
    #expect(backend.asked.count == saves, "no timer of the host ran after it was let go")
}
