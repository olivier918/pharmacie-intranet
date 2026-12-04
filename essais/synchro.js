// LA SYNCHRONISATION — ce qui faisait croire à une « déconnexion de la base ».
// node essais/synchro.js
//
// CE QUI SE JOUE. Trois défauts donnaient le même symptôme, « ça ne
// s'enregistre plus » ou « c'est revenu en arrière », sans aucun message :
//   1. une saisie faite PENDANT le téléchargement du blob (une à plusieurs
//      secondes) était remplacée par la copie du serveur ;
//   2. une coupure de quelques secondes (redéploiement) faisait JETER chaque
//      saisie au lieu de l'enregistrer dès le retour du serveur ;
//   3. une requête suspendue figeait le poste, sans bandeau.
// Le code est extrait de la page et exécuté : la vraie boucle, le vrai
// schedSave, le vrai délai.
const fs = require('fs'), path = require('path'), vm = require('vm');
const ix = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');

let ok = 0, ko = 0;
const t = (n, c) => { c ? (ok++, console.log('  ✓ ' + n)) : (ko++, console.log('  ✗ ' + n)); };
const entre = (a, b) => { const d = ix.indexOf(a); const f = ix.indexOf(b, d); if (d < 0 || f < 0) throw new Error('introuvable : ' + a); return ix.slice(d, f); };

function poste() {
  const ctx = {
    console: { warn() {}, log() {}, error() {} }, setTimeout, clearTimeout, Promise, Object, JSON, Date,
    AbortController,
    document: { getElementById: (id) => (id === 'app' ? { style: { display: 'block' } } : null) },
    bandeau: [], enregistrements: 0, rendus: 0,
    alerteSauvegarde(m) { ctx.bandeau.push(m); },
    saveAll() { ctx.enregistrements++; },
    snapIds() {}, renderAll() { ctx.rendus++; }, credits: ['LOCAL'], deliveries: ['LOCAL']
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  // Les drapeaux, le délai, schedSave / saveNow : tels qu'écrits dans la page.
  vm.runInContext(entre('let _saveTimer=null;', 'function alerteSauvegarde(')
    .replace(/async function saveAll\(\)\{[\s\S]*$/, '')   // saveAll est remplacé par un compteur
    .replace(/^let /gm, 'var '), ctx);
  // La photographie des identifiants (suppressions) n'est pas le sujet ici.
  vm.runInContext('snapIds=function(){}; diffTombstones=function(){};', ctx);
  // La boucle de resynchronisation, sans son setInterval : on l'appelle à la main.
  const corps = entre('setInterval(async()=>{', '},8000);').replace('setInterval(async()=>{', 'var synchro = async()=>{') + '};';
  vm.runInContext(corps, ctx);
  return ctx;
}
const reponse = (donnees, pendantLecture) => ({
  ok: true, status: 200,
  json: async () => { if (pendantLecture) pendantLecture(); return donnees; }
});

(async () => {
  console.log('\nLA SYNCHRONISATION\n');

  // ── 1. Une saisie pendant le téléchargement ───────────────────────────────
  console.log('Une saisie faite pendant que le poste télécharge l’état');
  {
    const c = poste();
    vm.runInContext('_dejaCharge=true; _loadedOK=true;', c);
    // Le serveur répond ; pendant la lecture du JSON, l'équipe modifie une fiche.
    c.fetchDelai = async () => reponse({ credits: ['SERVEUR'], deliveries: ['SERVEUR'] }, () => {
      vm.runInContext("credits=['MODIFIÉ']; schedSave();", c);
    });
    await c.synchro();
    t('LA MODIFICATION RESTE : la copie du serveur n’écrase pas la fiche', c.credits[0] === 'MODIFIÉ');
    t('... et la lecture est abandonnée, sans redessin', c.rendus === 0);
    t('... l’enregistrement est bien armé', vm.runInContext('_savePending', c) === true);
  }
  {
    const c = poste();
    vm.runInContext('_dejaCharge=true; _loadedOK=true;', c);
    c.fetchDelai = async () => reponse({ credits: ['SERVEUR'] });
    await c.synchro();
    t('sans saisie, la synchro remplace normalement par la copie du serveur', c.credits[0] === 'SERVEUR' && c.rendus === 1);
  }

  // ── 2. Une coupure passagère ──────────────────────────────────────────────
  console.log('\nUne coupure de quelques secondes');
  {
    const c = poste();
    vm.runInContext('_dejaCharge=true; _loadedOK=true;', c);
    c.fetchDelai = async () => { throw new Error('réseau'); };
    await c.synchro();
    t('la lecture échoue : le poste le sait', vm.runInContext('_loadedOK', c) === false);
    vm.runInContext('schedSave();', c);
    t('UNE SAISIE PENDANT LA COUPURE EST ENREGISTRÉE (et réessayée), PAS JETÉE',
      vm.runInContext('_savePending', c) === true && !c.bandeau.includes('non enregistre — rechargez la page'));
  }
  {
    const c = poste();   // jamais chargé : le seul cas où l'on refuse
    vm.runInContext('schedSave();', c);
    t('UN POSTE QUI N’A JAMAIS LU LA BASE REFUSE TOUJOURS D’ÉCRIRE (protection contre l’écrasement)',
      vm.runInContext('_savePending', c) === false && c.bandeau.includes('non enregistre — rechargez la page'));
    vm.runInContext('saveNow();', c);
    t('... saveNow aussi', vm.runInContext('_savePending', c) === false);
  }
  {
    const c = poste();
    vm.runInContext('_dejaCharge=true; _loadedOK=false;', c);
    c.fetchDelai = async () => reponse({ credits: ['SERVEUR'] });
    await c.synchro();
    t('le serveur revient : le bandeau de la coupure s’efface', c.bandeau[c.bandeau.length - 1] === null);
  }

  // ── 3. Une requête qui ne répond plus ─────────────────────────────────────
  console.log('\nUne requête suspendue');
  {
    const c = poste();
    let signal = null;
    c.fetch = (u, o) => { signal = o.signal; return new Promise((_, rej) => o.signal.addEventListener('abort', () => rej(Object.assign(new Error('abandon'), { name: 'AbortError' })))); };
    let erreur = null;
    await c.fetchDelai('/api/data', {}, 30).catch(e => { erreur = e; });
    t('AU-DELÀ DU DÉLAI, LA REQUÊTE EST ABANDONNÉE — le poste ne reste pas figé', !!signal && erreur && erreur.name === 'AbortError');
    t('la sauvegarde et la lecture passent par ce délai',
      /await fetchDelai\('\/api\/data',\{method:'POST'/.test(ix) && /await fetchDelai\('\/api\/data',\{\},25000\)/.test(ix));
  }
  {
    const c = poste();
    vm.runInContext('_dejaCharge=true; _loadedOK=true; _syncEnVol=true;', c);
    let appels = 0; c.fetchDelai = async () => { appels++; return reponse({}); };
    await c.synchro();
    t('une seule lecture à la fois : pas de chevauchement', appels === 0);
  }

  console.log('\n' + ok + ' vérifications, ' + ko + ' échec(s)\n');
  process.exit(ko ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
