// LOCATIONS EN CARTES — la même liste, au doigt.
// node essais/locations-cartes.js
//
// CE QUI SE JOUE. Une seconde présentation des mêmes dossiers : si la carte
// oubliait une action, échappait mal un nom ou passait un texte à un
// gestionnaire, la tablette du comptoir deviendrait l'écran où l'on ne peut
// pas faire ce qu'on fait au bureau. La fonction est extraite de la page et
// exécutée ; ses gestionnaires sont confrontés aux fonctions qui existent.
const fs = require('fs'), path = require('path'), vm = require('vm');
const ix = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');

let ok = 0, ko = 0;
const t = (n, c) => { c ? (ok++, console.log('  ✓ ' + n)) : (ko++, console.log('  ✗ ' + n)); };
const entre = (a, b) => { const d = ix.indexOf(a); const f = ix.indexOf(b, d); if (d < 0 || f < 0) throw new Error('introuvable : ' + a); return ix.slice(d, f); };

const stockage = {};
const ctx = {
  console, Date, String, Array, Object,
  localStorage: { getItem: k => stockage[k] || null, setItem: (k, v) => { stockage[k] = String(v); } },
  document: { getElementById: () => null },
  ico: n => '[' + n + ']',
  hEsc: s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
  locAlert: l => (l.retard ? { kind: 'late', color: '#c00', bg: 'background:#fee', label: 'En retard de 3 j' } : null),
  aUnScan: () => false, locTel: l => l.tel || '', locTypeLabel: t => ({ lit: 'Lit médicalisé' }[t] || t),
  locOptsStr: () => '—', locDateFin: () => '01/01/2027', locStatColor: () => 'background:#eee',
  locActif: l => l.status !== 'retourné' && l.status !== 'clôturée',
  locCautionMontant: () => 200, LOC_STATUSES: ['nouveau', 'en cours', 'retourné', 'clôturée'],
  renderLocs() { ctx.rendus = (ctx.rendus || 0) + 1; }
};
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(entre('function locCautionEtat(l){', '\n}') + '\n}', ctx);
vm.runInContext(entre('function locCautionMode(l){', '\n}') + '\n}', ctx);
vm.runInContext(entre('const CAUTION_MODE_LBL=', ';') + ';'.replace('const ', 'var '), ctx);
vm.runInContext(entre('let locVue=', 'function renderLocs(){').replace('let locVue', 'var locVue'), ctx);

console.log('\nLOCATIONS EN CARTES\n');

console.log('La carte');
const piege = { id: 42, nom: 'D\'ANGELO <b>', prenom: '"Lou"', tel: '06 12 34 56 78', prescripteur: 'Dr <i>X</i>',
  type: 'lit', num: 'LM-1', status: 'en cours', dateDebut: '2026-12-01', cautionEtat: 'attente', caution: true };
const h = ctx.locCarteHtml(piege);
t('UN NOM PIÉGÉ EST ÉCHAPPÉ — ni balise ni guillemet ne sortent',
  h.indexOf('<b>') === h.indexOf('<b>D&#39;ANGELO &lt;b&gt;</b>') && !/"Lou"/.test(h) && !/<i>X<\/i>/.test(h));
t('les gestionnaires ne reçoivent que l’identifiant', !/onclick="[a-zA-Z]+\('/.test(h) && /onclick="editLoc\(42\)"/.test(h));
t('CAUTION EN ATTENTE : un bouton qui la valide', /<button type="button" class="loc-c-caution attente" onclick="locCautionRecue\(42\)"/.test(h));
t('un dossier actif offre Renouveler et Retour', /openRenouvellement\(42\)/.test(h) && /openRetour\(42\)/.test(h));
t('... le contrat, les ordonnances, les commentaires, la modification et la suppression',
  ['genContratId', 'openLocOrdos', 'openLocComments', 'editLoc', 'deleteLoc'].every(f => h.indexOf(f + '(42)') > 0));
t('le statut se change depuis la carte, comme dans la liste', /onchange="updLocStatus\(42,this\.value\)"/.test(h) && /<option selected>en cours<\/option>/.test(h));
const recue = ctx.locCarteHtml(Object.assign({}, piege, { cautionEtat: 'oui', cautionMode: 'cb' }));
t('caution reçue : le moyen est dit', /reçue · préautorisation bancaire/.test(recue) && !/locCautionRecue/.test(recue));
t('sans caution : rien à valider', /Sans caution/.test(ctx.locCarteHtml(Object.assign({}, piege, { cautionEtat: 'non', caution: false }))));
const rendu = ctx.locCarteHtml(Object.assign({}, piege, { status: 'retourné' }));
t('un dossier retourné se clôture, et ne propose plus ni renouvellement ni retour',
  /cloturerLoc\(42\)/.test(rendu) && !/openRetour/.test(rendu) && !/openRenouvellement/.test(rendu));
t('un dossier en retard se voit', /class="loc-carte en-retard"/.test(ctx.locCarteHtml(Object.assign({}, piege, { retard: true }))));

console.log('\nLe câblage');
const noms = new Set(); for (const m of h.matchAll(/on(?:click|change)="([a-zA-Z_]\w*)\(/g)) noms.add(m[1]);
noms.add('locChoisirVue');
const absents = [...noms].filter(n => !new RegExp('(function ' + n + '\\(|window\\.' + n + '\\s*=)').test(ix)
  && !fs.readdirSync(path.join(__dirname, '..', 'public')).some(f => /\.js$/.test(f)
     && new RegExp('window\\.' + n + '\\s*=').test(fs.readFileSync(path.join(__dirname, '..', 'public', f), 'utf8'))));
t('CHAQUE GESTIONNAIRE DE LA CARTE EXISTE' + (absents.length ? ' — manque : ' + absents.join(', ') : ''), absents.length === 0);
t('la bascule est dans la page', /id="loc-vue-cartes" onclick="locChoisirVue\('cartes'\)"/.test(ix) && /id="loc-vue-liste"/.test(ix));
t('renderLocs aiguille vers les cartes avant de construire le tableau',
  ix.indexOf("if(locVue==='cartes'){", ix.indexOf('function renderLocs(){')) < ix.indexOf('hote.innerHTML=`<table>'));

console.log('\nLe choix est retenu par poste');
t('par défaut, des cartes', ctx.locVue === 'cartes');
ctx.locChoisirVue('liste');
t('choisir la liste la retient et redessine', ctx.locVue === 'liste' && stockage['pilot.locVue'] === 'liste' && ctx.rendus === 1);
ctx.locChoisirVue('n’importe quoi');
t('une valeur inconnue est ignorée', ctx.locVue === 'liste' && ctx.rendus === 1);
const c2 = { localStorage: { getItem() { throw new Error('bloqué'); }, setItem() { throw new Error('bloqué'); } }, renderLocs() {}, window: {} };
vm.createContext(c2);
vm.runInContext(entre('let locVue=', 'window.locChoisirVue').replace('let locVue', 'var locVue'), c2);
t('sans stockage (navigation privée), on retombe sur les cartes sans erreur', c2.locVue === 'cartes');

console.log('\nLe tri des cartes');
{
  const c3 = { String, Object, renderLocs() { c3.rendus = (c3.rendus || 0) + 1; }, locTypeLabel: t => t, window: {} };
  c3.window = c3;
  vm.createContext(c3);
  vm.runInContext(entre('let locSort=', '// ── Filtre par type').replace('let locSort', 'var locSort'), c3);
  vm.runInContext(entre('window.locTrierCartes=', 'function locCarteHtml(l){'), c3);
  const L = [
    { nom: 'MARTIN', prenom: 'Jean', dateDebut: '2026-11-02' },
    { nom: 'ÉLIE', prenom: 'Anne', dateDebut: '2026-12-01' },
    { nom: 'durand', prenom: 'Marie', dateDebut: '2026-10-15' }
  ];
  const ordre = () => L.slice().sort(c3.locCompare).map(l => l.nom).join(',');
  t('par défaut : la location la plus récente d’abord', ordre() === 'ÉLIE,MARTIN,durand');
  c3.locTrierCartes('patient');
  t('PAR NOM : ordre alphabétique, accents et casse compris (Durand, Élie, Martin)', ordre() === 'durand,ÉLIE,MARTIN');
  t('... le bouton le dit', /class="on" aria-pressed="true" onclick="locTrierCartes\('patient'\)">Nom \(A → Z\)/.test(c3.locTriCartesHtml()));
  c3.locTrierCartes('patient');
  t('le retoucher retourne l’ordre (Z → A)', ordre() === 'MARTIN,ÉLIE,durand' && /Nom \(Z → A\)/.test(c3.locTriCartesHtml()));
  c3.locTrierCartes('debut');
  t('PAR DATE DE LOCATION : récentes d’abord', ordre() === 'ÉLIE,MARTIN,durand' && /\(récentes d’abord\)/.test(c3.locTriCartesHtml()));
  c3.locTrierCartes('debut');
  t('... puis anciennes d’abord', ordre() === 'durand,MARTIN,ÉLIE');
  c3.locTrierCartes('nimporte');
  t('une colonne inconnue est ignorée', ordre() === 'durand,MARTIN,ÉLIE' && c3.rendus === 4);
  t('les cartes affichent le choix de tri au-dessus d’elles', /hote\.innerHTML=locTriCartesHtml\(\)\+/.test(ix));
}

console.log('\n' + ok + ' vérifications, ' + ko + ' échec(s)\n');
process.exit(ko ? 1 : 0);
