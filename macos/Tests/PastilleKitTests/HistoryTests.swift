import Foundation
import Testing
@testable import PastilleKit

/// The clip of the latest paste, as the palette sent it.
func lastPasted(_ backend: FakeBackend) -> [String: Any]? {
    backend.asked.last { $0.0 == "paste" }?.1["clip"] as? [String: Any]
}

/// The same text copied twice, rich in Mail then plain in Safari: one row, found by either app, and
/// pasted with the formatting of the first copy.
@MainActor @Test func aCopyMadeAgainIsOneRowThatKeepsItsFormattingAndItsApps() throws {
    let backend = FakeBackend()
    let mail = ["name": "Mail", "bundle": "com.apple.mail"]
    let safari = ["name": "Safari", "bundle": "com.apple.Safari"]
    backend.waiting = [copy("Invoice 42", ago: 60).merging(["app": mail, "html": "<b>Invoice 42</b>"]) { a, _ in a },
                       copy("other", ago: 30),
                       copy("Invoice 42").merging(["app": safari]) { a, _ in a }]
    let host = try startedHost(backend)
    settle()
    let rows = items(try host.view())
    #expect(rows.map(\.title) == ["Invoice 42", "other"])
    #expect(rows.first?.detail.contains("Safari") == true)
    host.setQuery("app:mail")
    #expect(items(try host.view()).map(\.title) == ["Invoice 42"])
    #expect(host.key(Press(key: "Enter")))
    settle()
    #expect(lastPasted(backend)?["html"] as? String == "<b>Invoice 42</b>")
}

/// ⌘Z undoes a deletion and says so, without losing a copy made since; ⇧⌘Z deletes again.
@MainActor @Test func commandZUndoesOnlyTheDeletionAndShiftCommandZRedoesIt() throws {
    let backend = FakeBackend()
    backend.waiting = [copy("a", ago: 20), copy("b", ago: 10)]
    let host = try startedHost(backend)
    settle()
    #expect(host.key(Press(key: "Backspace")))
    backend.waiting = [copy("c")]
    host.emit("clips")
    settle()
    #expect(items(try host.view()).map(\.title) == ["c", "a"])
    #expect(host.key(Press(key: "z", meta: true)))
    var view = try host.view()
    #expect(items(view).map(\.title) == ["c", "b", "a"])
    #expect(view.status == "Undone: delete 1 copy")
    #expect(host.key(Press(key: "Z", meta: true, shift: true)))
    view = try host.view()
    #expect(items(view).map(\.title) == ["c", "a"])
    #expect(view.status == "Redone: delete 1 copy")
}

@MainActor @Test func commandZUndoesAnEdit() throws {
    let backend = FakeBackend()
    backend.waiting = [copy("draft")]
    let host = try startedHost(backend)
    settle()
    #expect(host.key(Press(key: "e", meta: true)))
    host.setOverlayQuery("final text")
    #expect(host.key(Press(key: "Enter", meta: true)))
    settle()
    #expect(items(try host.view()).map(\.title) == ["final text"])
    #expect(host.key(Press(key: "z", meta: true)))
    let view = try host.view()
    #expect(items(view).map(\.title) == ["draft"])
    #expect(view.status == "Undone: edit the copy")
}

@MainActor @Test func commandZPutsBackACopyTakenOffFavorites() throws {
    let backend = FakeBackend()
    backend.waiting = [copy("address")]
    let host = try startedHost(backend)
    settle()
    #expect(host.key(Press(key: "t", meta: true)))
    host.setTab("boards")
    #expect(host.key(Press(key: "Backspace")))
    #expect(items(try host.view()).isEmpty)
    #expect(host.key(Press(key: "z", meta: true)))
    let view = try host.view()
    #expect(items(view).map(\.title) == ["address"])
    #expect(view.status == "Undone: remove 1 copy from Favorites")
}

/// One search, no syntax: a word finds a copy by its app, its page title or its link as well as its text.
@MainActor @Test func aWordFindsACopyByItsAppItsPageOrItsLink() throws {
    let backend = FakeBackend()
    let page = ["title": "Train tickets to Lyon", "url": "https://sncf-connect.example/booking"]
    backend.waiting = [copy("npm run build", ago: 20).merging(["app": ["name": "Ghostty", "bundle": "com.mitchellh.ghostty"]]) { a, _ in a },
                       copy("Lyon Part-Dieu", ago: 10).merging(["source": page]) { a, _ in a },
                       copy("unrelated")]
    let host = try startedHost(backend)
    settle()
    host.setQuery("ghostty")
    #expect(items(try host.view()).map(\.title) == ["npm run build"])
    host.setQuery("tickets")
    #expect(items(try host.view()).map(\.title) == ["Lyon Part-Dieu"])
    host.setQuery("sncf")
    #expect(items(try host.view()).map(\.title) == ["Lyon Part-Dieu"])
}

/// A token of a newly known service, alone or as a setting, is masked in the list; an IMEI, which
/// passes the same check as a card number, is not.
@MainActor @Test func newKindsOfSecretsAreMaskedAndLookAlikesAreNot() throws {
    let backend = FakeBackend()
    let npmToken = "npm_" + String(repeating: "aB3dE6gH9j", count: 4).prefix(36)
    backend.waiting = [copy("490154203237518", ago: 20), copy("NPM_TOKEN=\(npmToken)", ago: 10), copy(npmToken)]
    let host = try startedHost(backend)
    settle()
    #expect(items(try host.view()).map(\.title) == ["npm_••••••••", "NPM_••••••••", "490154203237518"])
}

/// Left unused longer than the settings allow, the palette shows nothing and pastes nothing until
/// Touch ID or the password says the person may see it.
@MainActor @Test func aLockedPaletteShowsNothingUntilTouchIDOpensIt() throws {
    let backend = FakeBackend()
    backend.settings = ["lang": "en", "lockAfterMinutes": 5]
    backend.waiting = [copy("salary review")]
    let host = try startedHost(backend)
    settle()
    host.emit("opened", ["at": Date().timeIntervalSince1970 * 1000])
    settle()
    var view = try host.view()
    #expect(items(view).isEmpty && view.rowCount == 0)
    #expect(view.empty?.title == "Pastille is locked")
    #expect(view.overlay == nil)
    #expect(backend.asked.filter { $0.0 == "authenticate" }.count == 1)
    #expect(host.key(Press(key: "1", meta: true)))
    #expect(host.key(Press(key: "k", meta: true)))
    host.setQuery("salary")
    host.click(0, shift: false, command: false)
    settle()
    view = try host.view()
    #expect(backend.pasted().isEmpty)
    #expect(items(view).isEmpty && view.overlay == nil)
    backend.authenticates = true
    #expect(host.key(Press(key: "Enter")))
    settle()
    #expect(items(try host.view()).map(\.title) == ["salary review"])
    #expect(backend.pasted().isEmpty, "the Enter that unlocks pastes nothing")
}

/// Used again within the time chosen, the palette opens without asking.
@MainActor @Test func aPaletteUsedRecentlyOpensWithoutAsking() throws {
    let backend = FakeBackend()
    backend.settings = ["lang": "en", "lockAfterMinutes": 5]
    backend.authenticates = true
    backend.waiting = [copy("note")]
    let host = try startedHost(backend)
    settle()
    host.emit("opened", ["at": Date().timeIntervalSince1970 * 1000])
    settle()
    host.emit("opened", ["at": Date().timeIntervalSince1970 * 1000])
    settle()
    #expect(backend.asked.filter { $0.0 == "authenticate" }.count == 1)
    #expect(items(try host.view()).map(\.title) == ["note"])
}

/// The slips of the typo corpus (core/test/typos-corpus.js) through the palette as JavaScriptCore
/// runs it: two letters swapped, one left out, a key next door, accents left out or added.
@MainActor @Test func aTypoStillFindsTheCopyMeantFirst() throws {
    let backend = FakeBackend()
    backend.waiting = [copy("Meeting notes: budget review with the marketing team", ago: 40),
                       copy("Bonjour Hélène, voici le récapitulatif de la commande", ago: 30),
                       copy("The quarterly report is attached", ago: 20),
                       copy("Kubernetes deployment rollout restart", ago: 10)]
    let host = try startedHost(backend)
    settle()
    for (typed, meant) in [("meetign", "Meeting notes: budget review with the marketing team"),
                           ("recapitulatif", "Bonjour Hélène, voici le récapitulatif de la commande"),
                           ("quartrly", "The quarterly report is attached"),
                           ("kubernetws", "Kubernetes deployment rollout restart"),
                           ("méeting", "Meeting notes: budget review with the marketing team")] {
        host.setQuery(typed)
        #expect(items(try host.view()).first?.title == meant, "\(typed)")
    }
}

/// ⌘K, then the action whose label holds `words`, chosen with ↵; returns the label chosen.
@MainActor @discardableResult
func runAction(_ host: PaletteHost, _ words: String) throws -> String? {
    #expect(host.key(Press(key: "k", meta: true)))
    host.setOverlayQuery(words)
    guard case .list(_, _, _, _, _, let choices) = try host.view().overlay else { return nil }
    #expect(host.key(Press(key: "Enter")))
    return choices.first?.label
}

/// A long copy's automatic title, renamed by hand from ⌘K; ⌘Z gives it back.
@MainActor @Test func aTitleRenamedByHandKeepsItsNewName() throws {
    let backend = FakeBackend()
    backend.waiting = [copy("SELECT id, name\nFROM public.users u\nJOIN orders o ON o.user_id = u.id\nWHERE o.total > 10\nORDER BY 1")]
    let host = try startedHost(backend)
    settle()
    #expect(items(try host.view()).first?.title == "SELECT public.users")
    #expect(try runAction(host, "rename") == "Rename…")
    guard case .edit(_, _, let text) = try host.view().overlay else {
        Issue.record("no rename field")
        return
    }
    #expect(text == "SELECT public.users")
    host.setOverlayQuery("Big spenders")
    #expect(host.key(Press(key: "Enter")))
    #expect(items(try host.view()).first?.title == "Big spenders")
    host.setQuery("spenders")
    #expect(items(try host.view()).count == 1)
    host.setQuery("")
    #expect(host.key(Press(key: "z", meta: true)))
    #expect(items(try host.view()).first?.title == "SELECT public.users")
}

/// The preview says when a copy was made, and when it was last pasted: a paste moves it to the top
/// without making it a newer copy.
@MainActor @Test func thePreviewSaysWhenACopyWasMadeAndLastPasted() throws {
    let backend = FakeBackend()
    var copied = Calendar.current.startOfDay(for: Date()).addingTimeInterval(30 * 60)
    if copied > Date() { copied = Date() }
    let time = { (d: Date) -> String in
        let f = DateFormatter()
        f.dateFormat = "HH:mm"
        return f.string(from: d)
    }
    backend.waiting = [copy("Invoice 42", ago: Date().timeIntervalSince(copied))]
    let host = try startedHost(backend)
    settle()
    func title() throws -> String? {
        if case .preview(let title, _, _) = try host.view().overlay { return title }
        return nil
    }
    #expect(host.key(Press(key: "y", meta: true)))
    #expect(try title() == "Copied today at \(time(copied)) · never pasted")
    #expect(host.key(Press(key: "Escape")))
    #expect(host.key(Press(key: "Enter")))
    settle()
    #expect(host.key(Press(key: "y", meta: true)))
    #expect(try title()?.hasPrefix("Copied today at \(time(copied)) · pasted today at ") == true)
}

/// An old copy brought back to the top from ⌘K, as it was and still on its board; ⌘Z puts it back.
@MainActor @Test func anOldCopyBroughtBackToTheTopGoesBackWithCommandZ() throws {
    let backend = FakeBackend()
    backend.waiting = [copy("oldest", ago: 30), copy("middle", ago: 20), copy("latest", ago: 10)]
    let host = try startedHost(backend)
    settle()
    let titles = { try items(host.view()).map(\.title) }
    #expect(host.key(Press(key: "ArrowDown")))
    #expect(host.key(Press(key: "ArrowDown")))
    #expect(host.key(Press(key: "t", meta: true)))
    #expect(try runAction(host, "back to the top") == "Bring back to the top")
    #expect(try titles() == ["oldest", "latest", "middle"])
    host.setTab("boards")
    #expect(try titles() == ["oldest"])
    host.setTab("history")
    #expect(host.key(Press(key: "z", meta: true)))
    #expect(try titles() == ["latest", "middle", "oldest"])
}

/// A board created, renamed, moved and deleted from the keyboard; ⌘Z brings the deleted board back.
@MainActor @Test func aBoardIsCreatedRenamedMovedAndDeletedFromTheKeyboard() throws {
    let backend = FakeBackend()
    backend.waiting = [copy("note")]
    let host = try startedHost(backend)
    settle()
    let names = { try host.view().board?.boards.map(\.label) ?? [] }
    host.setTab("boards")
    try runAction(host, "new board")
    host.setOverlayQuery("Clients")
    #expect(host.key(Press(key: "Enter")))
    #expect(try names() == ["Favorites", "Clients"])
    try runAction(host, "rename the board")
    guard case .edit(_, _, let text) = try host.view().overlay else {
        Issue.record("no rename field")
        return
    }
    #expect(text == "Clients")
    host.setOverlayQuery("Customers")
    #expect(host.key(Press(key: "Enter")))
    #expect(try names() == ["Favorites", "Customers"])
    #expect(host.key(Press(key: "ArrowLeft", alt: true)))
    #expect(try names() == ["Customers", "Favorites"])
    #expect(host.key(Press(key: "z", meta: true)))
    #expect(try names() == ["Favorites", "Customers"])
    try runAction(host, "delete the board")
    #expect(try names() == ["Favorites"])
    #expect(host.key(Press(key: "z", meta: true)))
    #expect(try names() == ["Favorites", "Customers"])
}

/// A board exported as a folder (board.md, board.json) and imported back as a new board (TASK-37).
@MainActor @Test func aBoardIsExportedToAFolderAndImportedBack() throws {
    let backend = FakeBackend()
    backend.waiting = [copy("Bonjour Acme")]
    let host = try startedHost(backend)
    settle()
    #expect(host.key(Press(key: "s", meta: true)))
    host.setTab("boards")
    try runAction(host, "export the board")
    settle()
    let files = backend.exported?["files"] as? [[String: Any]] ?? []
    #expect((backend.exported?["folder"] as? String)?.hasPrefix("Favorites ") == true)
    #expect(files.map { $0["name"] as? String } == ["board.md", "board.json"])
    #expect((files.first?["text"] as? String)?.contains("Bonjour Acme") == true)
    backend.folderToImport = ["json": files.last?["text"] as? String ?? "", "images": [String: String]()]
    try runAction(host, "import a board")
    settle()
    let board = try #require(try host.view().board)
    #expect(board.boards.count == 2)
    #expect(board.active == board.boards.last?.id)
    #expect(items(try host.view()).map(\.title) == ["Bonjour Acme"])
    #expect(host.key(Press(key: "z", meta: true)))
    #expect(try host.view().board?.boards.count == 1)
}

/// Lets the palette work until `condition` holds, or `seconds` pass: a backup's key takes scrypt a second.
@MainActor
func settle(until condition: () throws -> Bool, seconds: Double = 20) rethrows -> Bool {
    let end = Date().addingTimeInterval(seconds)
    while Date() < end {
        if try condition() { return true }
        settle(0.05)
    }
    return try condition()
}

/// A backup of one copy, "Lyon budget", with the password "correct horse", sealed by core/src/backup.js
/// in Node at a low cost (2^10, written in its header, so it opens fast): a file made elsewhere opens here.
let lowCostBackup = "UEFTVElMTEUtQkFDS1VQCgEKCAEfYmpqH6ATbY1GZPmrZGGorT51CKAh8Awvm3EXeSPjxLioCrz5zCtJcZiGDbu+/YS9hwFB8edQ" +
    "4iq82UYzw0i1n5efnHXa68gCxtvesZDggef4Tr1rssbZnyR/xE0QB7yOFMmofG6rZjfnr6p/+Q1u6daEjc6LpePvSwSVKVHmj5Lk" +
    "Ywrmfv3cKdBWrDpnl4f8+aONKPN+Yg/Xo6FRUEPHQueVWIVN/4Sh/RMwE4HRt1Ec8bKdogNh4DGAn5298fxzJt4/yNFPTg0WnaTl" +
    "KdSqA1HygmojCtI75cZ5eRuKF9W/VxUN0Xde695jIGUOWKEK5i+bpxyoJsfVM3VYhjFA8GjnFKcC1lCXXcX9K+pPARmkGcHVjbHF" +
    "5PPW7pgK7UQykEwhpZrseZtDcZMqL6c="

/// ⌘K → Back up the history: the password twice, then one .pastille file. ⌘K → Restore a backup: a
/// wrong password or a damaged file changes nothing; with the right one the history comes back (TASK-38).
/// One key at full cost only: JavaScriptCore in the test process takes most of a minute for it.
@MainActor @Test func aBackupIsSealedWithAPasswordAndRestored() throws {
    let backend = FakeBackend()
    backend.waiting = [copy("Bonjour Acme")]
    let host = try startedHost(backend)
    settle()
    func secret() throws -> (hint: String, empty: Bool)? {
        guard case .secret(_, let hint, let empty) = try host.view().overlay else { return nil }
        return (hint, empty)
    }
    func type(_ text: String) {
        host.setOverlayQuery(text)
        let start = Date()
        #expect(host.key(Press(key: "Enter")))
        print("backup test: ↵ took \(String(format: "%.2f", Date().timeIntervalSince(start))) s, status: \((try? host.view().status) ?? "")")
    }
    func titles() throws -> [String] { items(try host.view()).map(\.title) }
    func restore(_ file: String, _ password: String) throws {
        backend.backupToOpen = file
        try runAction(host, "restore a backup")
        #expect(try settle(until: { try secret() != nil }))
        type(password)
    }
    try runAction(host, "back up the history")
    #expect(try secret()?.empty == true)
    type("short")
    #expect(try host.view().status.contains("8 characters"))
    host.setOverlayQuery("correct horse")
    #expect(try secret()?.empty == false)
    let drawn = try host.view().overlay.map { "\($0)" } ?? ""
    #expect(!drawn.contains("correct horse"))
    #expect(host.key(Press(key: "Enter")))
    type("correct horse")
    #expect(try settle(until: { backend.backup != nil }, seconds: 120))
    let data = try #require(backend.backup?["data"] as? String)
    #expect((backend.backup?["name"] as? String)?.hasSuffix(".pastille") == true)
    #expect(!data.contains("Bonjour"))
    #expect(try settle(until: { try host.view().overlay == nil }))

    try restore(lowCostBackup, "wrong password")
    #expect(try settle(until: { try host.view().status.contains("Wrong password") }))
    #expect(try titles() == ["Bonjour Acme"])
    host.closeOverlay()
    var damaged = Array(lowCostBackup)
    damaged[100] = damaged[100] == "A" ? "B" : "A"
    try restore(String(damaged), "correct horse")
    #expect(try settle(until: { try host.view().status.range(of: "Wrong password|damaged", options: .regularExpression) != nil }))
    #expect(try titles() == ["Bonjour Acme"])
    host.closeOverlay()
    try restore(lowCostBackup, "correct horse")
    #expect(try settle(until: { try titles() == ["Lyon budget"] }), "\((try? host.view().status) ?? "")")
    #expect(try host.view().overlay == nil)
    // As the app does after a key (release_memory): scrypt's 128 MB are not left to the tests that time the palette.
    host.collectGarbage()
}

/// The words a search found are marked in the row and in the preview, a typo forgiven (TASK-59.5).
@MainActor @Test func theWordsASearchFoundAreMarkedInTheRowAndThePreview() throws {
    let backend = FakeBackend()
    backend.waiting = [copy("Réunion budget à Lyon", ago: 20), copy("Weekly invoice run", ago: 10)]
    let host = try startedHost(backend)
    settle()
    host.setQuery("reunion lyon")
    let row = try #require(items(try host.view()).first)
    #expect(row.title == "Réunion budget à Lyon")
    #expect(row.found == [Found(from: 0, to: 7), Found(from: 17, to: 21)])
    host.setQuery("invoise")
    #expect(items(try host.view()).first?.found == [Found(from: 7, to: 14)])
    #expect(host.key(Press(key: "y", meta: true)))
    guard case .preview(_, _, .text(let text, let found)) = try host.view().overlay else { Issue.record("no preview"); return }
    #expect(text == "Weekly invoice run")
    #expect(found == [Found(from: 7, to: 14)])
    #expect(host.key(Press(key: "Escape")))
    host.setQuery("")
    #expect(items(try host.view()).allSatisfy { $0.found == nil })
}

/// Favourites put in order with ⌥↑ and ⌥↓, the focus following; ⌘2 pastes the second at once.
@MainActor @Test func favouritesArePutInOrderAndPastedWithOneKey() throws {
    let backend = FakeBackend()
    backend.waiting = [copy("IBAN", ago: 30), copy("address", ago: 20), copy("email", ago: 10)]
    let host = try startedHost(backend)
    settle()
    for _ in 0..<3 {
        #expect(host.key(Press(key: "t", meta: true)))
        #expect(host.key(Press(key: "ArrowDown")))
    }
    host.setTab("boards")
    let titles = { try items(host.view()).map(\.title) }
    #expect(try titles() == ["email", "address", "IBAN"])
    #expect(host.key(Press(key: "ArrowDown", alt: true)))
    #expect(try titles() == ["address", "email", "IBAN"])
    #expect(try host.view().focusRow == 1)
    #expect(host.key(Press(key: "z", meta: true)))
    #expect(try titles() == ["email", "address", "IBAN"])
    #expect(host.key(Press(key: "2", meta: true)))
    settle()
    #expect(backend.pasted().last == "address")
}

/// "pasted" lists what was pasted, the latest pasted first, even when copies were made since.
@MainActor @Test func pastedListsTheCopiesPastedLatestFirst() throws {
    let backend = FakeBackend()
    backend.waiting = [copy("first", ago: 30), copy("second", ago: 20), copy("third", ago: 10)]
    let host = try startedHost(backend)
    settle()
    host.setQuery("first")
    #expect(host.key(Press(key: "Enter")))
    settle()
    host.setQuery("second")
    #expect(host.key(Press(key: "Enter")))
    settle()
    host.setQuery("")
    backend.waiting = [copy("made since")]
    host.emit("clips")
    settle()
    #expect(items(try host.view()).map(\.title) == ["made since", "second", "first", "third"])
    host.setQuery("pasted")
    #expect(items(try host.view()).map(\.title) == ["second", "first"])
}

/// A copy pinned on top for an hour, under its own heading and saying until when; unpinned, back in its place.
@MainActor @Test func aCopyPinnedForAnHourSitsOnTopThenGoesBack() throws {
    let backend = FakeBackend()
    backend.waiting = [copy("ticket 4521", ago: 30), copy("other", ago: 20), copy("latest", ago: 10)]
    let host = try startedHost(backend)
    settle()
    #expect(host.key(Press(key: "ArrowDown")))
    #expect(host.key(Press(key: "ArrowDown")))
    #expect(try runAction(host, "for an hour") == "Pin on top for an hour")
    let view = try host.view()
    if case .section(let title) = view.rows.first { #expect(title == "Pinned for now") } else { Issue.record("no heading") }
    #expect(items(view).first?.title == "ticket 4521")
    #expect(items(view).first?.detail.hasPrefix("pinned until ") == true)
    try runAction(host, "unpin from the top")
    #expect(items(try host.view()).map(\.title) == ["latest", "other", "ticket 4521"])
}

/// ↑ in an empty field brings back the searches used lately, the latest first; cleared with the history.
@MainActor @Test func upInAnEmptyFieldBringsBackTheRecentSearches() throws {
    let backend = FakeBackend()
    backend.waiting = [copy("invoice 42", ago: 20), copy("Lyon Part-Dieu", ago: 10)]
    let host = try startedHost(backend)
    settle()
    for search in ["invoice", "lyon"] {
        host.setQuery(search)
        #expect(host.key(Press(key: "Enter")))
        settle()
    }
    host.setQuery("")
    #expect(host.key(Press(key: "ArrowUp")))
    #expect(try host.view().query == "lyon")
    #expect(host.key(Press(key: "ArrowUp")))
    #expect(try host.view().query == "invoice")
    host.setQuery("")
    try runAction(host, "clear the history")
    #expect(host.key(Press(key: "ArrowUp")))
    #expect(try host.view().query == "")
}

/// A week typed in the search keeps its copies; ⌥← goes to the week before, ⌥→ back (TASK-34).
@MainActor @Test func optionArrowsStepThroughTheWeeks() throws {
    let backend = FakeBackend()
    backend.waiting = [copy("last week", ago: 7 * 86_400), copy("this week", ago: 1)]
    let host = try startedHost(backend)
    settle()
    host.setQuery("week")
    #expect(items(try host.view()).map(\.title) == ["this week"])
    #expect(host.key(Press(key: "ArrowLeft", alt: true)))
    #expect(try host.view().query.hasPrefix("week:"))
    #expect(items(try host.view()).map(\.title) == ["last week"])
    #expect(host.key(Press(key: "ArrowRight", alt: true)))
    #expect(items(try host.view()).map(\.title) == ["this week"])
    host.setQuery("lyon")
    #expect(!host.key(Press(key: "ArrowLeft", alt: true)))
}

/// With the setting on, the history lists the copies pasted most first; off by default, and a
/// settings file from before the setting reads it off.
@MainActor @Test func theHistoryCanBeRankedByNumberOfPastes() throws {
    #expect(Settings.restore(#"{"lang":"en"}"#, lang: "en").rankByUse == false)
    for rankByUse in [false, true] {
        let backend = FakeBackend()
        backend.settings = ["lang": "en", "rankByUse": rankByUse]
        backend.waiting = [copy("common", ago: 30), copy("rare", ago: 20), copy("new", ago: 10)]
        let host = try startedHost(backend)
        settle()
        for text in ["common", "common", "rare"] {
            host.setQuery(text)
            #expect(host.key(Press(key: "Enter")))
            settle()
        }
        host.setQuery("")
        let view = try host.view()
        if case .section(let title) = view.rows.first { #expect(title == (rankByUse ? "Most pasted first" : "Today")) }
        #expect(items(view).map(\.title) == (rankByUse ? ["common", "rare", "new"] : ["rare", "common", "new"]))
    }
}
