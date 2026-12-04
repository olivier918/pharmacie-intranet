/* ════════════════════════════════════════════════════════════════════════════
   Module VACCINATION — le rappel vaccinal en trois gestes.

   On choisit le patient, on choisit le délai (1, 2, 4 ou 6 mois), on valide :
   un SMS est programmé à cette échéance, et il part tout seul à 8 h 30 — c'est
   le serveur qui envoie (sms-programmes.js), qu'un poste soit allumé ou non.

   Ce module n'envoie rien lui-même et n'a pas de collection à lui. Il pose une
   ligne dans `smsProg`, la même que le module SMS : le rappel apparaît donc
   aussi dans la liste générale des SMS programmés, s'y annule de la même façon,
   et rejoint l'historique des SMS une fois parti.

   LE TEXTE NE NOMME PAS LE VACCIN. C'est le modèle « Rappel de vaccination » du
   Back Office, relu à chaque ouverture : un écran de téléphone verrouillé ne
   doit rien révéler de plus que « rappel de vaccination ».

   Préfixe `vc` / `vc-` : rien ici ne touche à l'existant.
   ════════════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  const E = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));

  // Les collections ne sont pas sur `window` (piège n°8) : on passe par le
  // résolveur, et on le rappelle À CHAQUE FOIS — la resynchronisation remplace
  // les tableaux toutes les huit secondes (piège n°5).
  const vcColl = n => {
    const r = (typeof window._collRef === 'function') ? window._collRef(n) : null;
    return Array.isArray(r) ? r : [];
  };
  const vcUser = () => (typeof currentUser !== 'undefined' && currentUser) ? currentUser : null;

  const VC_DELAIS = [1, 2, 4, 6];
  const VC_TPL_ID = 'tpl:vaccin';
  // Repli si le modèle a été supprimé du Back Office : le même texte que
  // celui d'usine, pour que le geste reste possible.
  const VC_TPL_REPLI = 'Bonjour {prenom}, il est temps de faire votre rappel de vaccination. '
    + 'Nous vous accueillons sans rendez-vous. Pharmacie du Centre - 02 31 52 15 71';

  // ── Le calcul de l'échéance ───────────────────────────────────────────────
  // Des mois du CALENDRIER, pas des tranches de trente jours : « dans six
  // mois » le 15 mars, c'est le 15 septembre. Un 31 qui n'existe pas dans le
  // mois d'arrivée se replie sur le dernier jour, au lieu de déborder sur le
  // mois suivant comme le ferait `setMonth`.
  //
  // Date LOCALE de bout en bout : `toISOString()` donnerait la veille (piège n°3).
  function vcIso(d) {
    const p = n => String(n).padStart(2, '0');
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }
  function vcEcheance(mois, base) {
    const b = base || new Date();
    const d = new Date(b.getFullYear(), b.getMonth() + mois, 1, 12);
    const dernier = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    d.setDate(Math.min(b.getDate(), dernier));
    return vcIso(d);
  }
  // Deux formes de date de naissance cohabitent dans l'annuaire (AAAA-MM-JJ et
  // JJ/MM/AAAA) : on n'en interprète aucune, on affiche ce qu'on reconnaît.
  function vcNe(v) {
    const n = (typeof window.ptNaiss === 'function') ? window.ptNaiss(v) : null;
    return n ? n.split('-').reverse().join('/') : '';
  }
  function vcFr(iso) {
    return iso ? new Date(iso + 'T12:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) : '';
  }

  // ── Le texte ──────────────────────────────────────────────────────────────
  // Le prénom passe en alphabet latin simple : un seul caractère hors GSM-7
  // ferait tomber le SMS de 160 à 70 caractères, donc deux crédits au lieu d'un.
  function vcAscii(t) {
    return String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/[^A-Za-z0-9 '\-]/g, '').trim();
  }
  function vcTexte(prenom) {
    const t = vcColl('smsTemplates').find(x => x && x.id === VC_TPL_ID);
    const brut = (t && t.text) || VC_TPL_REPLI;
    const p = vcAscii(prenom);
    const s = p ? brut.replace(/\{prenom\}/g, p) : brut.replace(/\s*\{prenom\}/g, '');
    return (typeof smsPlain === 'function') ? smsPlain(s) : s;
  }

  // ── L'état de la fenêtre ──────────────────────────────────────────────────
  // On retient l'IDENTIFIANT du patient, jamais l'objet : la fenêtre reste
  // ouverte bien plus de huit secondes, et la fiche est relue à la validation.
  let vcRes = [];            // résultats de recherche : un gestionnaire ne reçoit qu'un indice
  let vcPatId = null;
  let vcDelai = null;
  let vcJour = null;         // réponse du serveur pour l'échéance choisie
  let vcListe = [];          // rappels affichés, pour l'annulation par indice

  function vcPatient(id) {
    return id == null ? null : (vcColl('patients').find(p => p && p.id === id) || null);
  }

  window.vcOuvrir = function () {
    if (!vcUser()) { alert('Veuillez vous identifier avec votre code PIN.'); return; }
    vcPatId = null; vcDelai = null; vcJour = null; vcRes = [];
    const q = document.getElementById('vc-q'); if (q) q.value = '';
    const tx = document.getElementById('vc-texte'); if (tx) { tx.value = ''; delete tx.dataset.touche; }
    const te = document.getElementById('vc-tel'); if (te) te.value = '';
    const er = document.getElementById('vc-err'); if (er) er.textContent = '';
    vcRendFenetre();
    document.getElementById('vc-ov').classList.add('open');
    setTimeout(function () { if (q) q.focus(); }, 60);
  };
  window.vcFermer = function () { document.getElementById('vc-ov').classList.remove('open'); };

  window.vcChercher = function () {
    const q = String((document.getElementById('vc-q') || {}).value || '').trim().toLowerCase();
    vcRes = q.length < 2 ? [] : vcColl('patients').filter(function (p) {
      return p && ((p.nom || '') + ' ' + (p.prenom || '')).toLowerCase().indexOf(q) >= 0;
    }).slice(0, 30);
    const el = document.getElementById('vc-res'); if (!el) return;
    el.innerHTML = q.length < 2
      ? '<div class="vc-vide">Tapez les premières lettres du nom.</div>'
      : (vcRes.length
          ? vcRes.map(function (p, i) {
              return '<button type="button" class="vc-r" onmousedown="vcChoisir(' + i + ')">'
                + '<b>' + E(p.nom) + '</b> ' + E(p.prenom)
                + (vcNe(p.dob) ? ' <span class="vc-s">· né(e) le ' + E(vcNe(p.dob)) + '</span>' : '')
                + '<span class="vc-s vc-r-tel">' + (p.tel ? E(p.tel) : 'pas de mobile') + '</span></button>';
            }).join('')
          : '<div class="vc-vide">Aucun patient à ce nom dans l’annuaire. Créez d’abord sa fiche dans le Back Office.</div>');
  };

  window.vcChoisir = function (i) {
    const p = vcRes[i]; if (!p) return;
    vcPatId = p.id;
    const te = document.getElementById('vc-tel'); if (te) te.value = p.tel || '';
    const tx = document.getElementById('vc-texte');
    if (tx && !tx.dataset.touche) tx.value = vcTexte(p.prenom);
    vcRendFenetre();
  };
  window.vcChanger = function () {
    vcPatId = null;
    vcRendFenetre();
    const q = document.getElementById('vc-q'); if (q) { q.focus(); window.vcChercher(); }
  };

  window.vcDelaiChoisi = function (i) {
    const m = VC_DELAIS[i]; if (!m) return;
    vcDelai = m; vcJour = null;
    vcRendFenetre();
    vcDemanderJour(vcEcheance(m));
  };

  // Le serveur décide du jour réel : un rappel qui tomberait un dimanche ou un
  // jour férié part le jour d'ouverture suivant. On l'interroge plutôt que de
  // recopier ici le calcul des fêtes mobiles.
  async function vcDemanderJour(demande) {
    try {
      const j = await fetch('/api/sms-prog/jour?date=' + demande).then(r => r.json());
      if (j && j.ok && j.demande === demande) { vcJour = j; vcRendFenetre(); }
      return vcJour;
    } catch (e) { return null; }
  }

  window.vcMajTexte = function () {
    const tx = document.getElementById('vc-texte'); if (tx) tx.dataset.touche = '1';
    vcRendCompte();
  };
  function vcRendCompte() {
    const tx = document.getElementById('vc-texte'), c = document.getElementById('vc-cpt');
    if (!tx || !c) return;
    const s = (typeof smsSegments === 'function') ? smsSegments(tx.value) : null;
    c.textContent = s && s.parts ? s.len + ' car. · ' + s.parts + ' SMS' + (s.uni ? ' (Unicode)' : '') : '';
  }

  function vcRendFenetre() {
    const p = vcPatient(vcPatId);
    const ch = document.getElementById('vc-choix'), rech = document.getElementById('vc-rech');
    if (ch && rech) {
      rech.style.display = p ? 'none' : '';
      ch.style.display = p ? '' : 'none';
      if (p) ch.innerHTML = '<div><b>' + E(p.nom) + '</b> ' + E(p.prenom)
        + (vcNe(p.dob) ? ' <span class="vc-s">· né(e) le ' + E(vcNe(p.dob)) + '</span>' : '')
        + '</div><button type="button" class="btn bs sm" onclick="vcChanger()">Changer</button>';
    }
    const d = document.getElementById('vc-delais');
    if (d) d.innerHTML = VC_DELAIS.map(function (m, i) {
      return '<button type="button" class="vc-d' + (m === vcDelai ? ' on' : '') + '" onclick="vcDelaiChoisi(' + i + ')">'
        + m + ' mois</button>';
    }).join('');
    const quand = document.getElementById('vc-quand');
    if (quand) {
      if (!vcDelai) quand.textContent = '';
      else {
        const dem = vcEcheance(vcDelai);
        quand.innerHTML = (vcJour && vcJour.ferme)
          ? 'Le ' + E(vcFr(dem)) + ' est un ' + E(vcJour.motif) + ' : le SMS partira le <b>' + E(vcFr(vcJour.retenu)) + '</b> à 8 h 30.'
          : 'Le SMS partira le <b>' + E(vcFr(vcJour ? vcJour.retenu : dem)) + '</b> à 8 h 30.';
      }
    }
    vcRendCompte();
  }

  // ── Programmer ────────────────────────────────────────────────────────────
  window.vcProgrammer = async function () {
    const er = document.getElementById('vc-err');
    const refus = m => { if (er) er.textContent = m; };
    if (!vcUser()) return refus('Identifiez-vous avec votre code PIN.');
    if (!vcPatId) return refus('Choisissez le patient.');
    if (!vcDelai) return refus('Choisissez le délai du rappel.');
    const tel = String((document.getElementById('vc-tel') || {}).value || '').trim();
    if (typeof smsMsisdn === 'function' && !smsMsisdn(tel)) return refus('Ce numéro n’est pas un mobile français (06 ou 07).');
    const texte = String((document.getElementById('vc-texte') || {}).value || '').trim();
    if (!texte) return refus('Le message est vide.');

    const btn = document.getElementById('vc-go'); if (btn) btn.disabled = true;
    try {
      const demande = vcEcheance(vcDelai);
      // Sans le jour retenu, on n'écrit rien : le serveur enverrait sinon un
      // dimanche, puisqu'il part de la date posée sur la ligne.
      const j = (vcJour && vcJour.demande === demande) ? vcJour : await vcDemanderJour(demande);
      if (!j || !j.retenu) return refus('Serveur injoignable : rappel non programmé. Réessayez.');

      // APRÈS l'attente, on relit tout (piège n°5) : la fiche et la liste.
      const p = vcPatient(vcPatId);
      if (!p) return refus('Ce patient n’est plus dans l’annuaire.');
      // Numéro saisi ou corrigé à la volée : il rejoint la fiche, retrouvée par
      // son identifiant — jamais par le nom, qui confondrait deux homonymes.
      if (tel && tel !== (p.tel || '')) { p.tel = tel; p.updatedAt = Date.now(); }
      const u = vcUser();
      vcColl('smsProg').unshift({
        id: 'sp:' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
        nom: p.nom || '', prenom: p.prenom || '', tel: tel, text: texte,
        date: j.retenu, demande: demande, tag: 'vaccination',
        patientId: p.id, delaiMois: vcDelai,
        par: (u && u.id) || null, cree: Date.now(),
        sentAt: null, essais: 0, erreur: null, annule: false, updatedAt: Date.now()
      });
      // Le journal dit le geste, jamais pour qui (données de santé).
      if (typeof logAction === 'function') logAction('Rappel vaccinal programmé', 'dans ' + vcDelai + ' mois');
      // Une création : pas de débounce (piège n°6).
      if (typeof saveNow === 'function') saveNow(); else if (typeof schedSave === 'function') schedSave();
      window.vcFermer();
      window.vcRender();
      if (typeof renderSmsProg === 'function') { try { renderSmsProg(); } catch (e) {} }
      vcToast('Rappel programmé pour ' + (p.prenom || '') + ' ' + (p.nom || '') + ' — ' + vcFr(j.retenu) + '.');
    } finally { if (btn) btn.disabled = false; }
  };

  // ── La liste ──────────────────────────────────────────────────────────────
  function vcRappels() {
    return vcColl('smsProg').filter(r => r && r.tag === 'vaccination');
  }
  window.vcRender = function () {
    const host = document.getElementById('vc-liste'); if (!host) return;
    const tous = vcRappels();
    vcListe = tous.filter(r => !r.sentAt && !r.annule)
      .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
    const partis = tous.filter(r => r.sentAt).sort((a, b) => String(b.sentAt).localeCompare(String(a.sentAt))).slice(0, 8);
    const nb = document.getElementById('vc-nb');
    if (nb) nb.textContent = vcListe.length ? '(' + vcListe.length + ')' : '';
    const ligne = (r, i, aVenir) => '<div class="vc-l' + ((r.essais || 0) > 0 && !r.sentAt ? ' vc-echec' : '') + '">'
      + '<div class="vc-l-t"><b>' + E(r.nom) + '</b> ' + E(r.prenom)
      + '<div class="vc-s">' + (aVenir
          ? 'Départ le ' + E(vcFr(r.date)) + ' à 8 h 30' + (r.delaiMois ? ' · rappel à ' + r.delaiMois + ' mois' : '')
          : 'Parti le ' + E(new Date(r.sentAt).toLocaleDateString('fr-FR')))
      + ((r.essais || 0) > 0 && !r.sentAt ? ' · échec d’envoi : ' + E(r.erreur || '') : '')
      + '</div></div>'
      + (aVenir ? '<button type="button" class="btn bs sm" onclick="vcAnnuler(' + i + ')">Annuler</button>' : '')
      + '</div>';
    host.innerHTML = (vcListe.length
        ? vcListe.map((r, i) => ligne(r, i, true)).join('')
        : '<div class="vc-vide">Aucun rappel vaccinal en attente.</div>')
      + (partis.length ? '<div class="vc-h">Partis récemment</div>' + partis.map(r => ligne(r, 0, false)).join('') : '');
  };
  window.vcAnnuler = function (i) {
    const r = vcListe[i]; if (!r) return;
    // La confirmation et l'écriture restent celles du module SMS : une seule
    // façon d'annuler un SMS programmé, où qu'on le fasse.
    if (typeof window.annulerSmsProg === 'function') window.annulerSmsProg(r.id);
    window.vcRender();
  };

  function vcToast(t) {
    if (typeof window.toast === 'function') { window.toast(t); return; }
    const el = document.getElementById('vc-toast'); if (!el) return;
    el.textContent = t; el.style.display = 'block';
    clearTimeout(vcToast._t); vcToast._t = setTimeout(function () { el.style.display = 'none'; }, 3500);
  }

  // ── Gabarits ──────────────────────────────────────────────────────────────
  const VC_CSS = `
  .vc-wrap{max-width:820px}
  .vc-bar{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:12px}
  .vc-title{font-weight:800;color:var(--g-dark);font-size:1.05rem;display:flex;align-items:center;gap:8px}
  .vc-grow{flex:1}
  .vc-s{font-size:.78rem;color:var(--gray-500)}
  .vc-h{font-size:.74rem;font-weight:700;letter-spacing:.05em;text-transform:uppercase;color:var(--gray-500);margin:18px 0 8px}
  .vc-vide{padding:18px 8px;text-align:center;color:var(--gray-500);font-size:.86rem;line-height:1.55}
  .vc-l{display:flex;align-items:center;gap:10px;border:1px solid var(--gray-200);border-radius:10px;
    padding:9px 13px;margin-bottom:7px;background:#fff}
  .vc-l.vc-echec{background:var(--red-pale)}
  .vc-l-t{flex:1;min-width:0}
  .vc-r{display:flex;align-items:baseline;gap:6px;width:100%;text-align:left;border:1px solid var(--gray-200);
    border-radius:8px;background:#fff;padding:8px 11px;margin-bottom:5px;cursor:pointer;font:inherit;flex-wrap:wrap}
  .vc-r:hover,.vc-r.kb-on{border-color:var(--g-border);background:var(--g-pale)}
  .vc-r-tel{margin-left:auto}
  #vc-choix{display:flex;align-items:center;gap:10px;justify-content:space-between;background:var(--g-pale);
    border:1px solid var(--g-border);border-radius:8px;padding:8px 12px}
  #vc-delais{display:flex;gap:8px;flex-wrap:wrap}
  .vc-d{flex:1;min-width:84px;border:1px solid var(--gray-200);border-radius:9px;background:#fff;
    padding:10px 8px;font:inherit;font-weight:700;cursor:pointer;color:var(--gray-700)}
  .vc-d.on{background:var(--g-dark);border-color:var(--g-dark);color:#fff}
  #vc-quand{font-size:.82rem;color:var(--gray-700);margin-top:8px;min-height:1.2em}
  #vc-res{max-height:34vh;overflow-y:auto;margin-top:6px}
  #vc-texte{width:100%;min-height:92px}
  #vc-toast{display:none;position:fixed;left:50%;bottom:24px;transform:translateX(-50%);background:#1D5C3A;color:#fff;
    padding:10px 16px;border-radius:9px;font-size:.88rem;z-index:3000;max-width:calc(100vw - 32px)}
  `;

  const VC_SECTION =
    '<div class="vc-wrap">'
    + '<div class="card">'
    +   '<div class="vc-bar"><div class="vc-title"><svg class="ico"><use href="#ic-vc-seringue"></use></svg>'
    +     ' Rappels vaccinaux <span id="vc-nb" style="color:var(--gray-500);font-weight:600"></span></div>'
    +   '<span class="vc-grow"></span>'
    +   '<button class="btn bp sm" data-rc="neuf" onclick="vcOuvrir()">'
    +     '<svg class="ico"><use href="#ic-vc-seringue"></use></svg> Rappel vaccinal</button></div>'
    +   '<div class="vc-s" style="margin-bottom:12px;line-height:1.55">Le SMS part tout seul à 8 h 30 le jour '
    +     'prévu — ou le jour d’ouverture suivant si l’officine est fermée. Il figure aussi dans '
    +     '<b>SMS patients → SMS programmés</b>, où il s’annule de la même façon.</div>'
    +   '<div id="vc-liste"></div>'
    + '</div></div>';

  const VC_FENETRE =
    '<div class="overlay" id="vc-ov"><div class="mbox" style="max-width:560px">'
    + '<h3><svg class="ico"><use href="#ic-vc-seringue"></use></svg> Rappel vaccinal</h3>'
    + '<div class="fg" style="margin-bottom:.9rem"><label>Patient <span class="req">*</span></label>'
    +   '<div id="vc-rech"><input id="vc-q" placeholder="Nom du patient…" autocomplete="off" oninput="vcChercher()">'
    +     '<div id="vc-res" class="kb-liste"></div></div>'
    +   '<div id="vc-choix" style="display:none"></div></div>'
    + '<div class="fg" style="margin-bottom:.9rem"><label>Mobile <span class="req">*</span></label>'
    +   '<input id="vc-tel" type="tel" placeholder="06 12 34 56 78" autocomplete="off"></div>'
    + '<div class="fg" style="margin-bottom:.9rem"><label>Rappel dans <span class="req">*</span></label>'
    +   '<div id="vc-delais"></div><div id="vc-quand"></div></div>'
    + '<div class="fg"><label>Message <span id="vc-cpt" class="vc-s" style="font-weight:400"></span></label>'
    +   '<textarea id="vc-texte" oninput="vcMajTexte()"></textarea></div>'
    + '<div id="vc-err" style="color:var(--red);font-size:.82rem;min-height:1.2em;margin-top:6px"></div>'
    + '<div style="display:flex;gap:8px;margin-top:.6rem">'
    +   '<button class="btn bp" id="vc-go" onclick="vcProgrammer()"><svg class="ico"><use href="#ic-valider"></use></svg> Programmer le SMS</button>'
    +   '<button class="btn bs" onclick="vcFermer()">Annuler</button></div>'
    + '</div></div><div id="vc-toast" role="status"></div>';

  const VC_ICONE =
    '<svg xmlns="http://www.w3.org/2000/svg" style="display:none"><symbol id="ic-vc-seringue" viewBox="0 0 24 24">'
    + '<g fill="none" stroke="#1565C0" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">'
    + '<path d="M14.5 4.5l5 5" /><path d="M17 7l-9.5 9.5-3 .5.5-3L14.5 4.5" fill="#1565C0" fill-opacity="0.14"/>'
    + '<path d="M11 8l1.5 1.5M9 10l1.5 1.5M7 12l1.5 1.5"/><path d="M4.5 19.5l2-2"/><path d="M19 3l2 2"/></g></symbol></svg>';

  function vcInject() {
    if (document.getElementById('vc-css')) return;
    const st = document.createElement('style');
    st.id = 'vc-css'; st.textContent = VC_CSS;
    document.head.appendChild(st);
    document.body.insertAdjacentHTML('beforeend', VC_ICONE + VC_FENETRE);
    document.querySelectorAll('#vc-ov').forEach(o => o.addEventListener('click', e => { if (e.target === o) window.vcFermer(); }));

    const ref = document.querySelector('.sb-item[data-sec="formulaires"]')
             || document.querySelector('.sb-item[data-sec="sms"]');
    if (ref && !document.querySelector('.sb-item[data-sec="vaccination"]')) {
      const b = document.createElement('button');
      b.className = 'sb-item';
      b.setAttribute('data-sec', 'vaccination');
      b.setAttribute('onclick', "showSec('vaccination',this);vcRender()");
      b.innerHTML = '<svg class="ico sb-ico"><use href="#ic-vc-seringue"></use></svg>'
        + '<span class="sb-label">Vaccination</span>';
      ref.insertAdjacentElement('afterend', b);
    }
    const secRef = document.getElementById('sec-formulaires') || document.getElementById('sec-sms');
    if (secRef && !document.getElementById('sec-vaccination')) {
      const sec = document.createElement('section');
      sec.id = 'sec-vaccination'; sec.className = 'sec';
      sec.innerHTML = VC_SECTION;
      secRef.parentNode.appendChild(sec);
      window.vcRender();
      if (typeof window.rcInfobulles === 'function') window.rcInfobulles();
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', vcInject);
  else vcInject();

  // Exposées pour les essais.
  window.vcEcheance = vcEcheance;
  window.vcTexte = vcTexte;
  window.VC_DELAIS = VC_DELAIS;
}());
