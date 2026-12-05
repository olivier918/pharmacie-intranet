// LES ANNONCES DE LA PAGE D'ACCUEIL.
// node essais/accueil-annonces.js
//
// CE QUI SE JOUE. Une annonce qu'on oublie de retirer reste affichée jusqu'en
// mars, et l'équipe désapprend à lire le haut de l'accueil. Tout ce fichier
// garde donc une seule promesse : elle apparaît au bon moment, et elle s'en
// va toute seule.
//
// L'essai EXÉCUTE le vrai module contre un document de poche et une horloge
// qu'il déplace. Un compte à rebours ne se relit pas : il se fait voyager.
const fs = require('fs'), path = require('path');

let ok = 0, ko = 0;
const t = (n, c) => { c ? (ok++, console.log('  ✓ ' + n)) : (ko++, console.log('  ✗ ' + n)); };
console.log('\nLES ANNONCES DE L’ACCUEIL\n');

const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'ac-module.js'), 'utf8');

// ── Le document de poche ───────────────────────────────────────────────────
function elt(id) {
  return { id, innerHTML: '', textContent: '', style: {}, className: '',
           classList: { add(){}, remove(){}, contains(){ return false; } },
           appendChild(x){ return x; }, querySelector(){ return null; },
           closest(){ return null; }, scrollIntoView(){}, setAttribute(){} };
}
const ann = elt('ac-ann');

// On extrait du module ce dont on a besoin, et on l'exécute : les annonces
// sont déclarées DANS le fichier, et une copie ici divergerait au premier
// changement de date.
function bloc(debut, fin) {
  const a = src.indexOf(debut);
  if (a < 0) throw new Error('introuvable : ' + debut);
  const b = src.indexOf(fin, a);
  return src.slice(a, b);
}
const code = bloc('const AC_ANN_AVANT', '  // Calendrier LOCAL')
           + bloc('  function acJoursAvant(', '  function acRendEntete()');
const E = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

let HORLOGE = null;
const VraieDate = Date;
function voyager(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  HORLOGE = [+m[1], +m[2] - 1, +m[3]];
}
global.Date = function (...a) {
  if (a.length) return new VraieDate(...a);
  return new VraieDate(HORLOGE[0], HORLOGE[1], HORLOGE[2], 10, 30, 0);
};
global.Date.prototype = VraieDate.prototype;
global.Date.now = () => new global.Date().getTime();

const portee = { E, document: { getElementById: id => (id === 'ac-ann' ? ann : null) } };
const f = new Function('E', 'document', code
  + '\nreturn { AC_ANNONCES, acJoursAvant, acCompteARebours, acAnnoncesVives, acRendAnnonces, acDateLongue, acMaj };');
const M = f(portee.E, portee.document);

const vue = () => ann.innerHTML;
const rendre = (iso) => { voyager(iso); M.acRendAnnonces(); return vue(); };

// ── Le calcul des jours ────────────────────────────────────────────────────
console.log('Le compte à rebours compte des JOURS, pas des heures');
voyager('2026-12-05');
t('quatre jours avant le 9, il reste quatre jours', M.acJoursAvant('2026-12-09') === 4);
t('le jour même, il reste zéro', (voyager('2026-12-09'), M.acJoursAvant('2026-12-09')) === 0);
t('le lendemain, il est négatif', (voyager('2026-12-10'), M.acJoursAvant('2026-12-09')) === -1);
// LE PASSAGE À L'HEURE D'HIVER fait des journées de 25 heures : une division
// sans arrondi rend 30,96 jours et le compte à rebours saute un jour.
voyager('2026-10-01');
t('UNE JOURNÉE DE 25 HEURES NE DÉCALE RIEN', M.acJoursAvant('2026-11-01') === 31);
t('une date illisible ne jette pas, elle rend null', M.acJoursAvant('la semaine prochaine') === null);

console.log('\nLes mots du compte à rebours');
t('au-delà d’un jour, on compte', M.acCompteARebours(4) === 'Dans 4 jours');
t('la veille, on dit demain', M.acCompteARebours(1) === 'Demain');
t('LE JOUR J SE DIT, il ne se compte pas', M.acCompteARebours(0) === 'C’est aujourd’hui');
t('après, on compte depuis', M.acCompteARebours(-1) === 'Depuis 1 jour');
t('... au pluriel quand il faut', M.acCompteARebours(-3) === 'Depuis 3 jours');

// ── Ce que l'équipe voit, jour après jour ─────────────────────────────────
console.log('\nwinPrescription, mercredi 9 décembre');
let v = rendre('2026-12-05');
t('elle est là quatre jours avant', /winPrescription/.test(v) && /Dans 4 jours/.test(v));
t('... avec son GIF', /annonce-winprescription\.gif/.test(v));
t('... et la date en toutes lettres', /Mercredi 9 décembre/.test(v));
// « text-transform: capitalize » donnait « Mercredi 9 Decembre ». En francais,
// le mois ne prend pas de majuscule, et le jour n'en prend qu'en debut de ligne.
t('... AVEC UNE SEULE MAJUSCULE : le mois n’en prend pas',
  !/Décembre/.test(v) && !/Vendredi 18 D/.test(v));
t('ON N’Y LIT AUCUNE CONSIGNE — c’est une annonce, pas une alerte',
  !/doit|obligatoire|merci de/i.test(v));
v = rendre('2026-12-08');
t('la veille, elle dit demain', /Demain/.test(v));
v = rendre('2026-12-09');
t('LE JOUR J, elle le dit', /C’est aujourd’hui/.test(v));
t('... et le texte n’a pas encore changé', /Rien à installer/.test(v));
v = rendre('2026-12-10');
t('le lendemain, le texte change pour celui d’après',
  /On y est/.test(v) && !/Rien à installer/.test(v));
t('... et la carte s’efface doucement', /ac-anx[^"]*passe/.test(v));
v = rendre('2026-12-12');
t('trois jours après, elle est encore là', /winPrescription/.test(v));
v = rendre('2026-12-13');
t('LE QUATRIÈME JOUR, ELLE A DISPARU TOUTE SEULE', !/winPrescription/.test(v));

console.log('\nLe déjeuner de Noël, vendredi 18 décembre');
v = rendre('2026-12-05');
t('elle est annoncée bien à l’avance', /Déjeuner de Noël/.test(v) && /Dans 13 jours/.test(v));
t('... avec son GIF', /annonce-noel\.gif/.test(v));
t('... et le Secret Santa est expliqué, pas supposé connu',
  /tire un collègue au sort/.test(v));
t('... la date en toutes lettres', /Vendredi 18 décembre/.test(v));
v = rendre('2026-12-18');
t('le jour même, elle y est encore', /Déjeuner de Noël/.test(v) && /C’est aujourd’hui/.test(v));
v = rendre('2026-12-19');
t('LE LENDEMAIN D’UN DÉJEUNER, PLUS RIEN — il a eu lieu', !/Déjeuner de Noël/.test(v));

console.log('\nL’ordre, et le silence');
v = rendre('2026-12-05');
t('LE PLUS PROCHE PASSE DEVANT', v.indexOf('winPrescription') < v.indexOf('Déjeuner de Noël'));
v = rendre('2026-11-01');
t('un mois avant, l’accueil ne dit rien', v === '');
v = rendre('2027-03-01');
t('EN MARS, L’ACCUEIL EST PROPRE — rien n’est resté accroché', v === '');
t('... et le bloc est vide, pas absent', ann.innerHTML === '');

// ── Le câblage ─────────────────────────────────────────────────────────────
console.log('\nLe câblage dans l’accueil');
t('le bloc existe dans le squelette', /<div class="ac-ann" id="ac-ann"><\/div>/.test(src));
t('ET IL EST RENDU À CHAQUE AFFICHAGE', /acRendEntete\(\);\s*\n\s*acRendAnnonces\(\);/.test(src));
t('les deux GIF sont bien dans le dépôt', ['annonce-winprescription.gif', 'annonce-noel.gif']
  .every(g => fs.existsSync(path.join(__dirname, '..', 'public', g))));
// Un GIF de 3 Mo sur la page d'accueil, c'est l'accueil qui met trois
// secondes a s'afficher sur le poste du comptoir.
t('... et ils restent légers', ['annonce-winprescription.gif', 'annonce-noel.gif']
  .every(g => fs.statSync(path.join(__dirname, '..', 'public', g)).size < 400 * 1024));
t('le texte d’une annonce est échappé, comme partout ailleurs',
  /acRendAnnonces[\s\S]{0,1400}E\(a\.titre\)/.test(src));

console.log('\n' + ok + ' vérifications, ' + ko + ' échec(s)\n');
process.exit(ko ? 1 : 0);
