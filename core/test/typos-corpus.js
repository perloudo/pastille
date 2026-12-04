// SPDX-License-Identifier: MIT
// What a search must forgive: a history of everyday copies, and the words people mean to type in
// them, each typed with the slips hands make most: two letters swapped, a letter left out, a letter
// doubled or struck next door, an accent left out or put where there is none.
// Words of four letters or fewer must be typed right: one slip there finds too many other words.
// Day names (friday, mercredi…) are left out: typed alone they are a filter, not a word to find.

/** The history, the latest copy first, as the palette lists it. */
export const HISTORY = [
    'Meeting notes: budget review with the marketing team on Thursday',
    'git checkout -b feature/invoice-export',
    'Café crème et croissant, réunion à 9 h',
    'https://github.com/getpastille/pastille/pull/63',
    'Bonjour Hélène, voici le récapitulatif de la commande',
    'Password reset instructions for the staging server',
    'Train tickets to Lyon Part-Dieu, departure 07:42',
    'SELECT customer_id, amount FROM payments WHERE status = \'pending\'',
    'Rendez-vous chez le médecin mercredi après-midi',
    'The quarterly report is attached, please review before Friday',
    'npm install --save-dev typescript',
    'Adresse de livraison : 12 rue de la République, 69002 Lyon',
    'Thank you for your patience, the refund was processed yesterday',
    'Référence du dossier : contrat de location appartement',
    'docker compose up --build database',
    'Interview schedule for the frontend developer position',
    'Facture électricité novembre, échéance le 15 décembre',
    'Remember to water the plants and feed the cat',
    'Kubernetes deployment rollout restart',
    'Recette de la quiche lorraine pour six personnes',
    'Flight confirmation number for the Barcelona conference',
    'Les élèves présenteront leur exposé vendredi matin',
    'Please find the signed agreement attached',
    'Mot de passe oublié : cliquez sur le lien pour réinitialiser',
    'Weekly standup: blockers, priorities and deadlines',
    'Préparer la présentation pour le comité de direction',
    'Numéro de téléphone du secrétariat',
    'Hôtel réservé à Genève pour deux nuits',
];

/** The words people look for, and the copy each must find first (its place in HISTORY). */
export const TARGETS = [
    ['meeting', 0], ['budget', 0], ['marketing', 0], ['checkout', 1], ['feature', 1], ['invoice', 1],
    ['croissant', 2], ['réunion', 2], ['github', 3], ['pastille', 3], ['bonjour', 4], ['hélène', 4],
    ['récapitulatif', 4], ['commande', 4], ['password', 5], ['instructions', 5], ['staging', 5],
    ['tickets', 6], ['departure', 6], ['customer', 7], ['payments', 7], ['pending', 7],
    ['médecin', 8], ['après', 8], ['quarterly', 9], ['report', 9], ['attached', 9],
    ['install', 10], ['typescript', 10], ['livraison', 11], ['république', 11], ['patience', 12],
    ['refund', 12], ['processed', 12], ['référence', 13], ['dossier', 13], ['location', 13],
    ['appartement', 13], ['docker', 14], ['database', 14], ['interview', 15], ['schedule', 15],
    ['frontend', 15], ['developer', 15], ['facture', 16], ['électricité', 16], ['novembre', 16],
    ['échéance', 16], ['décembre', 16], ['remember', 17], ['plants', 17], ['kubernetes', 18],
    ['deployment', 18], ['rollout', 18], ['restart', 18], ['recette', 19], ['quiche', 19],
    ['lorraine', 19], ['personnes', 19], ['flight', 20], ['confirmation', 20], ['barcelona', 20],
    ['conference', 20], ['élèves', 21], ['présenteront', 21], ['exposé', 21],
    ['signed', 22], ['agreement', 22], ['oublié', 23], ['cliquez', 23], ['réinitialiser', 23],
    ['weekly', 24], ['standup', 24], ['blockers', 24], ['priorities', 24], ['deadlines', 24],
    ['crème', 2], ['préparer', 25], ['présentation', 25], ['comité', 25], ['direction', 25],
    ['numéro', 26], ['téléphone', 26], ['secrétariat', 26], ['hôtel', 27], ['réservé', 27], ['genève', 27],
];

const strip = word => word.normalize('NFD').replace(/[̀-ͯ]/g, '');
const middle = word => Math.floor(word.length / 2);

/** Each kind of slip, as a function of the word meant; null when it does not apply to that word. */
export const SLIPS = {
    /** Two neighbouring letters swapped: "meetign". */
    swapped: word => {
        const at = middle(word) - 1;
        const swapped = word.slice(0, at) + word[at + 1] + word[at] + word.slice(at + 2);
        return swapped === word ? null : swapped;
    },
    /** A letter left out: "meeing". */
    missing: word => word.slice(0, middle(word)) + word.slice(middle(word) + 1),
    /** A letter typed twice: "meettting" is two slips; "meetting" is one. */
    doubled: word => word.slice(0, middle(word)) + word[middle(word)] + word.slice(middle(word)),
    /** The key next door struck instead: the letter after the middle one in the alphabet. */
    struck: word => {
        const at = middle(word);
        const next = word[at] === 'z' ? 'a' : String.fromCharCode(strip(word[at]).charCodeAt(0) + 1);
        return word.slice(0, at) + next + word.slice(at + 1);
    },
    /** The accents left out: "recapitulatif". */
    unaccented: word => strip(word) === word ? null : strip(word),
    /** An accent put where there is none: "méeting". */
    accented: word => {
        const at = word.search(/[aeiou]/);
        return at < 0 ? null : `${word.slice(0, at)}${{a: 'à', e: 'é', i: 'î', o: 'ô', u: 'ù'}[word[at]]}${word.slice(at + 1)}`;
    },
};

/** Every case of the corpus: the word typed, the slip, the copy it must find first. */
export function corpus() {
    return TARGETS.flatMap(([word, index]) => Object.entries(SLIPS).flatMap(([slip, make]) => {
        const typed = make(word);
        return typed && typed !== word ? [{typed, slip, word, index}] : [];
    }));
}
