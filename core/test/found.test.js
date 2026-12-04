// SPDX-License-Identifier: MIT
// Why a copy shows up in a search (TASK-59.5): the places of a text that the words typed found,
// accents, capitals and typos forgiven as the search forgives them, filters left out.
import {test} from 'node:test';
import assert from 'node:assert/strict';

import {foundRanges} from '../src/found.js';

const shown = (text, query) => foundRanges(text, query).map(({from, to}) => text.slice(from, to));

test('each word typed is found where it is, whatever its capitals and accents', () => {
    assert.deepEqual(shown('Réunion budget à Lyon, budget validé', 'budget reunion'), ['Réunion', 'budget', 'budget']);
    assert.deepEqual(foundRanges('Café crème', 'CREME'), [{from: 5, to: 10}]);
});

test('a word found with a typo is shown whole, as the search found it', () => {
    assert.deepEqual(shown('Meeting notes for the marketing team', 'meetign markting'), ['Meeting', 'marketing']);
});

test('a short word must be typed right, as in the search', () => {
    assert.deepEqual(shown('Train to Lyon', 'lyno'), []);
});

test('filters are not words to find; quoted words are', () => {
    assert.deepEqual(shown('Pasted today from Mail', 'app:mail today pasted'), []);
    assert.deepEqual(shown('see you today', '"today"'), ['today']);
});

test('places found inside one another or side by side make one', () => {
    assert.deepEqual(foundRanges('invoices', 'invoice voices'), [{from: 0, to: 8}]);
});

test('offsets count as JavaScript and NSString do, in UTF-16 units', () => {
    assert.deepEqual(foundRanges('🎉 party', 'party'), [{from: 3, to: 8}]);
    assert.deepEqual(foundRanges('été', 'ete'), [{from: 0, to: 5}], 'combining accents belong to their letter');
});

test('nothing typed, nothing found; a long text is looked at only so far', () => {
    assert.deepEqual(foundRanges('anything', ''), []);
    const long = `${'x '.repeat(20_000)}needle`;
    assert.deepEqual(foundRanges(long, 'needle'), []);
});
