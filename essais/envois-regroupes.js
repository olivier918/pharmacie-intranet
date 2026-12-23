// UN SEUL ENVOI À LA FOIS — la rafale qui a rempli le disque de la base.
// node essais/envois-regroupes.js
//
// CE QUI SE JOUE. Le 23/12/2026, une série de commandes marquées « vu » a lancé
// un envoi complet du dossier (17,5 Mo) par clic, jusqu'à trois par seconde. Le
// serveur les traite un par un : ils se sont empilés jusqu'à l'arrêt de
// PostgreSQL, disque plein. Regrouper ne doit pourtant RIEN perdre — ni la
// dernière coche, ni une suppression faite pendant un envoi.
// Le vrai code de la page est extrait et exécuté contre un serveur de poche.
const fs = require('fs'), path = require('path'), vm = require('vm');
const ix = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
let ok = 0, ko = 0;
const t = (n, c) => { c ? (ok++, console.log('  ✓ ' + n)) : (ko++, console.log('  ✗ ' + n)); };
const entre = (a, b) => { const d = ix.indexOf(a), f = ix.indexOf(b, d); if (d < 0 || f < 0) throw new Error('introuvable : ' + a); return ix.slice(d, f); };
const dodo = ms => new Promise(r => setTimeout(r, ms));

function poste() {
  const c = { console: { warn() {}, log() {} }, setTimeout, clearTimeout, Promise, Object, JSON, Date, Set, Array, Math,
    AbortController, envois: [], enVol: 0, maxEnVol: 0, bandeau: null, attente: [] };
  c.window = c; vm.createContext(c);
  // Toutes les rubriques citées dans le corps de l'envoi existent, vides.
  const corps = ix.match(/body:JSON\.stringify\(\{([^\n]*)\}\)\}\);/)[1].replace(/bluestone:\{.*$/, '');
  corps.split(',').forEach(x => { const n = (x.split(':')[1] || x).trim(); if (/^\w+$/.test(n)) c[n] = []; });
  c.BLUESTONE = {}; c.caisse = {}; c.plParams = {};
  c._collRef = n => c[n];
  vm.runInContext(entre('let _saveTimer=null;', 'function fetchDelai(').replace(/^let /gm, 'var '), c);
  vm.runInContext("var tombstones=[]; var SYNCED_COLLS=['ccControles','patients','medecins']; var CAISSE_SUBS=[]; var PLPARAMS_SUBS=[];", c);
  vm.runInContext(entre('function _idsOf(', '// Bandeau rouge permanent').replace(/^let /gm, 'var '), c);
  c.alerteSauvegarde = m => { c.bandeau = m; };
  // Le serveur de poche : chaque envoi reste en vol jusqu'à ce qu'on le libère.
  c.fetchDelai = (u, o) => { c.enVol++; c.maxEnVol = Math.max(c.maxEnVol, c.enVol); c.envois.push(JSON.parse(o.body));
    return new Promise((res, rej) => c.attente.push({
      oui: () => { c.enVol--; res({ ok: true, status: 200, json: async () => ({ ok: true }) }); },
      non: () => { c.enVol--; rej(new Error('réseau')); } })); };
  vm.runInContext('_dejaCharge=true; _loadedOK=true;', c);
  return c;
}
const lire = (c, x) => vm.runInContext(x, c);
const coche = (c, i) => { c.ccControles[i].vuLe = 1; lire(c, 'saveNow()'); };

(async () => {
  console.log('\nUN SEUL ENVOI À LA FOIS\n');
  {
    console.log('Trente commandes cochées à la suite');
    const c = poste();
    c.ccControles = Array.from({ length: 30 }, (_, i) => ({ id: 'c' + i })); lire(c, 'snapIds()');
    for (let i = 0; i < 30; i++) coche(c, i);
    t('UN SEUL ENVOI PART, PAS TRENTE', c.envois.length === 1);
    t('... il n’emporte que la première coche', c.envois[0].ccControles.filter(x => x.vuLe).length === 1);
    c.attente[0].oui(); await dodo(5);
    t('le reste part en UN envoi', c.envois.length === 2);
    t('LES TRENTE COCHES Y SONT', c.envois[1].ccControles.filter(x => x.vuLe).length === 30);
    t('la synchro reste gelée tant qu’il est en vol', lire(c, '_savePending') === true);
    c.attente[1].oui(); await dodo(5);
    t('tout est parti : la synchro reprend, plus rien en attente', lire(c, '_savePending') === false && c.envois.length === 2);
    t('jamais deux envois en même temps', c.maxEnVol === 1);
    coche(c, 0); t('et l’envoi suivant repart normalement', c.envois.length === 3);
  }
  {
    console.log('\nUne modification différée (600 ms) pendant un envoi');
    const c = poste(); c.ccControles = [{ id: 'a' }]; lire(c, 'snapIds()');
    coche(c, 0); c.ccControles[0].note = 'x'; lire(c, 'schedSave()');
    c.attente[0].oui(); await dodo(5);
    t('LA SYNCHRO RESTE GELÉE : la saisie n’est pas encore partie', lire(c, '_savePending') === true);
    await dodo(650);
    t('elle part à son tour', c.envois.length === 2 && c.envois[1].ccControles[0].note === 'x');
    c.attente[1].oui(); await dodo(5);
    t('... puis la synchro reprend', lire(c, '_savePending') === false);
  }
  {
    console.log('\nUne suppression pendant un envoi');
    const c = poste(); c.ccControles = [{ id: 'a' }, { id: 'b' }]; lire(c, 'snapIds()');
    coche(c, 0); c.ccControles.splice(1, 1); lire(c, 'saveNow()');
    c.attente[0].oui(); await dodo(5);
    t('LA SUPPRESSION EST SIGNALÉE : la fiche ne reviendra pas', c.envois[1].tombstones.some(x => x.c === 'ccControles' && x.id === 'b'));
    c.attente[1].oui(); await dodo(5);
  }
  {
    console.log('\nUn envoi qui échoue');
    const c = poste(); c.ccControles = [{ id: 'a' }, { id: 'b' }]; lire(c, 'snapIds()');
    const p = lire(c, 'saveAll()'); coche(c, 0); coche(c, 1);
    c.attente[0].non();
    t('saveAll dit que rien n’est enregistré', (await p) === false);
    t('le bandeau rouge s’affiche, la synchro reste gelée', !!c.bandeau && lire(c, '_savePending') === true);
    t('pas de renvoi immédiat en boucle', c.envois.length === 1);
    await dodo(3100);
    t('IL REPART SEUL, AVEC LES DEUX COCHES', c.envois.length === 2 && c.envois[1].ccControles.every(x => x.vuLe));
    c.attente[1].oui(); await dodo(5);
    t('... le bandeau s’efface, la synchro reprend', c.bandeau === null && lire(c, '_savePending') === false);
  }
  {
    const c = poste(); const p = lire(c, 'saveAll()'); c.attente[0].oui();
    t('saveAll rend true quand c’est enregistré (les reprises de scans s’y fient)', (await p) === true);
  }
  console.log('\n' + ok + ' vérifications, ' + ko + ' échec(s)\n');
  process.exit(ko ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
