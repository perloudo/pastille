// SPDX-License-Identifier: MIT
// The palette as plain data (app/src/viewmodel.ts), decoded for AppKit to draw.

import Foundation

public struct ViewModel: Decodable {
    public let lang: String
    public let query: String
    public let placeholder: String
    public let chips: [Chip]
    public let tab: String
    public let tabs: [Tab]
    public let board: Board?
    /// The rows from `rowsFrom` on: all of them, or the window the drawing asked for.
    public let rows: [ViewRow]
    public let rowsFrom: Int
    /// How many rows the whole list has, and the row of the focused copy (-1 when none).
    public let rowCount: Int
    public let focusRow: Int
    /// The rows that are section titles, so that every row can be sized without being built.
    public let sectionRows: [Int]
    public let empty: Message?
    public let status: String
    public let flash: Bool
    public let actionsKeys: String
    public let actionsLabel: String
    public let overlay: Overlay?

    public struct Chip: Decodable, Equatable { public let token, type, without: String }
    public struct Tab: Decodable, Equatable { public let id, label: String }
    public struct Message: Decodable, Equatable { public let title, text: String }
    public struct Board: Decodable, Equatable {
        public let boards: [Choice]
        public let active, newLabel, keys, snippetPlaceholder: String
        public let saved: String?
        public struct Choice: Decodable, Equatable { public let id, label: String }
    }
}

public enum ViewRow: Decodable, Equatable {
    case section(String)
    case item(Item)

    public struct Item: Decodable, Equatable {
        public let index: Int
        public let id, title, detail, kind: String
        public let mono, focused, marked: Bool
        public let imagePath, swatch, number: String?
        /// The places of the title a search found, to highlight (TASK-59.5).
        public let found: [Found]?
    }

    private enum Keys: String, CodingKey { case type, title }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Keys.self)
        switch try c.decode(String.self, forKey: .type) {
        case "section": self = .section(try c.decode(String.self, forKey: .title))
        default: self = .item(try Item(from: decoder))
        }
    }

    public var index: Int? {
        switch self {
        case .section: return nil
        case .item(let i): return i.index
        }
    }
}

public enum Overlay: Decodable, Equatable {
    case list(kind: String, title: String, placeholder: String, query: String, index: Int, choices: [Choice])
    case preview(title: String, keys: String, preview: CopyPreview)
    case edit(title: String, hint: String, text: String)
    /// A password, drawn masked (TASK-38): the view never holds what is typed, only whether the field is empty.
    case secret(title: String, hint: String, empty: Bool)
    case access(title: String, text: String, open: String, copy: String, waiting: String)
    /// A paste held back: a risky command on its way to a terminal.
    case warn(title: String, text: String, cancel: String, proceed: String, note: String)
    case settings

    public struct Choice: Decodable, Equatable { public let label, keys: String }

    private enum Keys: String, CodingKey {
        case kind, title, placeholder, query, index, choices, keys, text, preview, hint, open, copy, waiting
        case cancel, proceed, note, empty
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Keys.self)
        let kind = try c.decode(String.self, forKey: .kind)
        func s(_ k: Keys) throws -> String { try c.decode(String.self, forKey: k) }
        switch kind {
        case "actions", "boards", "help":
            self = .list(kind: kind, title: try s(.title), placeholder: try s(.placeholder), query: try s(.query),
                         index: try c.decode(Int.self, forKey: .index), choices: try c.decode([Choice].self, forKey: .choices))
        case "preview":
            self = .preview(title: try s(.title), keys: try s(.keys), preview: try c.decode(CopyPreview.self, forKey: .preview))
        case "edit": self = .edit(title: try s(.title), hint: try s(.hint), text: try s(.text))
        case "secret": self = .secret(title: try s(.title), hint: try s(.hint), empty: try c.decode(Bool.self, forKey: .empty))
        case "access":
            self = .access(title: try s(.title), text: try s(.text), open: try s(.open), copy: try s(.copy), waiting: try s(.waiting))
        case "warn":
            self = .warn(title: try s(.title), text: try s(.text), cancel: try s(.cancel), proceed: try s(.proceed), note: try s(.note))
        default: self = .settings
        }
    }
}

/// A place of a text a search found, in UTF-16 offsets, as NSString counts (core/src/found.js).
public struct Found: Decodable, Equatable {
    public let from, to: Int
    public init(from: Int, to: Int) { (self.from, self.to) = (from, to) }
}

/// What ⌘Y shows of a copy, by its type (app/src/preview.ts).
public enum CopyPreview: Decodable, Equatable {
    /// With a search typed, the places of the text it found.
    case text(String, found: [Found])
    case code(String, marks: [CodeMark], found: [Found])
    case colour(String)
    case link(url: String, site: String)
    case image(path: String)
    case file([File])

    /// A coloured piece of code, in UTF-16 offsets, as NSString counts.
    public struct CodeMark: Decodable, Equatable {
        public let from, to: Int
        public let token: Token
    }

    public enum Token: String, Decodable { case keyword, string, number, comment }

    public struct File: Decodable, Equatable {
        public let path, name, folder: String
    }

    private enum Keys: String, CodingKey { case type, text, marks, found, colour, url, site, path, files }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Keys.self)
        let type = try c.decode(String.self, forKey: .type)
        switch type {
        case "text": self = .text(try c.decode(String.self, forKey: .text), found: try c.decodeIfPresent([Found].self, forKey: .found) ?? [])
        case "code":
            self = .code(try c.decode(String.self, forKey: .text), marks: try c.decode([CodeMark].self, forKey: .marks),
                         found: try c.decodeIfPresent([Found].self, forKey: .found) ?? [])
        case "colour": self = .colour(try c.decode(String.self, forKey: .colour))
        case "link": self = .link(url: try c.decode(String.self, forKey: .url), site: try c.decode(String.self, forKey: .site))
        case "image": self = .image(path: try c.decode(String.self, forKey: .path))
        case "file": self = .file(try c.decode([File].self, forKey: .files))
        default: throw DecodingError.dataCorruptedError(forKey: .type, in: c, debugDescription: "unknown preview \(type)")
        }
    }
}

/// The settings and the lines the settings sheet shows beside them.
public struct SettingsView: Decodable {
    public let settings: Settings
    public let speed: String
    public let ocr: String
}
