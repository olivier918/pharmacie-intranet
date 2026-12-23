// L'ÉVÉNEMENT PONCTUEL : LA DATE PROPOSÉE ET LES FICHIERS JOINTS.
// node essais/renouvellements-ponctuel.js
//
// Le module entier est exécuté contre un document de poche. Ce qui se garde :
//   • un ponctuel se propose à AUJOURD'HUI, sans jamais écraser une date choisie ;
//   • un fichier joint survit à « Fait » : il suit la fiche aux archives ;
//   • un envoi lent ne pose pas le fichier d'un patient sur la fiche d'un autre.
const fs = require('fs'), path = require('path');
const pub = f => fs.readFileSync(path.join(__dirname, '..', 'public', f), 'utf8');
const rn = pub('rn-module.js'), ix = pub('index.html');

let ok = 0, ko = 0;
const t = (n, c) => { c === true ? (ok++, console.log('  ✓ ' + n)) : (ko++, console.log('  ✗ ' + n)); };

const champs = {}, radios = { 'rn-type-r': 'renouv', 'rn-nature-r': 'bpm' };
const champ = id => champs[id] || (champs[id] = { id, value: '', checked: false, innerHTML: '', textContent: '',
  style: {}, classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
  focus() {}, setAttribute() {}, appendChild() {}, insertAdjacentElement() {}, addEventListener() {},
  closest() { return champ(id + '-bloc'); } });
global.window = global;
global.document = {
  readyState: 'complete', head: champ('head'), body: champ('body'),
  getElementById: champ, addEventListener() {}, createElement: () => champ('neuf' + Math.random()),
  querySelector: q => { const m = q.match(/name="([^"]+)"\]:checked/); return m ? { value: radios[m[1]] } : null; },
  // Le formulaire recoche lui-même la carte voulue : on suit ce qu'il coche.
  querySelectorAll: q => /rn-type-r/.test(q) ? ['renouv', 'ponctuel'].map(v => ({ value: v,
    set checked(c) { if (c) radios['rn-type-r'] = v; } })) : []
};
global.location = { origin: '' };
global.setTimeout = () => 0; global.setInterval = () => 0;
let alerte = ''; global.alert = m => { alerte = m; };
global.renouvellements = []; global.renouvArchives = []; global.patients = []; global.deliveries = [];
global.currentUser = { id: 'OF', prenom: 'O', nom: 'F', col: '#000' };
global.rechCorrespond = () => true; global.schedSave = () => {};

const prendre = n => { const d = ix.indexOf('function ' + n + '('); return ix.slice(d, ix.indexOf('\n}', d) + 2); };
(0, eval)(ix.slice(ix.indexOf('const D_PJ_LBL = {'), ix.indexOf('let dPJ = [];')).replace(/^const /gm, 'var ')
  + prendre('dPjMime') + '\n' + prendre('dPjLireBase64'));
global.FileReader = function () {
  this.readAsDataURL = f => { this.result = 'data:' + f.type + ';base64,eA=='; Promise.resolve().then(() => this.onload()); };
};
let envois = [], reponse = () => ({ ok: true, id: 'a'.repeat(32) });
global.fetch = async (u, o) => { envois.push({ u, b: JSON.parse(o.body) }); const j = await reponse();
  return { ok: !!j.ok, status: j.ok ? 200 : 500, json: async () => j }; };
(0, eval)(rn);

const iso = n => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + n);
  const p = x => String(x).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); };
const type = v => { radios['rn-type-r'] = v; rnFormType(); };
const remplir = nom => { champ('rn-nom').value = nom; champ('rn-prenom').value = 'Test';
  champ('rn-dob').value = '1940-01-01'; champ('rn-lib').value = 'à faire'; };
const pdf = nom => ({ name: nom, type: 'application/pdf', size: 1000 });

(async () => {
  console.log('\nLa date proposée');
  rnOpenForm();
  t('un renouvellement se propose à 28 jours', champ('rn-date').value === iso(28));
  type('ponctuel');
  t('UN ÉVÉNEMENT PONCTUEL SE PROPOSE À AUJOURD’HUI', champ('rn-date').value === iso(0));
  type('renouv');
  t('... et revenir au renouvellement rend les 28 jours', champ('rn-date').value === iso(28));
  champ('rn-date').value = '2031-05-04'; type('ponctuel');
  t('UNE DATE CHOISIE N’EST PAS ÉCRASÉE', champ('rn-date').value === '2031-05-04');
  rnOpenForm();
  t('un nouveau formulaire repart sur la proposition', champ('rn-date').value === iso(28));
  renouvellements.push({ id: 7, nom: 'A', prenom: 'B', lib: 'x', date: iso(28), cycle: 28 });
  rnOpenForm(7); type('ponctuel');
  t('UNE FICHE EXISTANTE GARDE SA DATE, même changée de nature', champ('rn-date').value === iso(28));
  renouvellements.length = 0;

  console.log('\nLes fichiers joints');
  rnOpenForm(); type('ponctuel'); remplir('DUPONT');
  await rnPjAjouter({ files: [pdf('ordo "été".pdf')] });
  t('le fichier part au coffre', envois.length === 1 && envois[0].u === '/api/images');
  rnSaveForm();
  const f = renouvellements[0];
  t('LA FICHE GARDE L’IDENTIFIANT, PAS LE CONTENU', !!f && f.pj.length === 1 && f.pj[0].id === 'a'.repeat(32) && !('data' in f.pj[0]));
  t('... datée du jour, et horodatée', f.date === iso(0) && f.updatedAt > 0);
  rnRender();
  const liste = champ('rn-listwrap').innerHTML;
  t('la carte montre le fichier', liste.includes('/api/images/' + 'a'.repeat(32)));
  t('... son nom ne sort pas de l’attribut', !liste.includes('"été"') && liste.includes('été'));
  t('... un PDF s’ouvre, il ne se télécharge pas', !/class="rn-pj"[^>]*download/.test(liste));
  rnOpenForm(f.id); rnPjRetirer(0);
  t('retirer n’a d’effet qu’à l’enregistrement', f.pj.length === 1);
  rnOpenForm();
  t('un formulaire neuf n’hérite pas du fichier précédent', champ('rn-pj-liste').innerHTML === '');

  envois = []; alerte = '';
  await rnPjAjouter({ files: [{ name: 'gros.pdf', type: 'application/pdf', size: 9e6 }, { name: 'x.exe', type: 'x/y', size: 1 }] });
  t('trop lourd ou type refusé : rien ne part, et on le dit', envois.length === 0 && /x\.exe/.test(alerte));
  reponse = () => ({ ok: false, error: 'panne' });
  await rnPjAjouter({ files: [pdf('b.pdf')] });
  t('un dépôt en échec se dit et ne pose rien', /panne/.test(alerte) && champ('rn-pj-liste').innerHTML === '');

  console.log('\nL’envoi lent');
  let finir; reponse = () => new Promise(r => { finir = () => r({ ok: true, id: 'b'.repeat(32) }); });
  remplir('LENT');
  let envoi = rnPjAjouter({ files: [pdf('lent.pdf')] });
  while (!finir) await Promise.resolve();
  rnSaveForm();
  t('ENREGISTRER PENDANT UN ENVOI ATTEND LE FICHIER', !renouvellements.some(x => x.nom === 'LENT'));
  rnOpenForm();            // on ouvre la fiche d'un autre patient
  finir(); await envoi;
  t('LE FICHIER NE SE POSE PAS SUR LA FICHE D’UN AUTRE', champ('rn-pj-liste').innerHTML === '');
  remplir('AUTRE'); rnSaveForm();
  const autre = renouvellements.find(x => x.nom === 'AUTRE');
  t('... et l’enregistrement n’est plus bloqué', !!autre && autre.pj.length === 0);

  console.log('\nAprès « Fait »');
  rnPrep(f.id); rnValiderPonctuel();
  t('LE FICHIER SUIT LA FICHE AUX ARCHIVES', renouvArchives.length === 1 && renouvArchives[0].pj.length === 1);
  rnSetView('arch');
  t('... et s’y ouvre', champ('rn-listwrap').innerHTML.includes('/api/images/' + 'a'.repeat(32)));
  global.confirm = () => true; rnUnprepare(renouvArchives[0].id);
  t('... et revient si l’on repasse la fiche à faire', renouvellements.some(x => x.id === f.id && x.pj.length === 1));

  console.log('\n' + ok + ' vérifications, ' + ko + ' échec(s)\n');
  process.exit(ko ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
