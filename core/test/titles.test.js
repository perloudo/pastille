// SPDX-License-Identifier: MIT
// A corpus of long copies as people make them, each with the title its row must show: a mail's
// subject, a heading, the function or type some code defines, the shape of some JSON, the error a
// trace ends with, a query's table. Each copy is classified as the palette classifies it.
import {test} from 'node:test';
import assert from 'node:assert/strict';

import {classify} from '../src/classify.js';
import {ruleTitle} from '../src/autotitle.js';

const filler = 'Une phrase de remplissage qui allonge la copie comme un vrai message. '.repeat(5);
const words = 'The rest of the message goes on for a while, as a real one does. '.repeat(5);

/** [what the copy is, its text, the title expected (null: its first words)] */
const CORPUS = [
    ['a French mail', `Bonjour,\nObjet : Devis refonte du site\n\n${filler}`, 'Devis refonte du site'],
    ['an English mail', `From: Anna\nSubject: Q3 budget, final numbers\n\n${words}`, 'Q3 budget, final numbers'],
    ['a mail with a long subject', `Subject: ${'Very long subject line '.repeat(5)}\n\n${words}`,
        'Very long subject line Very long subject line Very long sub…'],
    ['Markdown notes', `# Compte rendu du **comité**\n\n${filler}`, 'Compte rendu du comité'],
    ['a Markdown heading of level 2', `## Release checklist\n\n- tag\n- notes\n\n${words}`, 'Release checklist'],
    ['a JavaScript function', 'import x from "y";\n\nexport async function pasteFocused(a) {\n  const b = a;\n  return b;\n}\n',
        'pasteFocused()'],
    ['an arrow function', 'export const rankByUse = (items, now) => {\n  const scores = [];\n  return items;\n};\n\n// end\n',
        'rankByUse()'],
    ['a Python function', 'import os\n\ndef read_config(path):\n    with open(path) as f:\n        return f.read()\n\n# done\n',
        'read_config()'],
    ['a Go function', 'package main\n\nimport "net/http"\n\nfunc handleRequest(w http.ResponseWriter, r *http.Request) {\n\tw.WriteHeader(200)\n}\n',
        'handleRequest()'],
    ['a Rust function', 'use std::fs;\n\npub fn parse_line(line: &str) -> Option<u32> {\n    let trimmed = line.trim();\n    trimmed.parse().ok()\n}\n',
        'parse_line()'],
    ['a Swift class', 'final class Backend: HostBackend {\n  let a = 1\n  let b = 2\n  let c = 3\n}', 'class Backend'],
    ['a TypeScript interface', 'export interface Settings {\n  lang: string;\n  keepDays: number;\n  cleanLinks: boolean;\n}\n',
        'interface Settings'],
    ['a JSON object', JSON.stringify({id: 1, name: 'a', email: 'b', bio: 'x'.repeat(300)}), '{ id, name, email, … }'],
    ['a JSON list', JSON.stringify([{id: 1, name: 'a'}, {id: 2, name: 'b'}], null, 2), '[ 2 × { id, name } ]'],
    ['a Python trace', 'Traceback (most recent call last):\n  File "a.py", line 3, in <module>\n    x()\n  File "a.py", line 1\nKeyError: \'user\'',
        'KeyError: \'user\''],
    ['a Java trace', 'Exception in thread "main" java.lang.NullPointerException: name is null\n    at com.acme.App.run(App.java:12)\n    at com.acme.App.main(App.java:5)\n    at com.acme.Main.start(Main.java:30)\n    at java.base/java.lang.Thread.run(Thread.java:840)\n',
        'java.lang.NullPointerException: name is null'],
    ['a JavaScript error', 'TypeError: Cannot read properties of undefined (reading \'id\')\n    at render (app.js:10:5)\n    at update (app.js:22:3)\n    at main (app.js:40:1)\n    at boot (index.js:3:1)\n',
        'TypeError: Cannot read properties of undefined (reading \'id…'],
    ['an SQL query', 'SELECT id, name\nFROM public.users u\nJOIN orders o ON o.user_id = u.id\nWHERE o.total > 10\nORDER BY 1',
        'SELECT public.users'],
    ['an SQL update', 'UPDATE invoices\nSET status = \'paid\'\nWHERE id IN (\n  SELECT id FROM payments\n);', 'UPDATE invoices'],
    ['plain prose', `${words}${words}`, null],
];

for (const [what, text, expected] of CORPUS) {
    test(`a long copy gets its title: ${what}`, () => {
        const item = {kind: classify({text}), text};
        assert.equal(ruleTitle(item), expected, `${what}, classified ${item.kind}`);
    });
}

test('a copy renamed by hand keeps its new name, in the history and on its boards, and is found by it', async () => {
    const M = await import('../src/model.js');
    const {findItems} = await import('../src/query.js');
    const item = {id: 'a', kind: 'code', text: 'SELECT 1', hash: 'h', createdAt: 1};
    const state = {items: [item], boards: [{id: 'b', name: 'Work', items: [{...item, id: 'pinned'}]}]};
    const renamed = M.renameItem(M.renameItem(state, 'a', '  Health check  '), 'pinned', 'Ping');
    assert.equal(renamed.items[0].name, 'Health check');
    assert.equal(renamed.boards[0].items[0].name, 'Ping');
    assert.deepEqual(findItems(renamed.items, 'health').map(i => i.id), ['a']);
    assert.equal(M.renameItem(renamed, 'a', ' ').items[0].name, undefined, 'an empty name gives the automatic title back');
    const again = M.addItem(renamed, {id: 'new', kind: 'code', text: 'SELECT 1', hash: 'h', createdAt: 2});
    assert.equal(again.items[0].name, 'Health check', 'copied again, it keeps its name');
});
