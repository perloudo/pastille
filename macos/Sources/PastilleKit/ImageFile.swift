// SPDX-License-Identifier: MIT
// An image copied as a file (a CleanShot capture, a Finder copy), read where it lies: for its text
// and for its look. Only image files, of a reasonable size, at an absolute path.

import Foundation
import ImageIO

public enum ImageFile {
    /// The extensions read as images.
    static let extensions: Set<String> = ["png", "jpg", "jpeg", "heic", "heif", "tif", "tiff", "gif", "webp", "bmp"]
    /// Larger files are not read: a capture is a few MB.
    static let maxBytes = 50 * 1024 * 1024

    /// The bytes of the image file at `path`; nil for any other file, a file gone or too large,
    /// or a path that is not absolute.
    public static func read(_ path: String) -> Data? {
        let url = URL(fileURLWithPath: path)
        guard path.hasPrefix("/"), extensions.contains(url.pathExtension.lowercased()),
              let values = try? url.resourceValues(forKeys: [.isRegularFileKey, .fileSizeKey]),
              values.isRegularFile == true, (values.fileSize ?? 0) <= maxBytes else { return nil }
        return try? Data(contentsOf: url)
    }

    /// The pixels the palette can show of an image on its long side: a preview, two points per pixel.
    public static let shownPixels = 1024
    /// The pixels of a row's image on its long side: 24 points, two pixels per point.
    public static let rowPixels = 48

    /// The image in `data`, decoded no larger than the palette shows it (`maxPixels`, a preview's by
    /// default), with its own size in points: a 20-megapixel photo costs the pixels on screen, not its
    /// 80 MB of decoded pixels.
    public static func downsampled(_ data: Data, maxPixels: Int = shownPixels) -> (image: CGImage, size: CGSize)? {
        guard let source = CGImageSourceCreateWithData(data as CFData, [kCGImageSourceShouldCache: false] as CFDictionary),
              let props = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
              let width = props[kCGImagePropertyPixelWidth] as? Int, let height = props[kCGImagePropertyPixelHeight] as? Int,
              let image = CGImageSourceCreateThumbnailAtIndex(source, 0, [
                  kCGImageSourceCreateThumbnailFromImageAlways: true,
                  kCGImageSourceCreateThumbnailWithTransform: true,
                  kCGImageSourceShouldCacheImmediately: true,
                  kCGImageSourceThumbnailMaxPixelSize: maxPixels,
              ] as CFDictionary) else { return nil }
        // A PNG without a resolution is at 72 dpi, one pixel per point; a turned photo keeps its turn.
        let points = 72 / (props[kCGImagePropertyDPIWidth] as? Double ?? 72)
        let factor = Double(max(width, height)) * points / Double(max(image.width, image.height))
        return (image, CGSize(width: Double(image.width) * factor, height: Double(image.height) * factor))
    }
}
