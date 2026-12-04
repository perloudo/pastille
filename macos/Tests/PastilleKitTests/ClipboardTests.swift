import AppKit
import Testing
@testable import PastilleKit

/// A private pasteboard: the user's clipboard is never touched.
func privateBoard() -> Clipboard { Clipboard(NSPasteboard(name: .init("pastille-test-\(UUID().uuidString)"))) }

@Test func aPasswordManagerCopyIsRefused() {
    let s = Snapshot(types: ["public.utf8-plain-text", "org.nspasteboard.ConcealedType"])
    #expect(refusal(s, CaptureRules()) == .secret)
}

@Test func anExcludedAppAndAPauseAreRespected() {
    let s = Snapshot(app: SourceApp(name: "Bank", bundle: "com.bank"))
    #expect(refusal(s, CaptureRules(excluded: ["com.bank"])) == .excluded)
    #expect(refusal(s, CaptureRules()) == nil)
    #expect(CaptureRules(pausedUntil: Date().timeIntervalSince1970 * 1000 + 60_000).paused(at: Date()))
    #expect(!CaptureRules(pausedUntil: 1).paused(at: Date()))
}

@Test func blankAndHugeTextsAreNotKept() {
    #expect(textClip("  \n") == nil)
    #expect(textClip(String(repeating: "a", count: 200_001)) == nil)
    #expect(textClip("hello")?.hash == sha256Hex(Data("hello".utf8)))
}

@Test func filesCopiedInTheFinderAreOneCopyNamedAfterThem() {
    let clip = filesClip(["/Users/me/a.pdf", "/Users/me/b.png"])
    #expect(clip?.text == "a.pdf, b.png" && clip?.files?.count == 2)
}

@Test func richTextAndItsPageAreReadAndOwnWritesAreRecognised() throws {
    let pb = privateBoard()
    pb.board.clearContents()
    pb.board.setString("Bold words", forType: .string)
    pb.board.setString("<b>Bold</b> words", forType: .html)
    pb.board.setString("https://example.org/page", forType: chromiumSourceURL)
    let s = pb.snapshot(front: nil)
    let clip = pb.read(s) { _, _ in nil }
    #expect(clip?.text == "Bold words" && clip?.html == "<b>Bold</b> words")
    #expect(clip?.source?.url == "https://example.org/page")
    #expect(!s.own)
    try pb.write(PasteContent(text: "pasted", html: "<i>pasted</i>"))
    #expect(pb.snapshot(front: nil).own)
    #expect(pb.board.string(forType: .html) == "<i>pasted</i>")
}

/// Plain text written after a rich copy leaves no formatting behind for the app it is pasted into (⌥↵).
@Test func plainTextLeavesNoFormattingOnTheClipboard() throws {
    let pb = privateBoard()
    try pb.write(PasteContent(text: "rich", html: "<b>rich</b>", rtf: "{\\rtf1 rich}"))
    try pb.write(PasteContent(text: "plain"))
    let types = pb.board.types ?? []
    #expect(pb.board.string(forType: .string) == "plain")
    #expect(!types.contains(.html) && !types.contains(.rtf), "\(types)")
}

@Test func filesGoBackAsFiles() throws {
    let pb = privateBoard()
    try pb.write(PasteContent(text: "a.txt", files: ["/tmp/a.txt"]))
    #expect(pb.snapshot(front: nil).files == ["/tmp/a.txt"])
}

/// An 800×600 gradient with a label, drawn with an alpha channel, opaque or half transparent.
private func gradient(opacity: CGFloat) -> NSBitmapImageRep {
    let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: 800, pixelsHigh: 600, bitsPerSample: 8, samplesPerPixel: 4,
                               hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
    NSGradient(starting: NSColor.systemPurple.withAlphaComponent(opacity), ending: NSColor.systemGreen.withAlphaComponent(opacity))!
        .draw(in: NSRect(x: 0, y: 0, width: 800, height: 600), angle: 30)
    ("Pastille" as NSString).draw(at: NSPoint(x: 40, y: 280), withAttributes: [.font: NSFont.boldSystemFont(ofSize: 40)])
    NSGraphicsContext.restoreGraphicsState()
    return rep
}

private func pixels(_ png: Data) -> [UInt8] {
    let image = NSBitmapImageRep(data: png)!.cgImage!
    let ctx = CGContext(data: nil, width: image.width, height: image.height, bitsPerComponent: 8, bytesPerRow: image.width * 4,
                        space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
    ctx.draw(image, in: CGRect(x: 0, y: 0, width: image.width, height: image.height))
    return Array(UnsafeBufferPointer(start: ctx.data!.assumingMemoryBound(to: UInt8.self), count: image.width * image.height * 4))
}

@Test func anOpaqueImageIsKeptWithoutItsAlphaChannelAndLosesNoPixel() {
    let rgba = gradient(opacity: 1).representation(using: .png, properties: [:])!
    let kept = compactPNG(rgba)
    #expect(kept.count * 10 < rgba.count * 9, "\(kept.count) bytes kept for \(rgba.count)")
    #expect(pixels(kept) == pixels(rgba))
}

@Test func aTranslucentImageKeepsItsAlphaChannel() {
    let rgba = gradient(opacity: 0.5).representation(using: .png, properties: [:])!
    #expect(compactPNG(rgba) == rgba)
}

/// Each format kept goes onto the pasteboard, is read as Pastille reads a copy, goes through the
/// palette's code as a paste (the bundled engine), and is written back: the bytes are those that
/// went in. An image is re-encoded as PNG when kept: its pixels are compared (TASK-32).
@MainActor @Test func eachKeptFormatComesBackOutByteForByte() throws {
    let html = "<p>Café <b>crème</b></p>"
    let rtf = #"{\rtf1\ansi\deff0{\fonttbl{\f0 Helvetica;}}\f0 Caf\'e9 {\b cr\'e8me}}"#
    let text = privateBoard()
    text.board.clearContents()
    text.board.setString("Café crème — 3 €\nligne 2", forType: .string)
    text.board.setString(html, forType: .html)
    text.board.setData(Data(rtf.utf8), forType: .rtf)
    let paths = ["/tmp/pastille-a.txt", "/tmp/pastille b é.pdf"]
    let files = privateBoard()
    files.board.clearContents()
    #expect(files.board.writeObjects(paths.map { URL(fileURLWithPath: $0) as NSURL }))
    let png = gradient(opacity: 1).representation(using: .png, properties: [:])!
    let image = privateBoard()
    image.board.clearContents()
    #expect(image.board.setData(png, forType: .png))

    let dir = FileManager.default.temporaryDirectory.appendingPathComponent("pastille-\(UUID().uuidString)")
    try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    defer { try? FileManager.default.removeItem(at: dir) }
    let save: (String, Data) -> String? = { hash, data in
        let url = dir.appendingPathComponent("\(hash).png")
        return (try? data.write(to: url)) == nil ? nil : url.path
    }
    let backend = FakeBackend()
    backend.waiting = try [text, files, image].enumerated().map { i, pb in
        var clip = try #require(pb.read(pb.snapshot(front: nil), saveImage: save))
        clip.copiedAt = (Date().timeIntervalSince1970 - Double(30 - i)) * 1000
        return try #require(JSONSerialization.jsonObject(with: JSONEncoder().encode(clip)) as? [String: Any])
    }
    let host = try startedHost(backend)
    settle()
    for query in ["crème", "pastille", "type:image"] {
        host.setQuery(query)
        #expect(host.key(Press(key: "Enter")))
        settle()
    }
    let pasted = backend.asked.filter { $0.0 == "paste" }.compactMap { $0.1["clip"] as? [String: Any] }.map(PasteContent.init(json:))
    try #require(pasted.count == 3)

    let out = privateBoard()
    try out.write(pasted[0])
    for type in [NSPasteboard.PasteboardType.string, .html, .rtf] {
        #expect(out.board.data(forType: type) == text.board.data(forType: type), "\(type.rawValue)")
    }
    try out.write(pasted[1])
    #expect(out.snapshot(front: nil).files == paths)
    let kept = try #require(pasted[2].imagePath)
    try out.write(pasted[2], image: try Data(contentsOf: URL(fileURLWithPath: kept)))
    #expect(pixels(try #require(out.board.data(forType: .png))) == pixels(png))
}
