// SPDX-License-Identifier: MIT
// A period of the history typed in the search (TASK-34): a day (date:2026-11-28), a week (week,
// semaine, week:2026-11-23) or a month (month, mois, month:2026-11), in local time. Weeks start on
// Monday. A bare date stays a word to find: copied logs and mails are full of them.

const WEEK_WORDS = {week: 'week', semaine: 'semaine'};
const MONTH_WORDS = {month: 'month', mois: 'mois'};

const pad = n => String(n).padStart(2, '0');

/** The local date of `y-m-d`, or null when there is no such day (2026-02-30). */
function dateOf(y, m, d) {
    const date = new Date(y, m - 1, d);
    return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d ? date : null;
}

function mondayOf(date) {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate() - (date.getDay() + 6) % 7);
}

function firstOfMonth(date) {
    return new Date(date.getFullYear(), date.getMonth(), 1);
}

function parseDay(text) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
    return m ? dateOf(Number(m[1]), Number(m[2]), Number(m[3])) : null;
}

function parseMonth(text) {
    const m = /^(\d{4})-(\d{2})$/.exec(text);
    return m ? dateOf(Number(m[1]), Number(m[2]), 1) : null;
}

/**
 * The period a normalized search word names, or null.
 * @param {string} word
 * @param {number} now
 * @returns {{unit: 'week'|'month'|'day', start: Date, name: string}|null}
 */
export function readPeriod(word, now) {
    if (WEEK_WORDS[word]) return {unit: 'week', start: mondayOf(new Date(now)), name: word};
    if (MONTH_WORDS[word]) return {unit: 'month', start: firstOfMonth(new Date(now)), name: word};
    const m = /^([a-z]+):(.+)$/.exec(word);
    if (!m) return null;
    const [, name, value] = m;
    const day = name === 'date' ? parseDay(value) : null;
    if (day) return {unit: 'day', start: day, name};
    const week = WEEK_WORDS[name] ? parseDay(value) : null;
    if (week) return {unit: 'week', start: mondayOf(week), name};
    const month = MONTH_WORDS[name] ? parseMonth(value) : null;
    return month ? {unit: 'month', start: month, name} : null;
}

/** The period `step` units after (or before) this one. */
export function stepPeriod(period, step) {
    const s = period.start;
    const start = period.unit === 'month'
        ? new Date(s.getFullYear(), s.getMonth() + step, 1)
        : new Date(s.getFullYear(), s.getMonth(), s.getDate() + step * (period.unit === 'week' ? 7 : 1));
    return {...period, start};
}

/** Its first instant and the first instant after it, in milliseconds. */
export function periodBounds(period) {
    return {from: period.start.getTime(), to: stepPeriod(period, 1).start.getTime()};
}

/** The period written out as a search word: date:2026-11-28, week:2026-11-23, mois:2026-11. */
export function writePeriod(period) {
    const s = period.start;
    const month = `${s.getFullYear()}-${pad(s.getMonth() + 1)}`;
    if (period.unit === 'month') return `${period.name}:${month}`;
    const day = `${month}-${pad(s.getDate())}`;
    return period.unit === 'week' ? `${period.name}:${day}` : `date:${day}`;
}
