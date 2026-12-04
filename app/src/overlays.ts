// SPDX-License-Identifier: MIT
// What opens over the list, one at a time: actions, boards, preview, editor, settings, permission, help.

import {imageSrc} from './native';

import {MIN_PASSWORD} from './backupflow.ts';
import {actionRows, boardRows, helpRows} from './choices';
import {MOD, type Palette} from './controller';
import {h} from './dom';
import {LANGS, words} from './i18n';
import {IS_MAC} from './platform';
import {KEEP_DAYS, median} from './settings';
import {shortcutOf} from './shortcut';
import type {Settings} from './types';
import {pretty} from './view';
import {TUTORIALS, tutorialCard} from './tutorials';
import {previewOf, previewTitle, type Preview} from './preview';
import {riskWords} from './viewmodel';

export function renderOverlay(p: Palette): HTMLElement | null {
    switch (p.v.overlay) {
    case 'actions': return actionsMenu(p);
    case 'boards': return boardPicker(p);
    case 'preview': return previewSheet(p);
    case 'edit': return editor(p);
    case 'rename': return renamer(p);
    case 'secret': return secretField(p);
    case 'settings': return settingsSheet(p);
    case 'access': return accessCard(p);
    case 'risky': return riskyCard(p);
    case 'help': return helpList(p);
    case 'tutorial': return tutorialSheet(p);
    default: return null;
    }
}

function sheet(label: string, ...children: Array<HTMLElement | null>): HTMLElement {
    return h('section', {class: 'sheet', role: 'dialog', 'aria-label': label, 'aria-modal': 'true'}, ...children);
}

function filterInput(p: Palette, placeholder: string): HTMLElement {
    return h('input', {id: 'ov-input', class: 'sheet-input', type: 'text', placeholder, 'aria-label': placeholder,
        value: p.v.overlayQuery, autocomplete: 'off', spellcheck: 'false',
        onInput: (e: Event) => {
            p.v.overlayQuery = (e.target as HTMLInputElement).value;
            p.v.overlayIndex = 0;
            p.redraw();
        }});
}

/** A list whose rows run edge to edge; the chosen one is tinted, nothing more. */
function choices(rows: Array<{label: string, keys?: string, run: () => void}>, index: number, label: string): HTMLElement {
    return h('div', {class: 'choices', role: 'listbox', 'aria-label': label},
        ...rows.map((r, i) => h('div', {role: 'option', class: i === index ? 'choice chosen' : 'choice',
            'aria-selected': String(i === index), onClick: r.run},
        h('span', {}, r.label), r.keys ? h('kbd', {}, r.keys) : null)));
}

function actionsMenu(p: Palette): HTMLElement {
    const w = p.w;
    return sheet(w('actions.title'), filterInput(p, w('actions.filter')),
        choices(actionRows(p), p.v.overlayIndex, w('actions.title')));
}

function boardPicker(p: Palette): HTMLElement {
    const w = p.w;
    const title = p.v.boardGoto ? w('boards.gotoTitle') : w('boards.title');
    return sheet(title, filterInput(p, p.v.boardGoto ? w('boards.gotoFilter') : w('boards.new')),
        choices(boardRows(p), p.v.overlayIndex, title));
}

function helpList(p: Palette): HTMLElement {
    const w = p.w;
    return sheet(w('help.title'), filterInput(p, w('help.filter')),
        choices(helpRows(p), p.v.overlayIndex, w('help.title')));
}

/** A tutorial, drawn as the preview sheet: the native palettes draw it with their preview. */
function tutorialSheet(p: Palette): HTMLElement | null {
    const t = TUTORIALS.find(x => x.id === p.v.tutorial);
    if (!t) return null;
    const card = tutorialCard(t, p.w);
    return sheet(card.title,
        h('div', {class: 'sheet-head'}, h('strong', {}, card.title), card.keys ? h('kbd', {}, card.keys) : null),
        h('div', {class: 'sheet-body'}, h('pre', {class: 'preview-text'}, card.text)));
}

function previewBody(preview: Preview): HTMLElement {
    switch (preview.type) {
    case 'text': return h('pre', {class: 'preview-text prose'}, preview.text);
    case 'code': {
        let at = 0;
        const parts: Array<HTMLElement | string> = [];
        for (const m of preview.marks) {
            parts.push(preview.text.slice(at, m.from), h('span', {class: `code-${m.token}`}, preview.text.slice(m.from, m.to)));
            at = m.to;
        }
        return h('pre', {class: 'preview-text'}, ...parts, preview.text.slice(at));
    }
    case 'colour': return h('div', {},
        h('div', {class: 'preview-swatch', style: `background-color: ${preview.colour}`}), h('pre', {class: 'preview-text'}, preview.colour));
    case 'link': return h('div', {}, h('strong', {class: 'preview-site'}, preview.site), h('pre', {class: 'preview-text'}, preview.url));
    case 'image': return h('img', {class: 'preview-image', src: imageSrc(preview.path), alt: ''});
    case 'file': return h('ul', {class: 'preview-files'},
        ...preview.files.map(f => h('li', {}, h('strong', {}, f.name), h('div', {class: 'muted'}, f.folder))));
    default: return preview satisfies never;
    }
}

function previewSheet(p: Palette): HTMLElement | null {
    const w = p.w;
    const item = p.v.subject;
    if (!item) return null;
    return sheet(w('preview.title'),
        h('div', {class: 'sheet-head'}, h('strong', {}, previewTitle(item, w, p.settings.lang)), h('kbd', {}, `${MOD}Y`)),
        h('div', {class: 'sheet-body'}, previewBody(previewOf(item, w))));
}

function editor(p: Palette): HTMLElement {
    const w = p.w;
    return sheet(w('edit.title'),
        h('div', {class: 'sheet-head'}, h('strong', {}, w('edit.title')), h('span', {class: 'muted'}, w('edit.hint', {mod: MOD}))),
        h('textarea', {id: 'ov-text', class: 'editor', 'aria-label': w('edit.title'), spellcheck: 'false',
            onInput: (e: Event) => { p.v.overlayQuery = (e.target as HTMLTextAreaElement).value; }},
        p.v.overlayQuery));
}

function renamer(p: Palette): HTMLElement {
    const w = p.w;
    return sheet(w('rename.title'),
        h('div', {class: 'sheet-head'}, h('strong', {}, w('rename.title')), h('span', {class: 'muted'}, w('rename.hint'))),
        h('input', {id: 'ov-input', class: 'sheet-input', type: 'text', 'aria-label': w('rename.title'), value: p.v.overlayQuery,
            autocomplete: 'off', spellcheck: 'false',
            onInput: (e: Event) => { p.v.overlayQuery = (e.target as HTMLInputElement).value; }}));
}

function secretField(p: Palette): HTMLElement {
    const w = p.w;
    const step = p.v.secret ?? 'backup';
    const title = w(`secret.${step}.title`);
    return sheet(title,
        h('div', {class: 'sheet-head'}, h('strong', {}, title), h('span', {class: 'muted'}, w(`secret.${step}.hint`, {min: String(MIN_PASSWORD)}))),
        h('input', {id: 'ov-input', class: 'sheet-input', type: 'password', 'aria-label': title, value: p.v.overlayQuery,
            autocomplete: 'off', onInput: (e: Event) => { p.v.overlayQuery = (e.target as HTMLInputElement).value; }}));
}

function field(id: string, label: string, control: HTMLElement): HTMLElement {
    control.id = id;
    return h('div', {class: 'field'}, h('label', {for: id}, label), control);
}

function select<T extends string | number>(value: T, options: Array<[T, string]>, onPick: (v: T) => void): HTMLElement {
    return h('select', {onChange: (e: Event) => {
        const raw = (e.target as HTMLSelectElement).value;
        const picked = options.find(([v]) => String(v) === raw);
        if (picked) onPick(picked[0]);
    }}, ...options.map(([v, label]) => h('option', {value: String(v), selected: v === value}, label)));
}

/**
 * The shortcut as a button: a click listens, the next shortcut typed replaces it, Escape or a click
 * elsewhere keeps the old one. The keys go nowhere else while it listens.
 */
function shortcutRecorder(p: Palette, value: string, onPick: (v: string) => void): HTMLElement {
    const w = p.w;
    const idle = pretty(value);
    const stop = (button: HTMLButtonElement) => {
        delete button.dataset.listening;
        button.textContent = idle;
    };
    return h('button', {class: 'shortcut', type: 'button',
        onClick: (e: Event) => {
            const button = e.currentTarget as HTMLButtonElement;
            button.dataset.listening = 'true';
            button.textContent = w('settings.pressShortcut');
        },
        onBlur: (e: Event) => stop(e.currentTarget as HTMLButtonElement),
        onKeydown: (e: KeyboardEvent) => {
            const button = e.currentTarget as HTMLButtonElement;
            if (!button.dataset.listening || e.key === 'Tab') return;
            e.preventDefault();
            e.stopPropagation();
            if (e.key === 'Escape') return stop(button);
            const accel = shortcutOf(e, IS_MAC);
            if (accel) {
                stop(button);
                onPick(accel);
            }
        }}, idle);
}

function toggleField(p: Palette, key: keyof Settings, label: string): HTMLElement {
    const id = `set-${key}`;
    return h('div', {class: 'field check'},
        h('input', {id, type: 'checkbox', checked: Boolean(p.settings[key]),
            onChange: (e: Event) => p.saveSettings({...p.settings, [key]: (e.target as HTMLInputElement).checked})}),
        h('label', {for: id}, label));
}

function settingsSheet(p: Palette): HTMLElement {
    const w = p.w;
    const s = p.settings;
    const save = (patch: Partial<Settings>) => p.saveSettings({...s, ...patch});
    const speed = median(p.v.openTimes);
    const excluded = s.excludedApps.length
        ? h('ul', {class: 'excluded'}, ...s.excludedApps.map(app => h('li', {},
            h('span', {}, app.name),
            h('button', {class: 'link', 'aria-label': w('settings.allow', {app: app.name}), onClick: () => p.allow(app.bundle)},
                w('settings.allow', {app: app.name})))))
        : h('p', {class: 'muted'}, w('settings.noExcluded', {mod: MOD}));
    return sheet(w('settings.title'),
        h('div', {class: 'sheet-head'}, h('strong', {}, w('settings.title')), h('kbd', {}, `${MOD},`)),
        h('div', {class: 'sheet-body settings'},
            field('set-lang', w('settings.language'),
                select(s.lang, LANGS.map(l => [l, words(l)('lang.name')]), lang => save({lang}))),
            field('set-open', w('settings.open'),
                shortcutRecorder(p, s.openShortcut, openShortcut => save({openShortcut}))),
            field('set-keep', w('settings.keep'),
                select(s.keepDays, KEEP_DAYS.map(d => [d, w(`keep.${d}`)]), keepDays => save({keepDays}))),
            toggleField(p, 'cleanLinks', w('settings.cleanLinks')),
            toggleField(p, 'rejoinPdf', w('settings.rejoinPdf')),
            toggleField(p, 'tidyAi', w('settings.tidyAi')),
            toggleField(p, 'rankByUse', w('settings.rankByUse')),
            toggleField(p, 'hideSecrets', w('settings.hideSecrets')),
            toggleField(p, 'openAtLogin', w('settings.openAtLogin')),
            h('div', {class: 'field stacked'}, h('span', {class: 'label'}, w('settings.excluded')), excluded),
            h('div', {class: 'field stacked'}, h('span', {class: 'label'}, w('settings.ocr')),
                h('p', {class: 'muted'}, w(`ocr.${p.v.ocrEngine}`))),
            h('p', {class: 'muted speed'}, speed === null
                ? w('settings.speedUnknown')
                : w('settings.speed', {ms: speed, n: p.v.openTimes.length}))));
}

function accessCard(p: Palette): HTMLElement {
    const w = p.w;
    return sheet(w('access.title'),
        h('div', {class: 'access'},
            h('span', {class: 'pastille big', 'aria-hidden': 'true'}),
            h('strong', {}, w('access.title')),
            h('p', {}, w('access.text')),
            h('div', {class: 'buttons'},
                h('button', {id: 'ov-primary', class: 'primary', onClick: () => p.openAccessSettings()}, w('access.open')),
                h('button', {class: 'secondary', onClick: () => p.copyInstead()}, w('access.copy'))),
            h('p', {class: 'muted'}, w('access.waiting'))));
}

function riskyCard(p: Palette): HTMLElement {
    const words = riskWords(p.v.risks, p.w);
    return sheet(words.title,
        h('div', {class: 'access'},
            h('strong', {}, words.title),
            h('p', {}, words.text),
            h('div', {class: 'buttons'},
                h('button', {id: 'ov-primary', class: 'primary', onClick: () => p.closeOverlay()}, words.cancel),
                h('button', {class: 'secondary', onClick: () => p.pasteAnyway()}, words.proceed)),
            h('p', {class: 'muted'}, words.note)));
}
