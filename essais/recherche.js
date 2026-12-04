// UNE SEULE FAÇON DE CHERCHER — et les champs qu'on ne perd plus en tapant.
// node essais/recherche.js
//
// CE QUI SE JOUE. Vingt-cinq recherches comparaient le nom tel quel : on ne
// retrouvait pas « Hélène » en tapant « Helene », ni MARTIN Jean en tapant
// « Jean Martin », et une fiche sans prénom devenait « undefined ». Les
// fonctions sont extraites de la page elle-même : jamais une copie.
const fs = require('fs'), path = require('path'), vm = require('vm');
const racine = path.join(__dirname, '..');
const lire = f => fs.readFileSync(path.join(racine, f), 'utf8');
const ix = lire('public/index.html');

let ok = 0, ko = 0;
const t = (n, c) => { c ? (ok++, console.log('  ✓ ' + n)) : (ko++, console.log('  ✗ ' + n)); };
const bloc = (debut, fin) => { const d = ix.indexOf(debut); const f = ix.indexOf(fin, d); if (d < 0 || f < 0) throw new Error('introuvable : ' + debut); return ix.slice(d, f); };

const ctx = { window: {}, String, Array };
vm.createContext(ctx);
vm.runInContext(bloc('function rechPlat(', 'window.rechPlat=rechPlat'), ctx);
const R = (q, ...c) => ctx.rechCorrespond(q, ...c);

console.log('\nLa recherche commune\n');
t('« Helene » trouve « Hélène »', R('Helene', 'DURAND', 'Hélène'));
t('« francois » trouve « FRANÇOIS »', R('francois', 'FRANÇOIS', 'Paul'));
t('PRÉNOM PUIS NOM : « Jean Martin » trouve MARTIN Jean', R('Jean Martin', 'MARTIN', 'Jean'));
t('nom puis prénom aussi', R('martin jean', 'MARTIN', 'Jean'));
t('un début de mot suffit', R('mar je', 'MARTIN', 'Jean'));
t('chaque mot doit figurer : « Jean Dupont » ne trouve pas MARTIN Jean', !R('Jean Dupont', 'MARTIN', 'Jean'));
t('l’apostrophe ne compte pas : « dangelo » trouve D’ANGELO', R('dangelo', 'D’ANGELO', 'Marc') || R("d angelo", 'D’ANGELO', 'Marc'));
t('le tiret non plus : « marie claire » trouve Marie-Claire', R('marie claire', 'X', 'Marie-Claire'));
t('UN PRÉNOM ABSENT N’EST PAS « undefined »', !R('und', 'MARTIN', undefined) && !R('null', 'MARTIN', null));
t('LE TÉLÉPHONE SE TROUVE QUELLE QUE SOIT SA PRÉSENTATION', R('06 12 34', 'X', 'Y', '0612345678'));
t('... et dans l’autre sens', R('0612', 'X', 'Y', '06.12.34.56.78'));
t('une saisie vide ne filtre rien', R('', 'X') && R('   ', 'X'));

console.log('\nAucune recherche n’est restée à l’ancienne');
const fichiers = ['public/index.html'].concat(fs.readdirSync(path.join(racine, 'public'))
  .filter(f => /-module\.js$/.test(f) && f !== 'kb-module.js').map(f => 'public/' + f));
const restes = [];
for (const f of fichiers) {
  lire(f).split('\n').forEach((l, i) => {
    if (/\.toLowerCase\(\)\.(includes|indexOf)\(q\)/.test(l)) restes.push(f + ':' + (i + 1));
  });
}
t('PLUS AUCUN `.toLowerCase().includes(q)`' + (restes.length ? ' — reste : ' + restes.join(', ') : ''), restes.length === 0);
const usages = fichiers.reduce((n, f) => n + (lire(f).match(/rechCorrespond\(q/g) || []).length, 0);
t('la recherche commune est employée partout (' + usages + ' endroits)', usages >= 30);

console.log('\nLes suggestions');
t('deux lettres avant de proposer, partout',
  /if\(q\.length<2\)\{drop\.style\.display='none';return\}[^]*function acNouveau/.test(ix)
  && /q\.length < 2\) \{ drop\.style\.display = 'none'/.test(lire('public/rn-module.js')));
t('une seule règle de fermeture : le second gestionnaire, qui fermait la liste au clic dans son propre champ, a disparu',
  !/Close autocomplete on outside click/.test(ix));
t('cliquer dans le champ d’un médecin ne ferme pas sa liste', /acPatient\|acMedecin\|pSearch/.test(ix));
t('la liste « patient existant » des livraisons se ferme comme les autres', /\.ac-drop,\.rn-drop,#ps-sugg/.test(ix));
const od = lire('public/od-module.js');
t('« Demander un document » : le champ et sa liste seuls dans leur bloc (clavier)',
  /'<div class="od-d-zone">'[^]*id="od-d-q"[^]*id="od-d-liste"><\/div>'\n\s*\+\s*'<\/div>'/.test(od));
const pf = lire('public/pf-module.js');
t('PERFADOM : la liste est dans la case du nom, positionnée sous lui',
  /style="position:relative"/.test(pf) && /null, null, '<div class="ac-drop" id="pf-ac"/.test(pf));

// ── Le champ qu'on ne perd plus en tapant (piège n°9) ──────────────────────
console.log('\nLe champ de recherche reconstruit garde la saisie');
{
  const dom = {};
  let actif = null;
  const champ = (id, v) => ({ id, value: v, selectionStart: v.length, selectionEnd: v.length, focus() { actif = this; }, setSelectionRange(a, b) { this.selectionStart = a; this.selectionEnd = b; } });
  const c2 = { document: { get activeElement() { return actif; }, getElementById: id => dom[id] || null }, window: {} };
  vm.createContext(c2);
  vm.runInContext(bloc('function garderSaisie(', 'window.garderSaisie=garderSaisie;'), c2);
  dom['md-q'] = champ('md-q', 'Dr Ma'); actif = dom['md-q']; dom['md-q'].selectionStart = 3; dom['md-q'].selectionEnd = 3;
  // Le redessin remplace le champ par un neuf, à la valeur réécrite en minuscules.
  c2.garderSaisie('md-q', () => { dom['md-q'] = champ('md-q', 'dr ma'); actif = null; });
  t('le champ neuf a la main', actif === dom['md-q']);
  t('LE TEXTE TAPÉ EST RENDU TEL QUEL (majuscule et espace compris)', dom['md-q'].value === 'Dr Ma');
  t('le curseur revient où il était', dom['md-q'].selectionStart === 3);
  let redessine = 0; actif = null;
  c2.garderSaisie('md-q', () => { redessine++; });
  t('sans saisie en cours, on redessine sans rien toucher', redessine === 1 && actif === null);
  t('Médecins et Laboratoires passent par là',
    /garderSaisie\('md-q', mdRendre\)/.test(lire('public/md-module.js'))
    && /garderSaisie\('lb-q'/.test(lire('public/lb-module.js')));
}

console.log('\n' + ok + ' vérifications, ' + ko + ' échec(s)\n');
process.exit(ko ? 1 : 0);
