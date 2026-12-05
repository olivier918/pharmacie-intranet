// L'ACCUEIL SANS CARROUSEL — anniversaires et publications en bandeaux.
// node essais/accueil-anniversaires.js
//
// CE QUI SE JOUE. Un anniversaire annoncé au mauvais jour (fuseau, passage
// d'année), un bandeau qui reste trois semaines après la date, un nom de
// collaborateur qui sort de son échappement, ou un bouton qui appelle une
// fonction disparue avec le carrousel. Le vrai module est exécuté contre un
// document de poche et une horloge qu'on déplace.
const fs = require('fs'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'ac-module.js'), 'utf8');

let ok = 0, ko = 0;
const t = (n, c) => { c ? (ok++, console.log('  ✓ ' + n)) : (ko++, console.log('  ✗ ' + n)); };
const bloc = (a, b) => { const d = src.indexOf(a); const f = src.indexOf(b, d); if (d < 0 || f < 0) throw new Error('introuvable : ' + a); return src.slice(d, f); };

const VraieDate = Date;
let H = [2026, 11, 5];
global.Date = function (...a) { return a.length ? new VraieDate(...a) : new VraieDate(H[0], H[1], H[2], 10, 30); };
global.Date.prototype = VraieDate.prototype;
global.Date.now = () => new global.Date().getTime();
const voyager = iso => { const m = iso.split('-'); H = [+m[0], +m[1] - 1, +m[2]]; };

const el = {};
const doc = { getElementById: id => (el[id] || (el[id] = { innerHTML: '', textContent: '' })) };
const S = {
  staff: [
    { id: 1, prenom: 'Léa', nom: 'AUJOURD', anniv: '12-05' },
    { id: 2, prenom: 'Paul', nom: 'BIENTOT', anniv: '12-12' },
    { id: 3, prenom: 'Zoé', nom: 'LOIN', anniv: '12-28' },
    { id: 4, prenom: 'Max', nom: 'HIER', anniv: '12-04' },
    { id: 5, prenom: 'Ana', nom: 'PASSEE', anniv: '11-25' },
    { id: 7, prenom: 'Pia', nom: 'DEBUTMOIS', anniv: '12-01' },
    { id: 6, prenom: 'Jo <b>', nom: '"X"', anniv: '01-02' }
  ],
  moments: [{ id: 50, type: 'moment', titre: 'Galette <img>', texte: 'Ce midi', auteur: 1, auteurNom: 'Léa', ts: new VraieDate(2026, 11, 4).getTime(), likes: [] }]
};
const E = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const code = 'const AC_MOMENT_MAX = 12;\n'
  + bloc('  const pad = n =>', '  // Depuis combien de temps.')
  + bloc('  function acJoursAvant(', '  function acAnnoncesVives()')
  + bloc('  const AC_JOURS =', '  function acRendAnnonces()')
  + bloc('  function acVivants()', '  window.acAimer = function');
const M = new Function('E', 'document', 'acStaff', 'acMoments', 'acUser', 'acAdmin', 'acNom', 'acUrlImage', code
  + '\nreturn { acCartesAnniv, acRendMoments };')(
  E, doc, () => S.staff, () => S.moments, () => ({ id: 1 }), () => false, () => '?', m => (m && m.imgId ? '/img/' + m.imgId : null));

console.log('\nL’ACCUEIL EN BANDEAUX\n');

console.log('Plus de carrousel');
t('ni piste qui défile, ni points, ni acGlisser', !/ac-mom-piste|ac-dots|acGlisser|scroll-snap/.test(src));
t('pas de pile d’anniversaires à part au-dessus : tout est dans « Quoi de neuf ? »', !/id="ac-anniv"/.test(src));

console.log('\nLes anniversaires, le 5 décembre');
voyager('2026-12-05');
M.acRendMoments();
const a = el['ac-mom-fil'].innerHTML;
const ordre = M.acCartesAnniv(new Date()).map(x => x.staff.nom).join(',');
t('aujourd’hui d’abord, puis les prochains, puis ceux déjà passés ce mois-ci', ordre === 'AUJOURD,BIENTOT,LOIN,HIER,DEBUTMOIS');
t('au format des annonces : bandeau rose', (a.match(/class="ac-anx rose anniv/g) || []).length === 5);
t('« C’est aujourd’hui », « Dans 7 jours », « Hier »', /Anniversaire · C’est aujourd’hui/.test(a) && /Dans 7 jours/.test(a) && /Anniversaire · Hier/.test(a));
t('le jour en toutes lettres', /Samedi 5 décembre/.test(a) && /Samedi 12 décembre/.test(a));
t('TOUT LE MOIS EN COURS : le 1er décembre est encore là le 5 (« Il y a 4 jours »)', /DEBUTMOIS/.test(a) && /Il y a 4 jours/.test(a));
t('... et le 28 décembre aussi, même à 23 jours', /LOIN/.test(a));
t('le mois d’avant ne revient pas (25 novembre)', !/PASSEE/.test(a));
voyager('2026-11-30');
t('LE 30 NOVEMBRE, celui du 1er décembre est déjà annoncé', M.acCartesAnniv(new Date()).some(x => x.staff.nom === 'DEBUTMOIS' && x.j === 1));
voyager('2026-12-05');

console.log('\nLe passage d’année');
voyager('2026-12-28');
const fin = M.acCartesAnniv(new Date());
const jo = fin.find(x => x.staff.id === 6);
t('le 28 décembre, celui du 2 janvier est annoncé « Dans 5 jours »', jo && jo.j === 5);
t('SA CLÉ PORTE L’ANNÉE DE L’ANNIVERSAIRE (2027), pas celle du jour', jo && jo.cle === '6-2027-01-02');
voyager('2027-01-02');
t('et le 2 janvier, c’est la même clé : l’image posée la veille reste', M.acCartesAnniv(new Date()).find(x => x.staff.id === 6).cle === '6-2027-01-02');
M.acRendMoments();
const b = el['ac-mom-fil'].innerHTML;
t('un prénom piégé est échappé', /Jo &lt;b&gt; &quot;X&quot;/.test(b) && !/Jo <b>/.test(b));

console.log('\nLes publications');
voyager('2026-12-05');
M.acRendMoments();
const p = el['ac-mom-fil'].innerHTML;
t('en bandeau elles aussi', /class="ac-anx sauge"/.test(p) && /Galette &lt;img&gt;/.test(p));
t('l’auteur peut modifier et retirer, chacun peut aimer', /acFormMoment\(50\)/.test(p) && /acRetirerMoment\(50\)/.test(p) && /acAimer\(50\)/.test(p));
t('DANS LE FIL : l’anniversaire du jour, puis la publication, puis les autres anniversaires',
  p.indexOf('AUJOURD') < p.indexOf('Galette') && p.indexOf('Galette') < p.indexOf('BIENTOT') && p.indexOf('BIENTOT') < p.indexOf('HIER') && p.indexOf('HIER') < p.indexOf('DEBUTMOIS'));
t('le compteur compte tout le fil (5 anniversaires + 1 publication)', el['ac-mom-n'].textContent === 6);

console.log('\nLe câblage');
const noms = new Set(); for (const m of (a + p).matchAll(/onclick="([a-zA-Z_]\w*)\(/g)) noms.add(m[1]);
const absents = [...noms].filter(n => !new RegExp('window\\.' + n + '\\s*=').test(src));
t('CHAQUE BOUTON APPELLE UNE FONCTION QUI EXISTE' + (absents.length ? ' — manque : ' + absents.join(', ') : ''), absents.length === 0 && noms.size >= 4);

console.log('\n' + ok + ' vérifications, ' + ko + ' échec(s)\n');
process.exit(ko ? 1 : 0);
