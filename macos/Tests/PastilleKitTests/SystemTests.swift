import Foundation
import Testing
@testable import PastilleKit

@Test func appleVisionReadsTheTextOfAnImageLineByLine() throws {
    let png = try Data(contentsOf: fixtures.appendingPathComponent("ocr-text.png"))
    let lines = OCR.text(png: png).split(separator: "\n")
    #expect(lines.count == 2)
    #expect(lines.first?.contains("Facture") == true && lines.first?.contains("2026-118") == true)
    #expect(lines.last?.contains("novembre") == true)
    #expect(OCR.text(png: Data("not an image".utf8)) == "")
}

@Test func appleVisionReadsAnImageFileButNoOtherFile() throws {
    let lines = OCR.text(file: fixtures.appendingPathComponent("ocr-text.png").path).split(separator: "\n")
    #expect(lines.first?.contains("Facture") == true)
    let text = FileManager.default.temporaryDirectory.appendingPathComponent("pastille-\(UUID().uuidString).txt")
    try Data("Facture".utf8).write(to: text)
    #expect(OCR.text(file: text.path) == "", "not an image file")
    #expect(OCR.text(file: "/nowhere/capture.png") == "", "gone")
    #expect(OCR.text(file: "relative/capture.png") == "", "not absolute")
}

@Test func theLoginAgentRestartsAfterACrashOnlyAndLogs() {
    let p = LoginAgent.plist(executable: "/Applications/A & B.app/Contents/MacOS/Pastille", log: "/Users/me/Library/Logs/Pastille.log")
    #expect(p.contains("<string>/Applications/A &amp; B.app/Contents/MacOS/Pastille</string>"))
    #expect(p.contains("<key>SuccessfulExit</key>\n    <false/>"))
    #expect(p.contains("<key>StandardErrorPath</key>\n  <string>/Users/me/Library/Logs/Pastille.log</string>"))
    #expect(p.contains("--hidden"))
}

@Test func onlyTheReleasedAppTouchesTheLoginAgent() {
    // The agent has one name: a development or benchmark build that wrote or removed it would
    // take the place of the installed Pastille at login, or take it away.
    #expect(LoginAgent.manages(bundle: "io.github.perloudo.pastille"))
    #expect(!LoginAgent.manages(bundle: "io.github.perloudo.pastille-dev"))
    #expect(!LoginAgent.manages(bundle: "io.github.perloudo.pastille-bench"))
    #expect(!LoginAgent.manages(bundle: nil))
}

@MainActor @Test func settingsAreNormalisedByThePaletteBeforeTheyAreSaved() throws {
    let backend = FakeBackend()
    backend.settings = ["lang": "de", "keepDays": 3, "excludedApps": [["name": "Bank", "bundle": "com.bank"]]]
    let host = try startedHost(backend)
    settle()
    let s = try host.settings().settings
    #expect(s.lang == "en" && s.keepDays == 0 && s.openShortcut == "Cmd+Shift+V")
    #expect(s.captureRules.excluded == ["com.bank"])
    var next = s
    next.lang = "fr"
    host.saveSettings(next)
    settle()
    #expect(backend.settings["lang"] as? String == "fr")
    #expect(prettyShortcut("Cmd+Shift+V") == "⌘⇧V")
}

@Test func askingForAccessibilityForgetsOnlyThisAppsOwnEntry() {
    #expect(Accessibility.forgetArguments("io.github.perloudo.pastille") == ["reset", "Accessibility", "io.github.perloudo.pastille"])
}

@Test func anImageFileIsReadOnlyWhenItIsOne() throws {
    #expect(ImageFile.read(fixtures.appendingPathComponent("ocr-text.png").path) != nil)
    let text = FileManager.default.temporaryDirectory.appendingPathComponent("pastille-\(UUID().uuidString).txt")
    try Data("x".utf8).write(to: text)
    #expect(ImageFile.read(text.path) == nil, "not an image file")
    #expect(ImageFile.read("/nowhere/capture.png") == nil, "gone")
    #expect(ImageFile.read("relative/capture.png") == nil, "not absolute")
}

@Test func passwordAppsAreProtectedFromTheStartAndOnlyOnce() {
    let bitwarden = "com.bitwarden.desktop"
    let fresh = Settings.restore("", lang: "fr")
    #expect(fresh.defaultAppsAdded && fresh.lang == "fr")
    #expect(Set(protectedApps.map(\.bundle)).isSubset(of: fresh.captureRules.excluded))

    let older = Settings.restore(#"{"lang":"en","excludedApps":[{"name":"Bank","bundle":"com.bank"}]}"#, lang: "fr")
    #expect(older.excludedApps.first?.bundle == "com.bank", "the person's own apps come first")
    #expect(older.captureRules.excluded.contains(bitwarden) && older.defaultAppsAdded)
    #expect(older.excludedApps.count == protectedApps.count + 1)

    var letGo = older
    letGo.excludedApps.removeAll { $0.bundle == bitwarden }
    #expect(!Settings.restore(letGo.json(), lang: "fr").captureRules.excluded.contains(bitwarden), "an app let go is not added back")
}

@Test func tipsAreOnForAnOlderFileAndWhatWasSeenIsKeptOnSave() throws {
    let older = Settings.restore(#"{"lang":"en"}"#, lang: "en")
    #expect(older.tips && older.tipsSeen.isEmpty)
    var seen = older
    seen.tips = false
    seen.tipsSeen = ["tip.actions"]
    let again = try Settings.decode(seen.json())
    #expect(!again.tips && again.tipsSeen == ["tip.actions"])
}

@Test func compactModeIsOffForAnOlderFileAndKeptOnSave() throws {
    let older = Settings.restore(#"{"lang":"en"}"#, lang: "en")
    #expect(!older.compact)
    var compact = older
    compact.compact = true
    #expect(try Settings.decode(compact.json()).compact)
}

@Test func benchAndDevBuildsKeepToThemselves() {
    #expect(Build(bundle: "io.github.perloudo.pastille") == .released)
    #expect(Build(bundle: nil) == .released)
    #expect(Build(bundle: "io.github.perloudo.pastille-dev") == .dev)
    #expect(Build(bundle: "io.github.perloudo.pastille-bench") == .bench)
    #expect(!Build.released.keyInFile && Build.dev.keyInFile && Build.bench.keyInFile)
    #expect(Build.released.pasteboardName == nil && Build.dev.pasteboardName == nil)
    #expect(Build.bench.pasteboardName == "io.github.perloudo.pastille-bench")
}
