// LA CONNEXION QUI EXPIRAIT EN JOURNÉE, ET LES ÉCRITURES QUI S'EFFAÇAIENT.
// node essais/acces-et-ecritures.js
//
// CE QUI SE JOUE.
//  1. Le cookie d'accès durait douze heures sans se prolonger : saisi à 7 h,
//     il tombait à 19 h, en pleine journée, et chaque enregistrement répondait
//     « session expirée ». Il glisse désormais à l'usage, borné à sept jours.
//  2. Deux postes qui enregistraient au même instant lisaient le même état ;
//     le second écrivait par-dessus le premier, qui avait pourtant reçu « ok ».
//     Toutes les écritures de l'état passent dans une seule file.
const fs = require('fs'), path = require('path'), vm = require('vm');
const racine = path.join(__dirname, '..');
const lire = f => fs.readFileSync(path.join(racine, f), 'utf8');

let ok = 0, ko = 0;
const t = (n, c) => { c ? (ok++, console.log('  ✓ ' + n)) : (ko++, console.log('  ✗ ' + n)); };

(async () => {
  console.log('\nLA CONNEXION ET LES ÉCRITURES\n');

  // ── 1. Le cookie d'accès ──────────────────────────────────────────────────
  console.log('Le cookie d’accès glisse tant que le poste sert');
  process.env.GATE_PASSWORD = 'essai-local-uniquement';
  process.env.SESSION_SECRET = 'secret-d-essai';
  delete require.cache[require.resolve('../auth')];
  const A = require('../auth');
  const H = 3600 * 1000, N = Date.UTC(2027, 0, 10, 12);
  t('un cookie à qui il reste plus de six heures n’est pas réémis (pas de bruit inutile)',
    !A.aRenouveler({ exp: N + 7 * H, debut: N - 5 * H }, N));
  t('SAISI À 7 H, À 14 H IL LUI RESTE CINQ HEURES : IL EST PROLONGÉ',
    A.aRenouveler({ exp: N + 5 * H, debut: N - 7 * H }, N));
  t('un cookie d’avant cette règle (sans début) se prolonge aussi',
    A.aRenouveler({ exp: N + 2 * H }, N));
  t('AU-DELÀ DE SEPT JOURS, ON NE PROLONGE PLUS : le mot de passe commun se retape',
    !A.aRenouveler({ exp: N + 2 * H, debut: N - 8 * 24 * H }, N));

  // Le portail, pour de vrai : un cookie signé, une requête, la réponse.
  const crypto = require('crypto');
  const signe = (o) => { const p = Buffer.from(JSON.stringify(o)).toString('base64url');
    return p + '.' + crypto.createHmac('sha256', 'secret-d-essai').update(p).digest('base64url'); };
  const appel = (cookie) => {
    const res = { entetes: [], statut: 200,
      append(k, v) { this.entetes.push([k, v]); }, setHeader(k, v) { this.entetes.push([k, v]); },
      status(s) { this.statut = s; return this; }, json() { return this; }, type() { return this; }, send() { return this; } };
    let suite = false;
    A.gate({ path: '/api/data', headers: { cookie: cookie ? 'phc_session=' + cookie : '' } }, res, () => { suite = true; });
    return { suite, res };
  };
  const maintenant = Date.now();
  let r = appel(signe({ exp: maintenant + 2 * H, debut: maintenant - 10 * H }));
  t('le portail laisse passer, ET réémet le cookie qui allait expirer',
    r.suite && r.res.entetes.some(([k, v]) => k === 'Set-Cookie' && /^phc_session=/.test(v)));
  const neuf = r.res.entetes.find(([k]) => k === 'Set-Cookie')[1].split(';')[0].split('=')[1];
  const lu = JSON.parse(Buffer.from(neuf.split('.')[0], 'base64url').toString());
  t('... le nouveau vaut douze heures de plus', lu.exp - maintenant > 11.9 * H);
  t('... et garde la date de la saisie (le plafond de sept jours tient)', lu.debut === maintenant - 10 * H);
  r = appel(signe({ exp: maintenant + 9 * H, debut: maintenant - 3 * H }));
  t('un cookie encore long passe sans être réémis', r.suite && r.res.entetes.length === 0);
  r = appel(signe({ exp: maintenant - 1000 }));
  t('UN COOKIE EXPIRÉ NE PASSE PAS — 401 sur l’API', !r.suite && r.res.statut === 401);
  r = appel('faux.jeton');
  t('un cookie falsifié ne passe pas', !r.suite && r.res.statut === 401);

  // ── 2. La file des écritures ──────────────────────────────────────────────
  console.log('\nToutes les écritures de l’état passent dans une seule file');
  const srv = lire('server.js');
  // La file elle-même, exécutée contre une base lente : deux postes enregistrent
  // en même temps une fiche différente.
  const d = srv.indexOf('let _renouvFile'), f = srv.indexOf('const etatSerialise = renouvSerialise;');
  const ctx = { Promise }; vm.createContext(ctx);
  vm.runInContext(srv.slice(d, f).replace('let _renouvFile', 'var _renouvFile'), ctx);
  const attendre = ms => new Promise(r2 => setTimeout(r2, ms));
  let base = { fiches: [] };
  const enregistrer = async (fiche, enFile) => {
    const travail = async () => {
      const lu2 = JSON.parse(JSON.stringify(base));   // lecture
      await attendre(20);                               // la fusion et l'écriture prennent du temps
      lu2.fiches.push(fiche);
      base = lu2;                                       // écriture
    };
    return enFile ? ctx.renouvSerialise(travail) : travail();
  };
  await Promise.all([enregistrer('poste A', false), enregistrer('poste B', false)]);
  t('sans file, la démonstration du défaut : une fiche sur deux disparaît', base.fiches.length === 1);
  base = { fiches: [] };
  await Promise.all([enregistrer('poste A', true), enregistrer('poste B', true)]);
  t('DANS LA FILE, LES DEUX FICHES SONT LÀ', base.fiches.length === 2);
  let suite2 = false;
  await ctx.renouvSerialise(async () => { throw new Error('échec'); }).catch(() => {});
  await ctx.renouvSerialise(async () => { suite2 = true; });
  t('une écriture en échec ne bloque pas la file', suite2);

  console.log('\nChaque écrivain y passe');
  const route = srv.slice(srv.indexOf("app.post('/api/data'"), srv.indexOf('CONFIRMATION DU RENOUVELLEMENT'));
  t('LA SAUVEGARDE DES POSTES (POST /api/data)',
    /await etatSerialise\(async \(\) => \{\s*\n\s*if \(db\) \{/.test(route)
    && route.indexOf('etatSerialise') < route.indexOf("SELECT data FROM app_data"));
  t('le paiement d’un crédit', /return etatSerialise\(async \(\) => \{\s*\n\s*const cur = await db\.query/.test(srv));
  t('les codes et l’accès administrateur', /serialiser: \(fn\) => etatSerialise\(fn\),\n/.test(srv)
    && (lire('identite.js').match(/return enFile\(async \(\) => \{ try \{/g) || []).length === 2);
  t('les accusés de SMS', /accuses\.installer\(app, \{[^}]*serialiser: \(fn\) => etatSerialise\(fn\)/.test(srv)
    && /deps\.serialiser\(\(\) => ouvrirTransmissionsEnFile/.test(lire('accuses.js')));
  t('les SMS programmés', /toMsisdn: toMsisdnFR,\n\s*serialiser: \(fn\) => etatSerialise\(fn\)/.test(srv)
    && /return enFile\(async function \(\) \{/.test(lire('sms-programmes.js')));
  t('la conversion des codes au démarrage', /const etat = await etatSerialise\(async \(\) => \{\s*\n\s*const e = await lireEtatBrut\(\);/.test(srv));
  t('LA FUSION ELLE-MÊME N’EST PAS TOUCHÉE', /mergeState\(existing, incoming\)/.test(route));
  const ecritures = (srv.match(/UPDATE app_data SET data/g) || []).length;
  t('aucun nouveau chemin d’écriture hors liste (' + ecritures + ' dans server.js)', ecritures === 4);

  console.log('\n' + ok + ' vérifications, ' + ko + ' échec(s)\n');
  process.exit(ko ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
