// FICHES CONSEILS — chaque fiche annoncée existe.
// node essais/fiches-conseils.js
//
// CE QUI SE JOUE. Une vignette dont le PDF manque ne se voit qu'au clic, devant
// le patient : une page blanche ou une erreur. La liste est extraite du module
// lui-même et confrontée aux fichiers du dépôt.
const fs = require('fs'), path = require('path'), vm = require('vm');
const racine = path.join(__dirname, '..');
const src = fs.readFileSync(path.join(racine, 'public', 'fc-module.js'), 'utf8');

let ok = 0, ko = 0;
const t = (n, c) => { c ? (ok++, console.log('  ✓ ' + n)) : (ko++, console.log('  ✗ ' + n)); };

const d = src.indexOf('const FC_THEMES = ['), f = src.indexOf('];', d);
const ctx = {}; vm.createContext(ctx);
vm.runInContext(src.slice(d, f + 2).replace('const FC_THEMES', 'var FC_THEMES'), ctx);
const T = ctx.FC_THEMES;
const tons = (src.match(/const FC_TONES = \{([^}]*)\}/) || [])[1] || '';

console.log('\nFICHES CONSEILS\n');
const fichiers = [];
T.forEach(th => { if (th.serie) fichiers.push(th.serie); th.fiches.forEach(fi => fichiers.push(fi.file)); });
const manquants = fichiers.filter(p => !fs.existsSync(path.join(racine, 'public', p)));
t(T.length + ' thématiques, ' + fichiers.length + ' PDF : TOUS PRÉSENTS' + (manquants.length ? ' — manque : ' + manquants.join(', ') : ''), manquants.length === 0);
const pasPdf = fichiers.filter(p => {
  try { return fs.readFileSync(path.join(racine, 'public', p)).slice(0, 5).toString() !== '%PDF-'; } catch (e) { return true; }
});
t('chacun est bien un PDF' + (pasPdf.length ? ' — non : ' + pasPdf.join(', ') : ''), pasPdf.length === 0);
const ids = T.map(th => th.id);
t('identifiants de thématique uniques', new Set(ids).size === ids.length);
t('chaque fiche a un titre et une couleur connue',
  T.every(th => th.fiches.every(fi => fi.titre && new RegExp('\\b' + fi.tone + ':').test(tons))));
t('les nouvelles thématiques sont là',
  ['varicelle', 'poux', 'gale', 'animaux', 'denutrition', 'tension'].every(i => ids.includes(i)));
const gale = T.find(th => th.id === 'gale');
t('la gale a ses trois fiches : comprimés, crème, linge et entourage', gale && gale.fiches.length === 3 && gale.serie);
const tension = T.find(th => th.id === 'tension');
t('l’automesure tensionnelle a sa fiche ET son relevé', tension && tension.fiches.length === 2 && /Relevé|relevé/.test(tension.fiches[1].titre));

// Le format annoncé est celui du PDF : on lit sa page (MediaBox, en points).
const formatDe = (p) => {
  const m = /\/MediaBox\s*\[\s*[\d.]+\s+[\d.]+\s+([\d.]+)\s+([\d.]+)/.exec(fs.readFileSync(path.join(racine, 'public', p), 'latin1'));
  if (!m) return '?';
  const l = Math.min(+m[1], +m[2]);
  return Math.abs(l - 420) < 5 ? 'A5' : Math.abs(l - 595) < 5 ? 'A4' : '?';
};
const faux = [];
T.forEach(th => th.fiches.forEach(fi => { if (formatDe(fi.file) !== (fi.format || 'A4')) faux.push(fi.file + ' (annoncé ' + (fi.format || 'A4') + ', réel ' + formatDe(fi.file) + ')'); }));
t('LE FORMAT AFFICHÉ EST CELUI DU PDF' + (faux.length ? ' — faux : ' + faux.join(', ') : ''), faux.length === 0);

console.log('\n' + ok + ' vérifications, ' + ko + ' échec(s)\n');
process.exit(ko ? 1 : 0);
