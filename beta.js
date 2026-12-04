// ─────────────────────────────────────────────────────────────────────────────
//  BETA — un espace d'essai, sur une copie des donnees de la prod
// ─────────────────────────────────────────────────────────────────────────────
//
//  POURQUOI. Une regression ici ne casse pas un test : elle fait perdre une
//  ordonnance, un credit ou une livraison a un patient. La beta est une
//  deuxieme instance de Pilot, avec SA base, ou l'on essaie une correction sur
//  les vraies donnees du quotidien avant qu'elle n'atteigne l'officine.
//
//  COMMENT ON LA RECONNAIT. `PILOT_ENV=beta`. Rien d'autre : sans cette
//  variable, ce fichier ne fait strictement rien et la prod se comporte comme
//  avant, au caractere pres.
//
//  RIEN NE SORT. La copie contient de vrais patients, de vrais numeros, de
//  vrais SMS programmes. Une beta qui enverrait ferait recevoir a un patient un
//  rappel d'essai, ou un deuxieme lien de paiement. La coupure est donc dans le
//  CODE, pas dans l'absence d'une cle : une cle Brevo recopiee par megarde dans
//  les variables de la beta ne doit rien pouvoir envoyer. Les envois sont
//  journalises et repondent comme s'ils etaient partis, pour que les ecrans
//  puissent s'essayer jusqu'au bout. Stripe n'accepte qu'une cle de test.
//
//  RIEN N'ENTRE DE LA PROD QUE DES DONNEES — ET PAS TOUTES. La prod n'est lue
//  qu'en `SELECT`, dans une transaction en lecture seule. Ne sont PAS recopies :
//    - `app_images` : les fichiers, dont les ordonnances scannees. Elles sont
//      chiffrees avec SCANS_CLE, qui ne doit vivre qu'en prod — deux endroits
//      qui detiennent la cle ET les donnees, c'est deux fois le risque ;
//    - `app_data_history` : les instantanes, lourds, et qui gardent la trace
//      d'epoques ou des scans vivaient en base64 dans le blob ;
//    - `app_acces` : le journal de qui a consulte quoi, propre a chaque
//      instance ;
//    - `app_copie_beta` : le journal des recopies, propre a la beta.
// ─────────────────────────────────────────────────────────────────────────────

const fs = require('fs');
const path = require('path');

const estBeta = () => String(process.env.PILOT_ENV || '').trim().toLowerCase() === 'beta';
const copiePossible = () => estBeta() && !!String(process.env.COPIE_SOURCE_URL || '').trim();

const EXCLUES = new Set(['app_images', 'app_data_history', 'app_acces', 'app_copie_beta']);
const LOT = 200;

const ident = (nom) => '"' + String(nom).replace(/"/g, '""') + '"';

// ── Les envois ──────────────────────────────────────────────────────────────
// Un compteur, pour que le bandeau dise ce qui aurait du partir depuis le
// demarrage : un essai qui « a envoye trois SMS » se verifie d'un coup d'oeil.
const retenus = { sms: 0, mail: 0, autre: 0 };

// `quoi` : 'sms' | 'mail' | 'autre'. `resume` ne doit pas contenir le texte du
// message : le journal de la plateforme n'a pas a porter de donnees de sante.
function retenir(quoi, resume) {
  retenus[quoi in retenus ? quoi : 'autre']++;
  console.log('  🧪 BETA — ' + quoi + ' NON envoyé' + (resume ? ' (' + resume + ')' : ''));
}

// Un numero ou une adresse, assez pour reconnaitre l'essai, pas pour lire.
function masquer(v) {
  const s = String(Array.isArray(v) ? v.join(',') : (v || ''));
  if (s.length <= 4) return '…';
  return '…' + s.slice(-4);
}

// Stripe en beta : uniquement une cle de test. Une cle live dans la beta
// creerait de vrais liens de paiement sur de vrais credits.
function stripeAutorise(cle) {
  if (!estBeta()) return true;
  return /^(sk|rk)_test_/.test(String(cle || '').trim());
}

// ── La recopie ──────────────────────────────────────────────────────────────
async function tables(client) {
  const { rows } = await client.query(
    "SELECT table_name AS nom FROM information_schema.tables"
    + " WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name");
  return rows.map(r => r.nom).filter(n => !EXCLUES.has(n));
}

async function colonnes(client, table) {
  const { rows } = await client.query(
    "SELECT a.attname AS nom, format_type(a.atttypid, a.atttypmod) AS type"
    + " FROM pg_attribute a"
    + " WHERE a.attrelid = $1::regclass AND a.attnum > 0 AND NOT a.attisdropped"
    + " AND a.attgenerated = ''"
    + " ORDER BY a.attnum",
    ['public.' + ident(table)]);
  return rows;
}

async function creerJournal(db) {
  await db.query(
    'CREATE TABLE IF NOT EXISTS app_copie_beta ('
    + ' id BIGSERIAL PRIMARY KEY,'
    + ' le TIMESTAMPTZ NOT NULL DEFAULT NOW(),'
    + ' par TEXT,'
    + ' tables JSONB NOT NULL DEFAULT \'{}\')');
}

// Recopie les tables de la prod dans la base de la beta. Les tables de la beta
// sont videes puis remplies ; le schema, lui, vient des `CREATE TABLE IF NOT
// EXISTS` de la beta : seules les colonnes communes aux deux bases passent.
// Tout se fait dans UNE transaction cote beta : une recopie qui echoue au
// milieu laisse la beta telle qu'elle etait.
async function copierDepuisProd({ cible, ssl, acteur }) {
  if (!estBeta()) throw new Error('La recopie ne se fait que dans l\'espace bêta');
  const sourceUrl = String(process.env.COPIE_SOURCE_URL || '').trim();
  if (!sourceUrl) throw new Error('COPIE_SOURCE_URL n\'est pas renseignée');
  // Garde-fou contre la pire des fautes de frappe : la source et la cible
  // sont la meme base. On viderait la prod au lieu de la lire.
  if (sourceUrl === String(process.env.DATABASE_URL || '').trim()) {
    throw new Error('COPIE_SOURCE_URL et DATABASE_URL désignent la même base : refus.');
  }

  const { Client } = require('pg');
  // `ssl` est le reglage de la beta, passe comme fonction : il n'est calcule
  // qu'ici, pour que la prod n'en ecrive rien dans son journal.
  const source = new Client({ connectionString: sourceUrl, ssl: typeof ssl === 'function' ? ssl() : ssl });
  await source.connect();
  const c = await cible.connect();
  const rapport = {};
  try {
    await source.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
    await c.query('BEGIN');
    await creerJournal(c);
    // Contraintes suspendues le temps de la copie : l'ordre des tables n'a
    // plus d'importance (meme reglage que Neptune, sur le meme hebergeur).
    await c.query('SET LOCAL session_replication_role = replica');

    const tablesSource = new Set(await tables(source));
    const tablesCible = (await tables(c)).filter(t => tablesSource.has(t));
    if (tablesCible.length) {
      await c.query('TRUNCATE ' + tablesCible.map(ident).join(', ') + ' RESTART IDENTITY CASCADE');
    }

    for (const table of tablesCible) {
      const colsSource = new Set((await colonnes(source, table)).map(x => x.nom));
      const cols = (await colonnes(c, table)).filter(x => colsSource.has(x.nom));
      if (!cols.length) continue;
      // Tout passe en texte puis est recaste dans le type de la beta : JSONB,
      // BYTEA et dates traversent sans interpretation.
      const lecture = cols.map(x => ident(x.nom) + '::text').join(', ');
      const ecriture = cols.map(x => ident(x.nom)).join(', ');
      // Le blob pese une dizaine de megaoctets : une ligne a la fois.
      const lot = table === 'app_data' ? 1 : LOT;
      let n = 0;
      await source.query('DECLARE lecture NO SCROLL CURSOR FOR SELECT ' + lecture + ' FROM ' + ident(table));
      for (;;) {
        const { rows } = await source.query({ text: 'FETCH ' + lot + ' FROM lecture', rowMode: 'array' });
        if (!rows.length) break;
        const valeurs = [];
        const lignes = rows.map(ligne => '(' + ligne.map((v, i) => {
          valeurs.push(v);
          return '$' + valeurs.length + '::' + cols[i].type;
        }).join(', ') + ')');
        await c.query('INSERT INTO ' + ident(table) + ' (' + ecriture + ') VALUES ' + lignes.join(', '), valeurs);
        n += rows.length;
      }
      await source.query('CLOSE lecture');
      rapport[table] = n;
    }

    // Les compteurs repartent apres le plus grand identifiant recopie.
    const { rows: sequences } = await c.query(
      "SELECT t.relname AS tbl, a.attname AS col,"
      + " pg_get_serial_sequence(quote_ident(t.relname), a.attname) AS seq"
      + " FROM pg_class t JOIN pg_namespace s ON s.oid = t.relnamespace"
      + " JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum > 0 AND NOT a.attisdropped"
      + " WHERE s.nspname = 'public' AND t.relkind = 'r'"
      + " AND pg_get_serial_sequence(quote_ident(t.relname), a.attname) IS NOT NULL");
    for (const { tbl, col, seq } of sequences) {
      if (!rapport[tbl]) continue;
      await c.query('SELECT setval($1, COALESCE((SELECT MAX(' + ident(col) + ') FROM ' + ident(tbl) + '), 0) + 1, false)', [seq]);
    }

    await c.query('INSERT INTO app_copie_beta (par, tables) VALUES ($1, $2)', [acteur || null, rapport]);
    await c.query('COMMIT');
    await source.query('COMMIT');
    return rapport;
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    await source.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    c.release();
    await source.end().catch(() => {});
  }
}

async function derniereCopie(db) {
  if (!estBeta() || !db) return null;
  try {
    const { rows } = await db.query('SELECT le, par FROM app_copie_beta ORDER BY le DESC LIMIT 1');
    return rows[0] || null;
  } catch (e) { return null; }
}

// Au demarrage : une beta qui n'a encore jamais recopie prend la prod. Ensuite,
// plus jamais toute seule — ce qu'on a saisi pour un essai ne doit pas
// disparaitre a un redeploiement.
async function recopierSiJamaisFait({ db, ssl }) {
  if (!copiePossible() || !db) return;
  await creerJournal(db);
  if (await derniereCopie(db)) return;
  console.log('  🧪 BETA — première mise en route : recopie des données de la prod…');
  const r = await copierDepuisProd({ cible: db, ssl, acteur: 'mise en route de la bêta' });
  console.log('  🧪 BETA — recopie faite : ' + Object.keys(r).length + ' table(s), '
    + Object.values(r).reduce((a, b) => a + b, 0) + ' ligne(s)');
}

// ── Le bandeau ──────────────────────────────────────────────────────────────
// Les pages ne sont pas modifiees dans le depot : en beta seulement, le
// serveur glisse une balise <script> dans le HTML qu'il sert. La prod sert
// exactement les memes fichiers qu'avant.
const PAGES = {
  '/': 'index.html',
  '/index.html': 'index.html',
  '/planning': 'planning.html',
  '/planning.html': 'planning.html'
};

// Le bandeau se glisse avant la DERNIÈRE balise </body>. index.html en
// contient une dizaine d'autres, dans les gabarits d'impression écrits en
// chaînes JavaScript : la première est au milieu d'un <script>. Y insérer une
// balise coupait le script en deux, et toute la page tombait — formulaire de
// connexion compris, qui partait alors en POST nu (« Cannot POST / »).
function marquerHtml(html) {
  const s = String(html).replace(/<title>/i, '<title>[BÊTA] ');
  const i = s.toLowerCase().lastIndexOf('</body>');
  if (i < 0) return s;
  return s.slice(0, i) + '<script src="/beta-bandeau.js"></script>' + s.slice(i);
}

function installer(app, { getDb, ssl, qui, estAdmin }) {
  if (!estBeta()) return;

  app.get(Object.keys(PAGES), (req, res, next) => {
    const f = path.join(__dirname, 'public', PAGES[req.path]);
    fs.readFile(f, 'utf8', (err, html) => {
      if (err) return next();
      res.set('Cache-Control', 'no-cache');
      res.type('html').send(marquerHtml(html));
    });
  });

  app.get('/beta-bandeau.js', (req, res) => {
    res.set('Cache-Control', 'no-cache');
    res.sendFile(path.join(__dirname, 'beta-bandeau.js'));
  });

  app.get('/api/beta', async (req, res) => {
    let admin = false;
    try { const uid = qui(req); admin = !!uid && await estAdmin(uid); } catch (e) {}
    const d = await derniereCopie(getDb());
    res.json({
      ok: true,
      derniereCopie: d,
      peutRecopier: admin && copiePossible(),
      retenus
    });
  });

  let enCours = false;
  app.post('/api/beta/recopier', async (req, res) => {
    if (!copiePossible()) return res.status(404).json({ ok: false, error: 'Recopie non configurée (COPIE_SOURCE_URL)' });
    let uid = null;
    try { uid = qui(req); } catch (e) {}
    if (!uid || !(await estAdmin(uid))) return res.status(403).json({ ok: false, error: 'Réservé aux administrateurs' });
    if (enCours) return res.status(409).json({ ok: false, error: 'Une recopie est déjà en cours' });
    enCours = true;
    try {
      const r = await copierDepuisProd({ cible: getDb(), ssl, acteur: uid });
      res.json({ ok: true, tables: r });
    } catch (e) {
      console.error('  🧪 BETA — recopie impossible :', e.message);
      res.status(500).json({ ok: false, error: e.message });
    } finally { enCours = false; }
  });

  console.log('  🧪 ESPACE BÊTA — aucun SMS, mail, paiement ni ticket ne quitte cette instance');
  console.log(copiePossible()
    ? '  🧪 Recopie de la prod possible (COPIE_SOURCE_URL)'
    : '  🧪 Pas de COPIE_SOURCE_URL : la bêta garde ses propres données');
  if (process.env.SCANS_CLE) {
    console.warn('  ⚠️  BETA — SCANS_CLE est posée : elle ne devrait vivre qu\'en prod.');
  }
}

module.exports = {
  estBeta, copiePossible, retenir, masquer, stripeAutorise, retenus,
  copierDepuisProd, recopierSiJamaisFait, derniereCopie, marquerHtml,
  installer, EXCLUES
};
