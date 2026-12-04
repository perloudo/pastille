import AppKit
import Foundation
import ImageIO
import Testing
@testable import Pastille
@testable import PastilleKit

// Scrolling a history of 10,000 copies from top to bottom (TASK-7), with a screenshot every 15
// copies: the images arrive as their rows come into sight, and must not pile up. Checked at each
// page: every row in sight is drawn complete (a cell, and an image row with its thumbnail), each
// thumbnail decoded at the size a row shows it (budgets.json, rowThumbnailPixels), and the rows the
// list holds built stay a few pages, not the 10,000. An image is decoded only as its row nears the
// screen: each one decoded at a step belongs to a copy within 40 of those in sight. The memory: the footprint is read at each tenth
// of the scroll; past the first tenth, which sets up what stays, the verdict is the median of what
// the nine others add, times nine (scrollMemoryGrowthMB). The footprint is the whole process's: the
// system takes memory in steps (one 64 MB step was seen once on CI, in one tenth only), which moves
// a single tenth, where images or rows kept by mistake add to every tenth (1024 px row images:
// about 40 MB over the scroll). The palette is drawn in memory, never shown.

private let benchmarks = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
    .deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("benchmarks")

private func budget(_ name: String) throws -> Double {
    let data = try Data(contentsOf: benchmarks.appendingPathComponent("budgets.json"))
    let budgets = try #require(try JSONSerialization.jsonObject(with: data) as? [String: Double])
    return try #require(budgets[name], "no \(name) in budgets.json")
}

/// A screenshot of a 15-inch screen at 2×, as PNG: what most image copies are.
private func screenshotPNG(width: Int = 2880, height: Int = 1800) throws -> Data {
    let context = try #require(CGContext(data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0,
                                          space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue))
    for band in 0..<18 {
        context.setFillColor(CGColor(red: CGFloat(band) / 18, green: 0.4, blue: 1 - CGFloat(band) / 18, alpha: 1))
        context.fill(CGRect(x: 0, y: band * height / 18, width: width, height: height / 18))
    }
    let image = try #require(context.makeImage())
    let data = NSMutableData()
    let destination = try #require(CGImageDestinationCreateWithData(data, "public.png" as CFString, 1, nil))
    CGImageDestinationAddImage(destination, image, nil)
    #expect(CGImageDestinationFinalize(destination))
    return data as Data
}

@MainActor @Test func scrollingTenThousandCopiesFillsEveryRowAndKeepsTheMemory() throws {
    _ = NSApplication.shared
    let maxPixels = try budget("rowThumbnailPixels")
    let maxGrowth = try budget("scrollMemoryGrowthMB")
    let dir = FileManager.default.temporaryDirectory.appendingPathComponent("pastille-scroll-\(UUID().uuidString)")
    try realisticHistory(in: dir, count: 10_000, image: screenshotPNG())
    let backend = try Backend(store: Store(dir: dir, key: nil))
    let host = try PaletteHost(script: paletteScript(), backend: backend)
    backend.host = host
    host.start()
    let deadline = Date().addingTimeInterval(30)
    while (try? host.view(rows: 0..<1).rowCount) ?? 0 < 10_000, Date() < deadline { spin(0.05) }
    var decoded: [Int] = []
    backend.onRowDecode = { path in decoded.append(Int(path.split(separator: "/").last!.dropFirst(3).dropLast(4)) ?? -1) }
    let palette = Palette(host: host, backend: backend)
    palette.debugRender()
    palette.debugDisplay()

    let page: CGFloat = 400
    let end = palette.debugListHeight
    var incomplete: [CGFloat] = []
    var largest = 0
    var images = 0
    var mostRowsHeld = 0
    var far: [String] = []
    var tenths: [Double] = []
    var y: CGFloat = 0
    while y < end {
        autoreleasepool {
            palette.debugScrollY = y
            palette.debugDisplay()
        }
        let rows = palette.debugRowsInSight
        if rows.contains(where: { !$0.complete }) { incomplete.append(y) }
        for pixels in rows.compactMap(\.thumbnailPixels) {
            images += 1
            largest = max(largest, pixels)
        }
        mostRowsHeld = max(mostRowsHeld, palette.debugRowsHeld)
        let inSight = palette.debugIdsInSight.compactMap { Int($0.dropFirst()) }
        if let low = inSight.min(), let high = inSight.max() {
            far += decoded.filter { $0 < low - 40 || $0 > high + 40 }.map { "copy \($0) at \(low)…\(high)" }
        }
        decoded.removeAll()
        if y >= end * CGFloat(tenths.count + 1) / 10 { tenths.append(footprintMB()) }
        y += page
    }
    tenths.append(footprintMB())
    let added = Array(zip(tenths.dropFirst(), tenths).map { $0 - $1 }.prefix(9))
    let grown = added.isEmpty ? .infinity : added.sorted()[added.count / 2] * 9
    let each = added.map { String(format: "%.1f", $0) }.joined(separator: " ")
    print(String(format: "scroll: %.0f pt, %d image rows seen, largest thumbnail %d px, at most %d rows held, %.1f MB added after the first tenth",
                 end, images, largest, mostRowsHeld, grown) + " (median of the tenths, times nine; each tenth: \(each) MB)")
    #expect(end > 300_000, "the whole list is \(end) pt")
    #expect(images > 500, "only \(images) image rows were seen")
    #expect(incomplete.isEmpty, "rows drawn incomplete at \(incomplete.prefix(5)) (\(incomplete.count) pages)")
    #expect(Double(largest) <= maxPixels, "a row's thumbnail is decoded at \(largest) px")
    #expect(added.count == 9, "the footprint was read at \(tenths.count) tenths")
    #expect(mostRowsHeld <= 500, "the list held \(mostRowsHeld) rows built")
    #expect(far.isEmpty, "images decoded far from the rows in sight: \(far.prefix(5)) (\(far.count))")
    #expect(grown <= maxGrowth, "scrolling added \(grown) MB after the first tenth")
}
