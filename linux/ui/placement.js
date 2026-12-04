// SPDX-License-Identifier: MIT
// Where the palette opens: on the monitor where the person works, under the top bar's icon when that
// is where the icon is, and always wholly on a monitor that is plugged in. No widget here.

/** The gap between the palette and the edges it hangs from. */
const MARGIN = 6;

const valid = (index, count) => Number.isInteger(index) && index >= 0 && index < count;

/**
 * The monitor the palette opens on, among `count`: the focused window's, or else the pointer's, or
 * else the first. An index from a monitor unplugged since is not one.
 */
export function monitorFor(count, focusedWindow, pointer) {
    if (valid(focusedWindow, count)) return focusedWindow;
    if (valid(pointer, count)) return pointer;
    return 0;
}

/**
 * The palette's top left corner on `monitor`, inside `area` (the monitor less the top bar and the
 * docks): centred under `icon` when the icon is on that monitor, else at the top in the middle.
 * @param {{x: number, y: number, width: number, height: number}} monitor
 * @param {{x: number, y: number, width: number, height: number}} area
 * @param {number} width  the palette's
 * @param {number} height  the palette's
 * @param {{x: number, y: number, width: number, height: number} | null | undefined} icon
 */
export function palettePosition(monitor, area, width, height, icon) {
    const iconX = icon ? icon.x + icon.width / 2 : NaN;
    const iconY = icon ? icon.y + icon.height / 2 : NaN;
    const onMonitor = iconX >= monitor.x && iconX < monitor.x + monitor.width && iconY >= monitor.y && iconY < monitor.y + monitor.height;
    const wanted = onMonitor ? iconX - width / 2 : area.x + (area.width - width) / 2;
    const x = Math.max(area.x, Math.min(Math.max(wanted, area.x + MARGIN), area.x + area.width - width - MARGIN));
    const y = area.y + Math.max(0, Math.min(MARGIN, area.height - height));
    return {x: Math.round(x), y: Math.round(y)};
}
