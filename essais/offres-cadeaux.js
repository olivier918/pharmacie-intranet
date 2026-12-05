// LES OFFRES : toutes celles en cours, et le cadeau à réserver.
// node essais/offres-cadeaux.js
//
// CE QUI SE JOUE. Un stock de cadeaux qui part en négatif (deux patients sur le
// dernier), un numéro qui en réserve deux, un formulaire qui reste affiché une
// fois le stock épuisé, ou un nom de patient qui voyage dans une adresse. La
// vraie route est montée et appelée, contre une base de poche qui imite le
// verrou de ligne de PostgreSQL (FOR UPDATE).
const express = require('express');
const of = require('../offres');

let ok = 0, ko = 0;
const t = (n, c) => { c ? (ok++, console.log('  ✓ ' + n)) : (ko++, console.log('  ✗ ' + n)); };

const OFFRE = (code, x) => Object.assign({ code, titre: 'Offre ' + code, mentions: 'Mentions ' + code, empreinte: 'abc',
  largeur: 800, hauteur: 1200, debut: '2020-01-01', fin: '2099-12-31', veille: false, statut: 'publiee',
  cree: '2026-12-01', cadeau_stock: 0, cadeau_libelle: null }, x || {});

// ── La base de poche ────────────────────────────────────────────────────────
function base(offres) {
  const T = offres.slice(), R = [];
  let verrou = Promise.resolve(), libere = null;
  const requete = async (sql, p) => {
    const q = String(sql).replace(/\s+/g, ' ').trim();
    if (/^SELECT .*cadeaux_pris FROM app_offres WHERE statut = 'publiee'/i.test(q)) {
      return { rows: T.filter(o => o.statut === 'publiee').map(o => Object.assign({}, o, { cadeaux_pris: R.filter(r => r.code === o.code).length })) };
    }
    if (/^UPDATE app_offres SET vues/i.test(q)) return { rows: [], rowCount: 1 };
    if (/FROM app_offres WHERE code = \$1 AND statut = 'publiee' FOR UPDATE/i.test(q)) {
      return { rows: T.filter(o => o.code === p[0] && o.statut === 'publiee') };
    }
    if (/^SELECT COUNT\(\*\)::int AS n FROM app_offres_cadeaux/i.test(q)) return { rows: [{ n: R.filter(r => r.code === p[0]).length }] };
    if (/^INSERT INTO app_offres_cadeaux/i.test(q)) {
      if (R.some(r => r.code === p[0] && r.tel === p[2])) return { rows: [], rowCount: 0 };
      R.push({ code: p[0], nom: p[1], tel: p[2] }); return { rows: [], rowCount: 1 };
    }
    return { rows: [], rowCount: 0 };
  };
  return {
    T, R, query: requete,
    // Un client par transaction. Le verrou de ligne est imité grossièrement :
    // un seul « FOR UPDATE » à la fois, rendu au COMMIT ou au ROLLBACK.
    async connect() {
      let tient = false;
      return {
        async query(sql, p) {
          if (/FOR UPDATE/.test(sql)) {
            const avant = verrou; let rendre; verrou = new Promise(r => { rendre = r; });
            await avant; libere = rendre; tient = true;
            await new Promise(r => setTimeout(r, 15));   // la lecture prend du temps
          }
          if (/^(COMMIT|ROLLBACK)$/.test(String(sql).trim()) && tient) { tient = false; libere(); }
          return requete(sql, p);
        },
        release() {}
      };
    }
  };
}

async function monter(db) {
  const app = express();
  of.publiques(app, { getDb: () => db });
  const s = await new Promise(r => { const x = app.listen(0, () => r(x)); });
  return { B: 'http://127.0.0.1:' + s.address().port, s };
}
const reserver = (B, code, nom, tel, extra) => fetch(B + '/offre/cadeau/' + code, {
  method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams(Object.assign({ nom, tel }, extra || {})).toString()
});

(async () => {
  console.log('\nLES OFFRES ET LE CADEAU\n');

  console.log('Le numéro, le nom, le stock');
  t('« 06 12 34 56 78 », « 06.12.34.56.78 » et « +33 6 12 34 56 78 » sont le même numéro',
    of.telNorm('06 12 34 56 78') === '0612345678' && of.telNorm('06.12.34.56.78') === '0612345678'
    && of.telNorm('+33 6 12 34 56 78') === '0612345678' && of.telNorm('0033612345678') === '0612345678');
  t('un numéro incomplet ou fantaisiste est refusé', of.telNorm('06123') === null && of.telNorm('abc') === null && of.telNorm('0012345678') === null);
  t('un nom d’une lettre, ou vide, est refusé ; les espaces sont resserrés',
    of.nomPropre('A') === null && of.nomPropre('   ') === null && of.nomPropre('  Marie   Durand ') === 'Marie Durand');
  t('le stock : négatif ou illisible = pas de cadeau, plafonné à 9 999',
    of.stockCadeau(-3) === 0 && of.stockCadeau('x') === 0 && of.stockCadeau('12') === 12 && of.stockCadeau(1e6) === 9999);
  t('il en reste stock − réservés, jamais moins de zéro',
    of.cadeauxRestants({ cadeau_stock: 5, cadeaux_pris: 2 }) === 3 && of.cadeauxRestants({ cadeau_stock: 2, cadeaux_pris: 5 }) === 0);

  console.log('\nLa page');
  const A = OFFRE('avene', { fin: '2099-01-10', cadeau_stock: 3, cadeaux_pris: 1, cadeau_libelle: 'Une trousse <offerte>' });
  const N = OFFRE('nuxe', { fin: '2099-06-01' });
  let h = of.pageHtml(A, { base: 'https://x', code: 'avene', autres: [N] });
  t('TOUTES LES OFFRES EN COURS : celle du lien, puis les autres', h.indexOf('/offre/i/avene') < h.indexOf('/offre/i/nuxe') && /Une autre offre en cours/.test(h));
  t('« Réservez votre cadeau ! » sous l’offre qui en a', /Réservez votre cadeau !/.test(h) && /action="\/offre\/cadeau\/avene"/.test(h));
  t('... avec le nombre restant', /Plus que 2 cadeaux/.test(h));
  t('... nom et téléphone demandés', /name="nom" required/.test(h) && /name="tel" type="tel" required/.test(h));
  t('pas de formulaire sous l’offre sans cadeau', (h.match(/<form /g) || []).length === 1);
  t('le libellé est échappé', /Une trousse &lt;offerte&gt;/.test(h));
  t('TOUJOURS AUCUN SCRIPT sur la page publique', !/<script/i.test(h) && !/ on[a-z]+=/i.test(h));
  const fini = of.pageHtml(OFFRE('avene', { cadeau_stock: 3, cadeaux_pris: 3 }), { base: 'https://x' });
  t('À LA FIN DU STOCK, L’OPTION NE S’AFFICHE PLUS', !/Réservez votre cadeau/.test(fini) && !/<form /.test(fini));
  const merci = of.pageHtml(A, { base: 'https://x', code: 'avene', cadeau: { code: 'avene', etat: 'ok' } });
  t('après la réservation : un message, et plus de formulaire pour cette offre', /C’est réservé/.test(merci) && !/<form /.test(merci));

  console.log('\nRéserver, pour de vrai');
  const db = base([OFFRE('avene', { cadeau_stock: 2 }), OFFRE('fini', { fin: '2020-01-02', cadeau_stock: 5 }), OFFRE('nuxe')]);
  const { B, s } = await monter(db);
  let r = await reserver(B, 'avene', 'Marie Durand', '06 11 22 33 44');
  const ou = r.headers.get('location') || '';
  t('une réservation répond par une redirection vers la page (POST puis GET)', r.status === 303 && /^\/offre\/avene\?cadeau=ok#cadeau-avene$/.test(ou));
  t('L’ADRESSE NE PORTE NI LE NOM NI LE NUMÉRO', !/Durand|0611|06\+11/.test(ou));
  t('le cadeau est décompté', db.R.length === 1 && db.R[0].tel === '0611223344');
  r = await reserver(B, 'avene', 'Marie Durand', '+33 6 11 22 33 44');
  t('LE MÊME NUMÉRO, AUTREMENT ÉCRIT, NE RÉSERVE PAS DEUX FOIS', /cadeau=deja/.test(r.headers.get('location')) && db.R.length === 1);
  // Deux patients sur le DERNIER cadeau, au même instant.
  const [x, y] = await Promise.all([reserver(B, 'avene', 'Paul Martin', '0622334455'), reserver(B, 'avene', 'Léa Petit', '0633445566')]);
  const etats = [x, y].map(q => (q.headers.get('location').match(/cadeau=(\w+)/) || [])[1]).sort().join(',');
  t('DEUX PATIENTS SUR LE DERNIER CADEAU : un seul l’obtient, l’autre lit « épuisé »', etats === 'epuise,ok' && db.R.length === 2);
  r = await fetch(B + '/offre/avene');
  const page = await r.text();
  t('le stock épuisé, la page ne propose plus de réserver', !/Réservez votre cadeau/.test(page));
  r = await reserver(B, 'fini', 'Anne Roy', '0644556677');
  t('une offre terminée ne prend plus de réservation', /cadeau=epuise/.test(r.headers.get('location')) && db.R.length === 2);
  r = await reserver(B, 'nuxe', 'Anne Roy', '0644556677');
  t('une offre sans cadeau non plus', /cadeau=epuise/.test(r.headers.get('location')) && db.R.length === 2);
  r = await reserver(B, 'avene', 'X', '12');
  t('un nom ou un numéro illisible : « vérifiez »', /cadeau=invalide/.test(r.headers.get('location')));
  const db2 = base([OFFRE('avene', { cadeau_stock: 5 })]);
  const m2 = await monter(db2);
  r = await reserver(m2.B, 'avene', 'Robot', '0655667788', { site: 'http://spam' });
  t('UN ROBOT (champ piège rempli) croit avoir réussi, et rien n’est compté', /cadeau=ok/.test(r.headers.get('location')) && db2.R.length === 0);
  r = await fetch(B + '/offre/nuxe');
  const tout = await r.text();
  t('le lien d’une offre montre aussi les autres en cours', /\/offre\/i\/nuxe/.test(tout) && /\/offre\/i\/avene/.test(tout)
    && tout.indexOf('/offre/i/nuxe') < tout.indexOf('/offre/i/avene'));
  s.close(); m2.s.close();

  console.log('\nCôté équipe');
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'offres.js'), 'utf8');
  t('la liste des réservations exige une session', /app\.get\('\/api\/offres\/cadeaux', async \(req, res\) => \{\s*try \{\s*const moi = await session\(req, res\); if \(!moi\) return;/.test(src));
  t('supprimer une offre efface ses réservations', /DELETE FROM app_offres_cadeaux WHERE code = \$1/.test(src));
  t('un numéro réserve une fois par offre, garanti en base', /CREATE UNIQUE INDEX IF NOT EXISTS app_offres_cadeaux_un ON app_offres_cadeaux \(code, tel\)/.test(src));
  t('« cadeau » ne peut pas être le code d’une offre', of.normCode('cadeau') === '');

  console.log('\n' + ok + ' vérifications, ' + ko + ' échec(s)\n');
  process.exit(ko ? 1 : 0);
})().catch(e => { console.error('ESSAI INTERROMPU :', e); process.exit(1); });
