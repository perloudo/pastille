// SPDX-License-Identifier: MIT
// A board's folder on disk (TASK-37), as linux/lib/boardfolder.js does it: what the palette wrote
// (core/src/boardfolder.js) goes into a new folder, its images unsealed beside it; a folder read
// back gives board.json and its images, sealed again in the history's store. Every name is
// checked: the palette's are trusted no more than a folder's.

import Foundation

public enum BoardFolderError: Error {
    case invalid
    case refused
}

public enum BoardFolder {
    static let fileName = #"^board\.(md|json)$"#
    static let imageName = #"^images/[A-Za-z0-9_-]{1,128}\.png$"#
    static let maxJSON = 20 * 1024 * 1024
    static let maxImage = 50 * 1024 * 1024

    static func matches(_ text: String, _ pattern: String) -> Bool {
        text.range(of: pattern, options: .regularExpression) != nil
    }

    static func validFolder(_ name: String) -> Bool {
        !name.isEmpty && name.count <= 120 && name != "." && name != ".." && !name.contains("/") && !name.contains("\0")
    }

    /// Writes the board's files and images in a new folder of `parent`, never over another; its URL.
    public static func write(to parent: URL, folder: String, files: [[String: Any]], images: [[String: Any]],
                             store: Store) throws -> URL {
        guard validFolder(folder) else { throw BoardFolderError.invalid }
        let texts: [(String, String)] = try files.map { file in
            guard let name = file["name"] as? String, let text = file["text"] as? String, matches(name, fileName)
            else { throw BoardFolderError.invalid }
            return (name, text)
        }
        let pngs: [(String, Data)] = try images.map { image in
            guard let name = image["name"] as? String, let path = image["path"] as? String, matches(name, imageName)
            else { throw BoardFolderError.invalid }
            return (name, try store.readPNG(path: path))
        }
        let dir = try newFolder(in: parent, named: folder)
        for (name, text) in texts { try Data(text.utf8).write(to: dir.appendingPathComponent(name)) }
        if !pngs.isEmpty {
            try FileManager.default.createDirectory(at: dir.appendingPathComponent("images"), withIntermediateDirectories: false)
        }
        for (name, png) in pngs { try png.write(to: dir.appendingPathComponent(name)) }
        return dir
    }

    /// board.json of the folder, and each of its images stored (sealed) in the history: name → path.
    public static func read(from dir: URL, store: Store) throws -> [String: Any] {
        let json = try readLimited(dir.appendingPathComponent("board.json"), max: maxJSON)
        var images: [String: String] = [:]
        let folder = dir.appendingPathComponent("images")
        let names = (try? FileManager.default.contentsOfDirectory(atPath: folder.path)) ?? []
        for file in names.sorted() where matches("images/\(file)", imageName) {
            let png = try readLimited(folder.appendingPathComponent(file), max: maxImage)
            images["images/\(file)"] = try store.savePNG(hash: sha256Hex(png), png: png)
        }
        return ["json": String(decoding: json, as: UTF8.self), "images": images]
    }

    static func newFolder(in parent: URL, named name: String) throws -> URL {
        for n in 1..<1000 {
            let dir = parent.appendingPathComponent(n == 1 ? name : "\(name) \(n)", isDirectory: true)
            do {
                try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: false)
                return dir
            } catch let error as CocoaError where error.code == .fileWriteFileExists {
                continue
            }
        }
        throw BoardFolderError.invalid
    }

    static func readLimited(_ url: URL, max: Int) throws -> Data {
        let values = try url.resourceValues(forKeys: [.isRegularFileKey, .isSymbolicLinkKey, .fileSizeKey])
        guard values.isRegularFile == true, values.isSymbolicLink != true, (values.fileSize ?? Int.max) <= max
        else { throw BoardFolderError.refused }
        return try Data(contentsOf: url)
    }
}
