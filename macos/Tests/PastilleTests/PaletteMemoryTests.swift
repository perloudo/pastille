import AppKit
import Darwin
import Foundation
import Testing
@testable import Pastille
@testable import PastilleKit

/// What `footprint` reports for this process, in MB.
func footprintMB() -> Double {
    var info = task_vm_info_data_t()
    var count = mach_msg_type_number_t(MemoryLayout<task_vm_info_data_t>.size / MemoryLayout<integer_t>.size)
    let kr = withUnsafeMutablePointer(to: &info) {
        $0.withMemoryRebound(to: integer_t.self, capacity: Int(count)) { task_info(mach_task_self_, task_flavor_t(TASK_VM_INFO), $0, &count) }
    }
    return kr == KERN_SUCCESS ? Double(info.phys_footprint) / 1_048_576 : -1
}

/// A history like a real one: 300 copies (or `count`), some links, some images (the test fixture, or `image`).
func realisticHistory(in dir: URL, count: Int = 300, image: Data? = nil) throws {
    let images = dir.appendingPathComponent("images")
    try FileManager.default.createDirectory(at: images, withIntermediateDirectories: true)
    let png = try image ?? Data(contentsOf: URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
        .appendingPathComponent("PastilleKitTests/Fixtures/ocr-text.png"))
    let now = Date().timeIntervalSince1970 * 1000
    var items: [[String: Any]] = []
    for i in 0..<count {
        let app = ["name": "Mail", "bundle": "com.apple.mail"]
        if i % 15 == 0 {
            let path = images.appendingPathComponent("img\(i).png")
            try png.write(to: path)
            items.append(["id": "i\(i)", "kind": "image", "text": "", "hash": "h\(i)", "createdAt": now - Double(i) * 420_000,
                          "imagePath": path.path, "ocrText": "Facture \(i)\nRéglée", "app": app])
        } else {
            items.append(["id": "i\(i)", "kind": "text", "hash": "h\(i)", "createdAt": now - Double(i) * 420_000, "app": app,
                          "text": "Copie numéro \(i), un texte de taille moyenne pour ressembler à un vrai historique, éàü."])
        }
    }
    let state: [String: Any] = ["items": items, "boards": [["id": "favoris", "name": "Favoris", "items": []]], "stack": []]
    try JSONSerialization.data(withJSONObject: state).write(to: dir.appendingPathComponent("state.json"))
}

/// Opening and closing the palette again and again must not grow the memory: once the first
/// openings have set up what stays for good (AppKit's text input, about 11 MB, as any app with a
/// text field; the script engine's compiled code), each opening gives back what it took. Measured in
/// this process, the palette shown far off the visible screen; each step in its own autorelease pool,
/// as each turn of the event loop.
/// The verdict is the median of what each opening adds. A palette kept by mistake adds about 3 MB at
/// every opening; the system settling something once (0.5 to 1.6 MB on an M1) moves a single opening,
/// where a total over several openings would count it as a leak.
/// The footprint is the whole process's: `npm run macos:test` runs the tests one at a time
/// (`--no-parallel`), or what another test takes meanwhile counts here.
@MainActor @Test func openingThePaletteAgainAndAgainDoesNotGrowTheMemory() throws {
    _ = NSApplication.shared
    let dir = FileManager.default.temporaryDirectory.appendingPathComponent("pastille-mem-\(UUID().uuidString)")
    try realisticHistory(in: dir)
    let backend = try Backend(store: Store(dir: dir, key: nil))
    let host = try PaletteHost(script: paletteScript(), backend: backend)
    backend.host = host
    host.start()
    spin(0.5)
    func cycle() {
        var palette: Palette?
        autoreleasepool {
            palette = Palette(host: host, backend: backend)
            palette?.panel.setFrameOrigin(NSPoint(x: -20_000, y: -20_000))
            palette?.present()
        }
        spin(0.4)
        autoreleasepool {
            palette?.close()
            palette = nil
            backend.forgetThumbnails()
            host.collectGarbage()
            Memory.relieve()
        }
        spin(0.3)
    }
    for _ in 0..<3 { cycle() }
    var footprints = [footprintMB()]
    for _ in 0..<7 {
        cycle()
        footprints.append(footprintMB())
    }
    let added = zip(footprints.dropFirst(), footprints).map { $0 - $1 }.sorted()
    let median = added[added.count / 2]
    #expect(median < 1, "each opening adds \(median) MB (median); footprints after each: \(footprints)")
}
