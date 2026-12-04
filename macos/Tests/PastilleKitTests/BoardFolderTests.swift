import Foundation
import Testing
@testable import PastilleKit

/// A board's folder is written where it was picked, its image unsealed, never over another export;
/// read back, its image is sealed again in the store (TASK-37).
@Test func aBoardFolderIsWrittenAndReadBack() throws {
    let dir = tempDir("boardfolder")
    let store = try Store(dir: dir.appendingPathComponent("store"), key: Data(repeating: 5, count: 32))
    let png = Data((0..<4096).map { UInt8($0 % 251) })
    let path = try store.savePNG(hash: "0123456789abcdef0123", png: png)
    let files: [[String: Any]] = [["name": "board.md", "text": "# Work\n"], ["name": "board.json", "text": #"{"format":"pastille-board"}"#]]
    let images: [[String: Any]] = [["name": "images/0123456789abcdef0123.png", "path": path]]
    let out = try BoardFolder.write(to: dir, folder: "Work 2026-12-04", files: files, images: images, store: store)
    #expect(out.lastPathComponent == "Work 2026-12-04")
    #expect(try String(contentsOf: out.appendingPathComponent("board.md"), encoding: .utf8) == "# Work\n")
    #expect(try Data(contentsOf: out.appendingPathComponent("images/0123456789abcdef0123.png")) == png)
    let again = try BoardFolder.write(to: dir, folder: "Work 2026-12-04", files: files, images: images, store: store)
    #expect(again.lastPathComponent == "Work 2026-12-04 2")
    #expect(throws: BoardFolderError.self) { try BoardFolder.write(to: dir, folder: "../escape", files: files, images: [], store: store) }
    #expect(throws: BoardFolderError.self) {
        try BoardFolder.write(to: dir, folder: "x", files: [["name": "../a", "text": ""]], images: [], store: store)
    }
    #expect(throws: (any Error).self) {
        try BoardFolder.write(to: dir, folder: "y", files: [], images: [["name": "images/a.png", "path": "/etc/passwd"]], store: store)
    }

    let back = try BoardFolder.read(from: out, store: store)
    #expect(back["json"] as? String == #"{"format":"pastille-board"}"#)
    let stored = try #require((back["images"] as? [String: String])?["images/0123456789abcdef0123.png"])
    #expect(store.owns(stored))
    #expect(try store.readPNG(path: stored) == png)
}
