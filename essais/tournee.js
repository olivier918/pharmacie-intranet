// LA TOURNÉE DU LIVREUR — l'ordre des arrêts, et la fiche imprimée.
// Un arrêt = une porte : l'EHPAD et chaque cabinet infirmier n'en font qu'un.
// node essais/tournee.js
//
// CE QUI SE JOUE. Un ordre qui se défait tout seul (un arrêt sans rang rejeté
// à la fin, une fiche non horodatée écrasée par un poste en retard), une
// livraison d'un autre jour ou déjà faite qui s'invite sur la fiche, une note
// interne de préparation imprimée et remise au livreur. Le code est extrait
// de la page et exécuté.
const fs = require('fs'), path = require('path'), vm = require('vm');
const ix = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');

let ok = 0, ko = 0;
const t = (n, c) => { c ? (ok++, console.log('  ✓ ' + n)) : (ko++, console.log('  ✗ ' + n)); };
const entre = (a, b) => { const d = ix.indexOf(a); const f = ix.indexOf(b, d); if (d < 0 || f < 0) throw new Error('introuvable : ' + a); return ix.slice(d, f); };

const J = '2027-01-12';
const base = () => [
  { id: 1, date: J, lieu: 'Domicile', status: 'wait', nom: 'MARTIN', prenom: 'Jean', heure: '14:00', updatedAt: 1 },
  { id: 2, date: J, lieu: 'EHPAD', status: 'prep', nom: 'BERNARD', prenom: 'Lucie', heure: '', updatedAt: 1 },
  { id: 3, date: J, lieu: 'Domicile', status: 'wait', nom: 'ARNAUD', prenom: 'Paul', heure: '09:30', updatedAt: 1,
    montant: '12.5', ordo: true, frigo: true, notes: 'Sonner deux fois', prepNotes: 'NOTE-INTERNE-PREP' },
  { id: 4, date: J, lieu: 'Pharmacie', status: 'wait', nom: 'RETRAIT', prenom: 'X', updatedAt: 1 },
  { id: 5, date: J, lieu: 'Domicile', status: 'done', nom: 'DEJA', prenom: 'Livré', updatedAt: 1 },
  { id: 6, date: '2027-01-13', lieu: 'Domicile', status: 'wait', nom: 'DEMAIN', prenom: 'Y', updatedAt: 1 },
  { id: 8, date: J, lieu: 'EHPAD', status: 'wait', nom: 'ALLAIN', prenom: 'Rose', heure: '', updatedAt: 1, frigo: true, montant: '5' },
  { id: 9, date: J, lieu: 'IDE MDS', status: 'wait', nom: 'COLIN', prenom: 'Ida', heure: '', updatedAt: 1 },
  { id: 10, date: J, lieu: 'IDE MDS', status: 'prep', nom: 'DURAND', prenom: 'Eve', heure: '', updatedAt: 1, ordo: true }
];
let ecrit = '';
const ctx = {
  console, Date, String, Number, Array, Object, Math,
  parNomPatient: (a, b) => ((a.nom || '') + ' ' + (a.prenom || '')).localeCompare((b.nom || '') + ' ' + (b.prenom || ''), 'fr'),
  deliveries: base(), saves: 0, rendus: 0,
  saveNow() { ctx.saves++; }, renderD() { ctx.rendus++; }, alert() {}, logAction() {},
  isoLocal: d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'),
  hEsc: s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
  document: { getElementById: (id) => (id === 'dv-date' ? { value: J } : (ctx.el[id] || (ctx.el[id] = { innerHTML: '', textContent: '' }))),
    addEventListener() {}, removeEventListener() {} },
  el: {}, openModal() {}, setTimeout,
  OFFICINE: { nom: 'Pharmacie du Centre', tel: '02 00 00 00 00' }, currentUser: { prenom: 'Léo', nom: 'L' },
  window: null
};
ctx.window = ctx;
ctx.window.open = () => ({ document: { write(h) { ecrit += h; }, close() {} }, focus() {}, print() {} });
vm.createContext(ctx);
vm.runInContext(entre('let tourneeDate=null;', '// ── Le lieu en boutons ──').replace(/^let /gm, 'var '), ctx);

console.log('\nLA TOURNÉE DU LIVREUR\n');
console.log('Quels arrêts');
ctx.tourneeOuvrir();
const noms = () => ctx.tourneeArrets(J).map(a => a.lieu || a.items[0].nom).join(',');
const arrets = () => ctx.tourneeArrets(J);
t('seulement le jour choisi, ni le retrait au comptoir, ni ce qui est déjà livré', noms().split(',').sort().join(',') === 'ARNAUD,EHPAD,IDE MDS,MARTIN');
t('L’EHPAD EST UN SEUL ARRÊT, avec ses deux patients', arrets().find(a => a.lieu === 'EHPAD').items.map(d => d.nom).join(',') === 'ALLAIN,BERNARD');
t('LE CABINET INFIRMIER AUSSI, avec ses deux patients', arrets().find(a => a.lieu === 'IDE MDS').items.length === 2);
t('deux livraisons à domicile restent deux arrêts', arrets().filter(a => !a.lieu).length === 2);
t('SANS RANG, L’ORDRE SUIT L’HEURE, puis ceux sans heure', noms() === 'ARNAUD,MARTIN,EHPAD,IDE MDS');

console.log('\nRanger');
ctx.tourneeBouger(2, -1);   // l'EHPAD monte d'un cran
t('une flèche déplace l’arrêt', noms() === 'ARNAUD,EHPAD,MARTIN,IDE MDS');
const TOUR = [1, 2, 3, 8, 9, 10];
const arr = ctx.deliveries.filter(d => TOUR.includes(d.id));
t('TOUTE LA TOURNÉE EST RENUMÉROTÉE 0..n-1, pas seulement les deux échangés',
  [1, 2, 3, 9].map(id => ctx.deliveries.find(d => d.id === id).tourneeRang).sort().join(',') === '0,1,2,3');
t('LES PATIENTS D’UN MÊME POINT PARTAGENT LE MÊME RANG', ctx.deliveries.find(d => d.id === 8).tourneeRang === 1 && ctx.deliveries.find(d => d.id === 2).tourneeRang === 1
  && ctx.deliveries.find(d => d.id === 9).tourneeRang === ctx.deliveries.find(d => d.id === 10).tourneeRang);
t('CHAQUE LIVRAISON RENUMÉROTÉE REÇOIT UN updatedAt NEUF (piège n°1)', arr.every(d => d.updatedAt > 1));
t('les autres livraisons ne sont pas touchées', ctx.deliveries.filter(d => !TOUR.includes(d.id)).every(d => d.updatedAt === 1 && d.tourneeRang === undefined));
t('enregistré tout de suite (piège n°6)', ctx.saves === 1);
ctx.tourneeBouger(0, -1);
t('la flèche du premier ne fait rien', ctx.saves === 1);

// La resynchronisation remplace la collection pendant que la fenêtre est ouverte.
const copie = JSON.parse(JSON.stringify(ctx.deliveries));
ctx.deliveries = copie;
vm.runInContext('deliveries = window.deliveries', ctx);
ctx.tourneeBouger(1, 1);   // l'EHPAD redescend
t('APRÈS UNE RESYNCHRONISATION, LE GESTE S’APPLIQUE À LA COLLECTION DU MOMENT (piège n°5)',
  noms() === 'ARNAUD,MARTIN,EHPAD,IDE MDS' && copie.find(d => d.id === 2).tourneeRang === 2 && copie.find(d => d.id === 8).tourneeRang === 2);

console.log('\nUne livraison ajoutée après coup');
ctx.deliveries.push({ id: 7, date: J, lieu: 'Domicile', status: 'wait', nom: 'AJOUT', prenom: 'Z', heure: '08:00', updatedAt: 1 });
t('elle va à la fin, même avec une heure plus matinale — l’ordre réglé ne bouge pas', noms() === 'ARNAUD,MARTIN,EHPAD,IDE MDS,AJOUT');
ctx.deliveries.push({ id: 11, date: J, lieu: 'EHPAD', status: 'wait', nom: 'NOUVEL', prenom: 'Al', heure: '07:00', updatedAt: 1 });
t('AJOUTÉE À L’EHPAD DÉJÀ RANGÉ, ELLE REJOINT SON ARRÊT au lieu de partir seule en fin de tournée', noms() === 'ARNAUD,MARTIN,EHPAD,IDE MDS,AJOUT'
  && arrets().find(a => a.lieu === 'EHPAD').items.length === 3);

console.log('\nLa fiche imprimée');
ctx.deliveries.find(d => d.id === 1).nom = 'MARTIN <script>';
ctx.tourneeImprimer();
t('les arrêts y sont dans l’ordre choisi', ecrit.indexOf('ARNAUD') < ecrit.indexOf('MARTIN') && ecrit.indexOf('MARTIN') < ecrit.indexOf('BERNARD'));
t('UNE LIGNE PAR ARRÊT : 5 lignes pour 8 livraisons', (ecrit.match(/<td class="n">/g) || []).length === 5 && /5 arrêts · 8 livraisons/.test(ecrit));
t('chaque patient du point est nommé, avec ce qu’il y a à faire pour lui', /<b>ALLAIN<\/b> Rose — Frigo, Encaisser 5,00 €/.test(ecrit) && /<b>DURAND<\/b> Eve — Récupérer l’ordonnance/.test(ecrit));
t('ce qu’il faut faire à chaque arrêt', /Récupérer l’ordonnance/.test(ecrit) && /Encaisser 12,50 €/.test(ecrit) && /Frigo/.test(ecrit));
t('le total à encaisser, points groupés compris', /Total à encaisser : 17,50 €/.test(ecrit));
t('les consignes de livraison y figurent', /Sonner deux fois/.test(ecrit));
t('LA NOTE INTERNE DE PRÉPARATION N’Y FIGURE PAS', !/NOTE-INTERNE-PREP/.test(ecrit));
t('les noms sont échappés', /MARTIN &lt;script&gt;/.test(ecrit) && !/MARTIN <script>/.test(ecrit));
t('ni le retrait au comptoir ni les livraisons faites', !/RETRAIT|DEJA|DEMAIN/.test(ecrit));

console.log('\nLe geste au doigt');
const css = entre('/* ── Tournée ── */', '/* ── Formulaire de livraison ── */');
t('SEULE LA POIGNÉE porte touch-action:none — la liste défile toujours au doigt',
  /\.tournee-poignee\{[^}]*touch-action:none/.test(css) && (css.match(/touch-action/g) || []).length === 1);
t('événements pointeur, pas de draggable', /onpointerdown="tourneeSaisir\(event\)"/.test(ix) && !/draggable=/.test(entre('function tourneeRendre(){', 'window.tourneeImprimer')));
t('un seul endroit écrit l’ordre : la flèche et le lâcher passent par tourneeAppliquer',
  (ix.match(/tourneeRang=(?!=)/g) || []).length === 1 && /tourneeAppliquer\(cles\);\n\};/.test(ix) && /avant!==apres\) tourneeAppliquer\(cles\)/.test(ix));
t('le bouton est dans les livraisons', /onclick="tourneeOuvrir\(\)"/.test(ix));

console.log('\n' + ok + ' vérifications, ' + ko + ' échec(s)\n');
process.exit(ko ? 1 : 0);
