// SPDX-License-Identifier: MIT
// What the Mac app does for a backup (TASK-38), as linux/lib/backend.js does in GNOME Shell. The
// palette seals and opens the file itself (core/src/backup.js); here only the bytes travel, in
// base64: the images of the history read from the store, those of a backup restored stored again,
// and the .pastille file written where the person picked, or read from there.

import Foundation

public enum BackupFileError: Error, Equatable {
    case name, image, file
}

public enum BackupFile {
    static let pngMagic: [UInt8] = [137, 80, 78, 71, 13, 10, 26, 10]
    static let maxImage = 50 * 1024 * 1024
    static let maxFile = 2 * 1024 * 1024 * 1024

    /// The name the palette proposes: one file name ending in .pastille, no folder in it.
    public static func validName(_ name: String) -> Bool {
        name.hasSuffix(".pastille") && (10...129).contains(name.count) && !name.contains("/") && !name.contains("\\")
    }

    /// An image of the history, in base64; the store reads only its own images.
    public static func image(at path: String, store: Store) throws -> String {
        try store.readPNG(path: path).base64EncodedString()
    }

    /// An image of a backup restored, stored sealed under its hash; only a PNG of bounded size.
    public static func storeImage(_ base64: String, store: Store) throws -> String {
        guard base64.count <= maxImage / 3 * 4 + 4, let png = Data(base64Encoded: base64), png.starts(with: pngMagic) else {
            throw BackupFileError.image
        }
        return try store.savePNG(hash: sha256Hex(png), png: png)
    }

    /// The backup written at `url`, readable by its owner only.
    public static func write(_ base64: String, to url: URL) throws {
        guard let data = Data(base64Encoded: base64) else { throw BackupFileError.file }
        try data.write(to: url, options: .atomic)
        try FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: url.path)
    }

    /// The backup at `url`, in base64: a regular file of bounded size.
    public static func read(_ url: URL) throws -> String {
        let values = try url.resourceValues(forKeys: [.isRegularFileKey, .fileSizeKey])
        guard values.isRegularFile == true, (values.fileSize ?? .max) <= maxFile else { throw BackupFileError.file }
        return try Data(contentsOf: url).base64EncodedString()
    }
}
