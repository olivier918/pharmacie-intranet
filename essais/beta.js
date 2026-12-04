// L'ESPACE BÊTA — une copie de la prod où rien ne sort.
// node essais/beta.js
//
// CE QUI SE JOUE. La bêta tourne sur une copie des vraies données : de vrais
// patients, de vrais numéros, de vrais SMS programmés. Une seule fuite d'envoi
// et un patient reçoit un rappel d'essai, ou un deuxième lien de paiement.
// Ce fichier garde trois choses :
//
//   1. LA PROD NE CHANGE PAS. Sans PILOT_ENV=beta, beta.js ne fait rien :
//      aucune route, aucun bandeau, Stripe live accepté.
//   2. EN BÊTA, RIEN NE SORT — même avec une clé Brevo posée par mégarde.
//      Vérifié sur un vrai serveur démarré pour l'occasion.
//   3. LES ORDONNANCES NE SONT PAS RECOPIÉES, et la recopie refuse une source
//      qui serait la base de la bêta elle-même.
const fs = require('fs'), path = require('path'), http = require('http');
const { spawn } = require('child_process');

const racine = path.join(__dirname, '..');
const lire = (f) => fs.readFileSync(path.join(racine, f), 'utf8');
let ok = 0, ko = 0;
const t = (n, c) => { c ? (ok++, console.log('  ✓ ' + n)) : (ko++, console.log('  ✗ ' + n)); };

function frais() {
  delete require.cache[require.resolve('../beta')];
  return require('../beta');
}

(async () => {
  console.log('\nL\'ESPACE BÊTA — une copie de la prod où rien ne sort\n');

  // ── 1. La prod ne change pas ──────────────────────────────────────────────
  console.log('Sans PILOT_ENV : la prod, telle qu\'avant');
  delete process.env.PILOT_ENV;
  let b = frais();
  t('ce n\'est pas la bêta', b.estBeta() === false);
  t('une clé Stripe live reste acceptée', b.stripeAutorise('sk_live_abc') === true);
  const routes = [];
  b.installer({ get: (r) => routes.push(r), post: (r) => routes.push(r) },
    { getDb: () => null, ssl: null, qui: () => null, estAdmin: async () => false });
  t('aucune route n\'est montée', routes.length === 0);

  // ── 2. Les règles de la bêta ──────────────────────────────────────────────
  console.log('\nAvec PILOT_ENV=beta : les règles');
  process.env.PILOT_ENV = 'beta';
  b = frais();
  t('c\'est la bêta', b.estBeta() === true);
  t('Stripe : une clé live est REFUSÉE', b.stripeAutorise('sk_live_abc') === false);
  t('Stripe : une clé restreinte live aussi', b.stripeAutorise('rk_live_abc') === false);
  t('Stripe : une clé de test passe', b.stripeAutorise('sk_test_abc') === true);
  t('Stripe : pas de clé, pas d\'appel', b.stripeAutorise('') === false);
  const html = b.marquerHtml('<html><head><title>Pilot</title></head><body>x</body></html>');
  t('le titre porte [BÊTA]', html.includes('<title>[BÊTA] Pilot</title>'));
  t('le bandeau est glissé avant </body>', html.includes('<script src="/beta-bandeau.js"></script></body>'));
  // Le cas en position de nuire : un </body> dans un script, AVANT le vrai.
  const piege = b.marquerHtml('<html><head><title>P</title></head><body><script>var g=`<body>x</body>`;</script></body></html>');
  t('un </body> dans un script n\'est pas touché', piege.includes('var g=`<body>x</body>`;</script>'));
  t('le bandeau va avant le DERNIER </body>', piege.endsWith('<script src="/beta-bandeau.js"></script></body></html>'));
  // Sur les vraies pages : chaque script en ligne doit encore se compiler une
  // fois la page marquée. C'est exactement ce qui a cassé.
  for (const pg of ['index.html', 'planning.html']) {
    const marquee = b.marquerHtml(lire('public/' + pg));
    let cassee = null;
    for (const m of marquee.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([^]*?)<\/script>/gi)) {
      try { new (require('vm').Script)(m[1]); } catch (e) { cassee = e.message; break; }
    }
    t(pg + ' marquée : tous les scripts se compilent encore' + (cassee ? ' (' + cassee + ')' : ''), !cassee);
  }
  t('le journal ne garde que la fin d\'un numéro', b.masquer('+33612345678') === '…5678');
  for (const tb of ['app_images', 'app_data_history', 'app_acces', 'app_copie_beta']) {
    t('« ' + tb + ' » n\'est pas recopiée', b.EXCLUES.has(tb));
  }
  t('le blob, lui, est recopié', !b.EXCLUES.has('app_data'));

  console.log('\nLa recopie refuse ce qui viderait la prod');
  process.env.DATABASE_URL = 'postgresql://u@h/x';
  process.env.COPIE_SOURCE_URL = 'postgresql://u@h/x';
  let msg = '';
  try { await b.copierDepuisProd({ cible: null }); } catch (e) { msg = e.message; }
  t('source = cible : refus avant toute connexion', /même base/.test(msg));
  delete process.env.PILOT_ENV;
  b = frais();
  msg = '';
  try { await b.copierDepuisProd({ cible: null }); } catch (e) { msg = e.message; }
  t('hors bêta : refus', /espace bêta/.test(msg));
  delete process.env.DATABASE_URL; delete process.env.COPIE_SOURCE_URL;

  // ── Le code source : chaque porte de sortie est gardée ────────────────────
  console.log('\nChaque porte de sortie est gardée dans le code');
  const srv = lire('server.js');
  const corps = (nom) => { const i = srv.indexOf('function ' + nom + '('); return srv.slice(i, i + 400); };
  t('sendSmsViaBrevo commence par la garde bêta', /^function sendSmsViaBrevo[^]*?\{\s*(\/\/[^\n]*\n\s*)*if \(beta\.estBeta\(\)\)/.test(corps('sendSmsViaBrevo')));
  t('sendViaBrevo commence par la garde bêta', /^function sendViaBrevo[^]*?\{\s*if \(beta\.estBeta\(\)\)/.test(corps('sendViaBrevo')));
  t('initMail choisit « beta » avant Brevo ou SMTP',
    corps('initMail').indexOf('beta.estBeta()') > -1
    && corps('initMail').indexOf('beta.estBeta()') < corps('initMail').indexOf('BREVO_API_KEY'));
  t('la route mail retient avant le chemin SMTP',
    srv.indexOf("mailMethod === 'beta'") > -1 && srv.indexOf("mailMethod === 'beta'") < srv.indexOf('mailTransport.sendMail('));
  t('le ticket GitHub est coupé en bêta',
    /api\/dev\/issue[^]{0,120}beta\.estBeta\(\)/.test(srv));
  t('Stripe refuse une clé live avant tout appel réseau',
    /function stripeCall[^]{0,300}stripeAutorise/.test(lire('paiement.js')));
  t('la recopie de démarrage passe AVANT les SMS programmés',
    srv.indexOf('beta.recopierSiJamaisFait') > -1
    && srv.indexOf('beta.recopierSiJamaisFait') < srv.indexOf('if (db) smsProg.demarrer()'));
  t('le bandeau est monté après le portail et avant le statique',
    srv.indexOf('app.use(auth.gate)') < srv.indexOf('beta.installer(app')
    && srv.indexOf('beta.installer(app') < srv.indexOf('app.use(express.static'));
  const sorties = (f) => (lire(f).match(/https\.request\(|fetch\('https|\.sendMail\(/g) || []).length;
  t('aucune nouvelle sortie réseau sans garde (server.js : Brevo mail, Brevo SMS, solde, GitHub, SMTP)', sorties('server.js') === 5);

  // ── 3. Sur un vrai serveur ────────────────────────────────────────────────
  console.log('\nUn vrai serveur en bêta, avec une clé Brevo posée par mégarde');
  const fichier = path.join(racine, 'data', 'pharmacie-data.json');
  const existait = fs.existsSync(fichier);
  const port = 3900 + Math.floor(Math.random() * 90);
  const env = Object.assign({}, process.env, {
    PILOT_ENV: 'beta', PORT: String(port),
    BREVO_API_KEY: 'cle-factice-qui-ne-doit-jamais-servir', BREVO_SMS_SENDER: 'PHARMACIE'
  });
  for (const k of ['DATABASE_URL', 'REQUIRE_DB', 'GATE_PASSWORD', 'COPIE_SOURCE_URL']) delete env[k];
  const proc = spawn(process.execPath, ['server.js'], { cwd: racine, env });
  let journal = '';
  proc.stdout.on('data', d => journal += d); proc.stderr.on('data', d => journal += d);

  const req = (methode, chemin, corps) => new Promise((res, rej) => {
    const data = corps ? JSON.stringify(corps) : null;
    const r = http.request({ host: '127.0.0.1', port, path: chemin, method: methode,
      headers: data ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } : {} },
    (rep) => { let b = ''; rep.on('data', c => b += c); rep.on('end', () => res({ code: rep.statusCode, corps: b })); });
    r.on('error', rej); if (data) r.write(data); r.end();
  });
  let pret = false;
  for (let i = 0; i < 60 && !pret; i++) {
    await new Promise(r => setTimeout(r, 250));
    try { await req('GET', '/api/beta'); pret = true; } catch (e) {}
  }
  t('le serveur démarre', pret);
  if (pret) {
    const accueil = await req('GET', '/');
    t('la page d\'accueil porte le bandeau', accueil.corps.includes('/beta-bandeau.js'));
    t('et le titre [BÊTA]', accueil.corps.includes('<title>[BÊTA] '));
    t('le planning aussi', (await req('GET', '/planning')).corps.includes('/beta-bandeau.js'));
    t('le script du bandeau est servi', (await req('GET', '/beta-bandeau.js')).corps.includes('beta-pastille'));
    const sms = await req('POST', '/api/send-sms', { to: '0612345678', text: 'Essai', tag: 'essai' });
    const jsms = JSON.parse(sms.corps || '{}');
    t('un SMS répond « parti »…', jsms.ok === true && /^beta-/.test(String(jsms.id)));
    t('…mais il a été retenu', /BETA — sms NON envoyé \(…5678, essai\)/.test(journal));
    t('le texte du SMS n\'est pas dans le journal', !/Essai/.test(journal));
    const mail = await req('POST', '/api/send-mail', { to: 'patient@example.fr', subject: 'Objet', text: 'Corps' });
    t('un mail répond « parti » et est retenu',
      JSON.parse(mail.corps || '{}').ok === true && /BETA — mail NON envoyé/.test(journal));
    const etat = JSON.parse((await req('GET', '/api/beta')).corps);
    t('le bandeau compte ce qui a été retenu', etat.retenus.sms === 1 && etat.retenus.mail === 1);
    t('sans session admin, pas de bouton de recopie', etat.peutRecopier === false);
    t('sans COPIE_SOURCE_URL, la recopie n\'existe pas',
      (await req('POST', '/api/beta/recopier')).code === 404);
    t('le démarrage annonce la bêta', /ESPACE BÊTA/.test(journal));
  } else {
    console.log(journal.slice(-2000));
  }
  proc.kill();
  if (!existait && fs.existsSync(fichier)) fs.unlinkSync(fichier);

  console.log('\n' + ok + ' réussi(s), ' + ko + ' échec(s)\n');
  process.exit(ko ? 1 : 0);
})();
