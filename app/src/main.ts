// SPDX-License-Identifier: MIT
// Entry point: events from the Rust side, the keyboard, and drawing.

import {Palette} from './controller';
import {words} from './i18n';
import type {Overlay} from './keys';
import {installPeek} from './peek';
import {primary, secondary} from './platform';
import {routeKey} from './routing';
import {start} from './startup';
import {render} from './view';

const root = document.getElementById('panel') as HTMLElement;
const p = new Palette(() => draw());
let drawnOverlay: Overlay | null = null;
let scheduled = false;

/** The element to focus when an overlay opens. */
const OVERLAY_FOCUS: Record<Overlay, string> = {
    actions: 'ov-input', boards: 'ov-input', edit: 'ov-text', rename: 'ov-input', preview: 'q', settings: 'set-lang', access: 'ov-primary', risky: 'ov-primary',
    help: 'ov-input', tutorial: 'q', secret: 'ov-input',
};

/** Redraws everything; the focus and the caret survive because each field keeps its id. */
function draw(): void {
    const active = document.activeElement as HTMLInputElement | null;
    const activeId = active?.id || null;
    const caret = active && 'selectionStart' in active ? [active.selectionStart, active.selectionEnd] : null;
    p.refresh();
    document.documentElement.lang = p.settings.lang;
    render(root, p);
    const overlayChanged = p.v.overlay !== drawnOverlay;
    drawnOverlay = p.v.overlay;
    const target = overlayChanged
        ? document.getElementById(p.v.overlay ? OVERLAY_FOCUS[p.v.overlay] : 'q')
        : (activeId && document.getElementById(activeId)) || document.getElementById(p.v.overlay ? OVERLAY_FOCUS[p.v.overlay] : 'q');
    if (target instanceof HTMLElement) {
        target.focus();
        if (!overlayChanged && caret && caret[0] !== null && target instanceof HTMLInputElement && target.type !== 'checkbox')
            target.setSelectionRange(caret[0], caret[1]);
    }
    document.getElementById(`row-${p.v.focus}`)?.scrollIntoView({block: 'nearest'});
    root.querySelector('.choice.chosen')?.scrollIntoView({block: 'nearest'});
}

/** Coalesces bursts of changes (a load, several events) into one drawing per frame. */
function schedule(): void {
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(() => { scheduled = false; draw(); });
}

function onKey(e: KeyboardEvent): void {
    const target = e.target as HTMLElement | null;
    const input = document.getElementById('q') as HTMLInputElement | null;
    const press = {key: e.key, meta: primary(e), ctrl: secondary(e), alt: e.altKey, shift: e.shiftKey, repeat: e.repeat};
    const where = {
        typingElsewhere: target?.id === 'snippet',
        queryTextSelected: Boolean(input && target === input && input.selectionStart !== input.selectionEnd),
        queryAllSelected: Boolean(input && target === input && input.value.length > 0
            && input.selectionStart === 0 && input.selectionEnd === input.value.length),
    };
    if (routeKey(p, press, where))
        e.preventDefault();
}

async function main(): Promise<void> {
    await start(p, draw, schedule, () => {
        document.addEventListener('keydown', onKey);
        installPeek();
    });
}

main().catch(e => {
    root.textContent = words(p.settings.lang)('error.start', {error: String(e)});
});
