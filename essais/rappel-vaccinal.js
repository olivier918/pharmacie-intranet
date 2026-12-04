// LE RAPPEL VACCINAL — un SMS programmé à 1, 2, 4 ou 6 mois.
// node essais/rappel-vaccinal.js
//
// CE QUI SE JOUE. Un rappel qui part au mauvais jour, à la mauvaise personne,
// ou jamais, et rien ne le signale : le patient n'est simplement pas revenu.
// Cet essai exécute le VRAI module (public/vc-module.js) contre une page de
// poche, et garde :
//   1. l'échéance — des mois du calendrier, sans débordement le 31 ;
//   2. le jour retenu par le serveur (dimanche, férié) est celui qu'on écrit ;
//   3. la ligne atterrit dans la collection TELLE QU'ELLE EST APRÈS l'attente
//      (la resynchronisation la remplace toutes les huit secondes) ;
//   4. le texte ne nomme pas de vaccin, et reste en GSM-7 ;
//   5. l'écran se dessine pour de vrai, et chaque onclick a sa fonction.
const fs = require('fs'), path = require('path'), vm = require('vm');
const racine = path.join(__dirname, '..');
const src = fs.readFileSync(path.join(racine, 'public', 'vc-module.js'), 'utf8');
const idx = fs.readFileSync(path.join(racine, 'public', 'index.html'), 'utf8');

let ok = 0, ko = 0;
const t = (n, c) => { c ? (ok++, console.log('  ✓ ' + n)) : (ko++, console.log('  ✗ ' + n)); };

// ── Une page de poche ───────────────────────────────────────────────────────
function page(donnees) {
  const els = {};
  const el = (id) => els[id] || (els[id] = {
    id, value: '', innerHTML: '', textContent: '', style: {}, dataset: {}, disabled: false,
    classList: { _s: new Set(), add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); }, contains(c) { return this._s.has(c); } },
    focus() {}, addEventListener() {}
  });
  const journal = { saveNow: 0, actions: [], fetch: [] };
  const colls = donnees;
  const ctx = {
    console, Date, Math, String, Array, Object, JSON, Promise, setTimeout: (f) => f(), clearTimeout() {},
    document: {
      readyState: 'complete',
      getElementById: (id) => (/^vc-/.test(id) ? el(id) : null),
      querySelector: () => null, querySelectorAll: () => [],
      createElement: () => ({ setAttribute() {}, style: {} }),
      head: { appendChild() {} },
      body: { insertAdjacentHTML() {} }
    },
    currentUser: { id: 'OF' },
    alert() {},
    saveNow() { journal.saveNow++; },
    logAction(a, d) { journal.actions.push(a + ' | ' + d); },
    smsMsisdn: (t) => (/^0[67]\d{8}$/.test(String(t).replace(/\s/g, '')) ? '33' + String(t).replace(/\s/g, '').slice(1) : null),
    smsPlain: (s) => s, smsSegments: (s) => ({ len: s.length, parts: s ? 1 : 0, uni: false }),
    ptNaiss: (v) => { const m = String(v || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[0] : null; },
    // Le serveur : un 2027-03-07 (dimanche) glisse au lundi 8.
    fetch: async (u) => {
      journal.fetch.push(u);
      const d = u.split('date=')[1];
      if (ctx._pendantAttente) ctx._pendantAttente();
      const ferme = d === '2027-03-07';
      return { json: async () => ({ ok: true, demande: d, ferme, retenu: ferme ? '2027-03-08' : d, motif: ferme ? 'dimanche' : null }) };
    }
  };
  ctx.window = ctx;
  ctx._collRef = (n) => colls[n];
  vm.createContext(ctx);
  // La recherche commune (rechPlat / rechCorrespond) est prise dans la page.
  const d0 = idx.indexOf('function rechPlat('), d1 = idx.indexOf('window.rechPlat=rechPlat', d0);
  vm.runInContext(idx.slice(d0, d1), ctx);
  vm.runInContext(src, ctx);
  return { ctx, el, journal, colls };
}

(async () => {
  console.log('\nLE RAPPEL VACCINAL — un SMS programmé à 1, 2, 4 ou 6 mois\n');
  const base = page({ patients: [], smsProg: [], smsTemplates: [] });
  const ech = base.ctx.vcEcheance;
  const J = (a, m, j) => new Date(a, m - 1, j, 10);

  // ── 1. L'échéance ─────────────────────────────────────────────────────────
  console.log('L’échéance, en mois du calendrier');
  t('les quatre délais proposés sont 1, 2, 4 et 6 mois', JSON.stringify(Array.from(base.ctx.VC_DELAIS)) === '[1,2,4,6]');
  t('15 mars + 6 mois = 15 septembre', ech(6, J(2027, 3, 15)) === '2027-09-15');
  t('LE 31 JANVIER + 1 MOIS NE DÉBORDE PAS EN MARS — 28 février', ech(1, J(2027, 1, 31)) === '2027-02-28');
  t('... et 29 février une année bissextile', ech(1, J(2028, 1, 31)) === '2028-02-29');
  t('31 août + 6 mois = 28 février', ech(6, J(2026, 8, 31)) === '2027-02-28');
  t('décembre + 1 mois passe l’année', ech(1, J(2026, 12, 4)) === '2027-01-04');
  t('31 octobre + 4 mois = dernier jour de février', ech(4, J(2026, 10, 31)) === '2027-02-28');
  // Minuit local : là où toISOString() rendait la veille (piège n°3).
  t('à minuit pile, c’est bien le jour local', ech(2, new Date(2027, 0, 5, 0, 0, 0)) === '2027-03-05');

  // ── 2. Le texte ───────────────────────────────────────────────────────────
  console.log('\nLe texte');
  const tpl = { id: 'tpl:vaccin', text: 'Bonjour {prenom}, il est temps de faire votre rappel de vaccination. Pharmacie du Centre' };
  const pt = page({ patients: [], smsProg: [], smsTemplates: [tpl] });
  t('le modèle du Back Office est repris, prénom posé', pt.ctx.vcTexte('Marie') === 'Bonjour Marie, il est temps de faire votre rappel de vaccination. Pharmacie du Centre');
  t('LE PRÉNOM PERD SES ACCENTS — un seul caractère hors GSM-7 coûte un crédit', pt.ctx.vcTexte('Zoë-Hélène').indexOf('Zoe-Helene,') > 0);
  t('sans prénom, ni marqueur ni virgule orpheline', pt.ctx.vcTexte('') === 'Bonjour, il est temps de faire votre rappel de vaccination. Pharmacie du Centre');
  const repli = page({ patients: [], smsProg: [], smsTemplates: [] }).ctx.vcTexte('Marie');
  t('modèle supprimé : le texte d’usine reste disponible', /rappel de vaccination/.test(repli) && /Marie/.test(repli));
  t('LE TEXTE D’USINE NE NOMME AUCUN VACCIN',
    !/grippe|covid|hpv|dtp|zona|pneumo|m[ée]ningo|t[ée]tanos|h[ée]patite/i.test(repli));

  // ── 3. Programmer, pour de vrai ───────────────────────────────────────────
  console.log('\nProgrammer');
  const P = () => ({ id: 'pt:DURAND|MARIE#1950-02-03', nom: 'DURAND', prenom: 'Marie', dob: '1950-02-03', tel: '', updatedAt: 1 });
  const pg = page({ patients: [P()], smsProg: [], smsTemplates: [tpl] });
  const c = pg.ctx;
  c.vcOuvrir();
  t('la fenêtre s’ouvre', pg.el('vc-ov').classList.contains('open'));
  await c.vcProgrammer();
  t('sans patient : refus, rien d’écrit', /patient/.test(pg.el('vc-err').textContent) && pg.colls.smsProg.length === 0);
  pg.el('vc-q').value = 'dur';
  c.vcChercher();
  t('la recherche trouve le patient', /DURAND/.test(pg.el('vc-res').innerHTML));
  t('UN GESTIONNAIRE NE REÇOIT QU’UN INDICE', /onmousedown="vcChoisir\(0\)"/.test(pg.el('vc-res').innerHTML) && !/vcChoisir\('/.test(pg.el('vc-res').innerHTML));
  c.vcChoisir(0);
  t('le texte est prérempli avec le prénom', /Bonjour Marie,/.test(pg.el('vc-texte').value));
  t('AUCUN DÉLAI N’EST CHOISI D’AVANCE', !/class="vc-d on"/.test(pg.el('vc-delais').innerHTML));
  await c.vcProgrammer();
  t('sans délai : refus', /délai/.test(pg.el('vc-err').textContent) && pg.colls.smsProg.length === 0);
  pg.el('vc-tel').value = '06 12 34 56 78';

  // Le délai choisi aujourd'hui « 7 janvier 2027 + 2 mois » tombe un dimanche.
  const VraiDate = Date;
  const fige = new VraiDate(2027, 0, 7, 10).getTime();
  c.Date = class extends VraiDate { constructor(...a) { super(...(a.length ? a : [fige])); } static now() { return fige; } };
  vm.runInContext('Date = window.Date', c);
  c.vcDelaiChoisi(1);   // 2 mois
  await new Promise(r => setImmediate(r));
  t('le jour retenu par le serveur est annoncé', /lundi 8 mars 2027/.test(pg.el('vc-quand').innerHTML) && /dimanche/.test(pg.el('vc-quand').innerHTML));

  // LA RESYNCHRONISATION REMPLACE LES COLLECTIONS pendant l'attente du serveur.
  // Le choix du délai pose une première question au serveur ; on valide sans
  // attendre sa réponse, et c'est PENDANT la seconde question, celle de la
  // validation, que la collection est remplacée.
  const ancienne = pg.colls.smsProg;
  let appels = 0;
  c._pendantAttente = () => {
    if (++appels !== 2) return;
    pg.colls.smsProg = [{ id: 'sp:autre', tag: 'programme', date: '2027-02-01' }];
    pg.colls.patients = [P()];
  };
  c.vcDelaiChoisi(1);
  await c.vcProgrammer();
  t('l’essai a bien remplacé la collection PENDANT la validation', appels >= 2);
  const ligne = pg.colls.smsProg.find(r => r.tag === 'vaccination');
  t('LA LIGNE EST DANS LA COLLECTION D’APRÈS LA RESYNCHRONISATION', !!ligne && pg.colls.smsProg.length === 2);
  t('... et pas dans l’ancienne, que plus personne ne lit', !ancienne.some(r => r.tag === 'vaccination'));
  t('LA DATE ÉCRITE EST CELLE RETENUE PAR LE SERVEUR (lundi), pas le dimanche', ligne && ligne.date === '2027-03-08' && ligne.demande === '2027-03-07');
  t('le rappel est étiqueté « vaccination »', ligne && ligne.tag === 'vaccination');
  t('il porte l’identifiant du patient — la voie qui ne se trompe pas', ligne && ligne.patientId === 'pt:DURAND|MARIE#1950-02-03');
  t('il porte son délai', ligne && ligne.delaiMois === 2);
  t('il attend son départ, comme toute ligne programmée',
    ligne && ligne.sentAt === null && ligne.annule === false && ligne.essais === 0 && ligne.updatedAt > 0);
  t('le numéro saisi rejoint la fiche — celle d’APRÈS la resynchronisation',
    pg.colls.patients[0].tel === '06 12 34 56 78' && pg.colls.patients[0].updatedAt > 1);
  t('enregistrement immédiat (piège n°6)', pg.journal.saveNow === 1);
  t('LE JOURNAL NE NOMME PAS LE PATIENT', pg.journal.actions.length === 1 && !/DURAND|Marie/.test(pg.journal.actions[0]));
  t('la fenêtre se referme', !pg.el('vc-ov').classList.contains('open'));

  // ── 4. La liste, dessinée ─────────────────────────────────────────────────
  console.log('\nLa liste des rappels');
  const lp = page({ patients: [], smsTemplates: [], smsProg: [
    { id: 'a', tag: 'vaccination', nom: 'B', prenom: 'b', date: '2027-05-01', sentAt: null, annule: false },
    { id: 'b', tag: 'vaccination', nom: 'A', prenom: 'a', date: '2027-03-01', sentAt: null, annule: false },
    { id: 'c', tag: 'vaccination', nom: 'ANNULE', prenom: 'x', date: '2027-02-01', sentAt: null, annule: true },
    { id: 'd', tag: 'programme',   nom: 'AUTRE', prenom: 'x', date: '2027-02-01', sentAt: null, annule: false },
    { id: 'e', tag: 'vaccination', nom: 'PARTI', prenom: 'x', date: '2026-11-01', sentAt: '2026-11-02T07:30:00Z', annule: false }
  ] });
  lp.ctx.vcRender();
  const h = lp.el('vc-liste').innerHTML;
  t('seuls les rappels vaccinaux sont listés', !/AUTRE/.test(h));
  t('un rappel annulé n’y est plus', !/ANNULE/.test(h));
  t('les rappels à venir, du plus proche au plus lointain', h.indexOf('<b>A</b>') > -1 && h.indexOf('<b>A</b>') < h.indexOf('<b>B</b>'));
  t('les rappels partis sont rappelés à part', /Partis récemment/.test(h) && h.indexOf('PARTI') > h.indexOf('Partis récemment'));
  t('le compteur dit 2', lp.el('vc-nb').textContent === '(2)');

  // ── 5. Le câblage ─────────────────────────────────────────────────────────
  console.log('\nLe câblage');
  const noms = new Set();
  for (const m of (src + h).matchAll(/on(?:click|mousedown|input)="([a-zA-Z_]\w*)\(/g)) noms.add(m[1]);
  for (const m of src.matchAll(/onclick',\s*"[^"]*?\b(vc\w+)\(/g)) noms.add(m[1]);
  const manquants = [...noms].filter(n => n !== 'showSec' && typeof base.ctx[n] !== 'function');
  t('CHAQUE GESTIONNAIRE CITÉ EST EXPOSÉ' + (manquants.length ? ' — manque : ' + manquants.join(', ') : ''), manquants.length === 0);
  t('aucune collection lue sur window (piège n°8)', !/window\[['"]|window\.(patients|smsProg|smsTemplates)\b/.test(src));
  t('le module est chargé par la page', /<script src="vc-module\.js"><\/script>/.test(idx));
  t('la resynchronisation redessine la liste', /smsProg=d\.smsProg; if\(window\.vcRender\)/.test(idx));
  t('le bouton porte le raccourci Alt+N', /data-rc="neuf" onclick="vcOuvrir\(\)"/.test(src));

  console.log('\n' + ok + ' vérifications, ' + ko + ' échec(s)\n');
  process.exit(ko ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
