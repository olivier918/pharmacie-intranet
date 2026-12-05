/* ════════════════════════════════════════════════════════════════════════════
   Module OFFRES — l'affiche, son adresse, et le SMS qui la porte.

   Une opération commerciale, côté officine, c'est trois gestes : déposer
   l'affiche, choisir le jour, envoyer le lien. Cet écran ne fait que ça.

   CE QU'IL NE FAIT PAS, ET POURQUOI. Il n'envoie pas le SMS lui-même. Une
   campagne commerciale vers des patients n'est pas un rappel de vaccination :
   elle suppose un consentement préalable, et la liste des destinataires n'est
   pas la même. L'écran prépare donc le texte, compte les segments, et s'arrête
   là — l'envoi passe par le module SMS, en conscience.

   Préfixe `of` / `of-` : rien ici ne touche à l'existant.
   ════════════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  // L'ADRESSE DE DIFFUSION. C'est elle qui part dans les SMS, et elle vient du
  // SERVEUR (variable OFFRE_BASE_URL), pas d'ici : changer de domaine ne doit
  // pas demander de reécrire une ligne et de pousser une version. Tant qu'elle
  // n'est pas réglée, on diffuse sous l'adresse courante — le lien est valide,
  // il porte seulement le nom du back-office. Le bouton bascule de l'une à
  // l'autre, pour vérifier avant que le DNS ne soit posé.
  let OF_DIFFUSION = '';
  const OF_CLE_HOTE = 'pilot_offre_hote';
  const OF_MAX_PX = 1400;      // côté long de l'affiche servie aux téléphones

  const E = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
  const pad = n => String(n).padStart(2, '0');
  const ofJour = () => { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
  const ofFr = iso => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || '')); return m ? m[3] + '/' + m[2] : ''; };

  let ofListe = [], ofRedacteur = false, ofJourServeur = '', ofEdite = null, ofImage = null;
  let ofCodeTouche = false;
  // `ofMoi` : qui regarde. Une proposition se corrige par celui qui l'a
  // ecrite ; les autres la lisent.
  let ofMoi = '';

  // UNE PROPOSITION N'EST PAS UNE AFFICHE. L'equipe propose une operation ;
  // le titulaire la finalise et la publie. Tant qu'elle est proposee, elle ne
  // sort pas d'ici : ni sur l'adresse publique, ni dans un SMS.
  const ofPropose = o => !!o && o.statut === 'proposition';
  const ofPubliees = () => ofListe.filter(o => !ofPropose(o));
  const ofPropositions = () => ofListe.filter(ofPropose);
  const ofMienne = o => ofPropose(o) && (!o.propose_par || o.propose_par === ofMoi);
  // Le nom plutot que les initiales, quand la page connait l'equipe.
  function ofQui(id) {
    if (!id) return 'quelqu\u2019un';
    try {
      const l = (typeof staffDB !== 'undefined' && Array.isArray(staffDB)) ? staffDB : [];
      const s = l.find(x => x && x.id === id);
      if (s) return ((s.prenom || '') + ' ' + (s.nom || '')).trim() || id;
    } catch (e) {}
    return id;
  }
  const ofAImage = o => !!(o && o.taille > 0);

  function ofBase() {
    if (!OF_DIFFUSION) return location.origin;
    try { if (localStorage.getItem(OF_CLE_HOTE) === 'local') return location.origin; } catch (e) {}
    return OF_DIFFUSION;
  }
  function ofLien(o) {
    return ofBase() + '/offre' + (o && !o.veille ? '/' + o.code : '');
  }
  // Ce qu'on voit dans le SMS : sans le protocole, le lien tient mieux dans la
  // tête. Les téléphones le rendent cliquable de la même façon.
  function ofLienCourt(o) { return ofLien(o).replace(/^https?:\/\//, ''); }

  function ofEtat(o) {
    if (!o) return { cls: '', mot: '' };
    if (ofPropose(o)) return { cls: 'of-e-prop', mot: 'Proposition' };
    if (o.veille) return { cls: 'of-e-veille', mot: 'Image de veille' };
    const j = ofJourServeur || ofJour();
    if (o.debut && j < o.debut) return { cls: 'of-e-avenir', mot: 'À partir du ' + ofFr(o.debut) };
    if (o.fin && j > o.fin) return { cls: 'of-e-fini', mot: 'Terminée le ' + ofFr(o.fin) };
    return { cls: 'of-e-vive', mot: 'En ligne' };
  }
  function ofPeriode(o) {
    if (!o || o.veille) return 'en permanence, quand rien n’est en cours';
    if (o.debut && o.fin) return o.debut === o.fin ? 'le ' + ofFr(o.fin) : 'du ' + ofFr(o.debut) + ' au ' + ofFr(o.fin);
    if (o.fin) return 'jusqu’au ' + ofFr(o.fin);
    if (o.debut) return 'à partir du ' + ofFr(o.debut);
    return 'sans date de fin';
  }
  // Celle que l'adresse générale sert aujourd'hui — la même règle que le
  // serveur : la plus proche de sa fin d'abord.
  function ofCourante() {
    const j = ofJourServeur || ofJour();
    const vives = ofPubliees().filter(o => !o.veille
      && (!o.debut || j >= o.debut) && (!o.fin || j <= o.fin))
      .sort((a, b) => ((a.fin || '9999') < (b.fin || '9999') ? -1 : 1));
    return vives[0] || ofPubliees().find(o => o.veille) || null;
  }

  function ofVignette(o) {
    return ofBase() + '/offre/i/' + encodeURIComponent(o.code)
      + '?v=' + encodeURIComponent(String(o.empreinte || '').slice(0, 12));
  }

  // ── Le texte du SMS ───────────────────────────────────────────────────────
  // SANS ACCENT HORS GSM-7 et sans fioriture : un « ê » ou un tiret cadratin
  // fait basculer le message en Unicode, et la limite tombe de 160 à 70
  // caractères. Sur six cents envois, c'est six cents crédits de plus.
  function ofTexteSms(o) {
    if (!o) return '';
    const t = String(o.titre || '').trim();
    return 'Pharmacie du Centre : ' + t + '. Details et conditions : ' + ofLienCourt(o);
  }
  function ofCompte(t) {
    if (typeof smsSegments === 'function') return smsSegments(t);
    return { len: String(t || '').length, uni: false, parts: 1 };
  }

  // ── Rendu ─────────────────────────────────────────────────────────────────
  function ofCarteCourante() {
    const o = ofCourante();
    if (!o) {
      return '<div class="of-vide"><b>Aucune affiche pour le moment.</b>'
        + '<div>Le lien reste valable : il montrera l’image de veille tant '
        + 'qu’aucune opération n’est en cours.</div></div>';
    }
    const sms = ofTexteSms(o), c = ofCompte(sms), e = ofEtat(o);
    return '<div class="of-vedette">'
      + '<img class="of-aff" src="' + E(ofVignette(o)) + '" alt="">'
      + '<div class="of-v-d">'
      +   '<span class="of-badge ' + e.cls + '">' + E(e.mot) + '</span>'
      +   '<div class="of-v-t">' + E(o.titre) + '</div>'
      +   '<div class="of-v-p">' + E(ofPeriode(o)) + ' · <b>' + (o.vues || 0) + '</b> ouverture'
      +     ((o.vues || 0) > 1 ? 's' : '') + '</div>'
      +   '<div class="of-lien"><code>' + E(ofLien(o)) + '</code>'
      +     '<button class="btn bs sm" onclick="ofCopier(\'' + E(o.code) + '\',\'lien\')">Copier le lien</button></div>'
      +   '<div class="of-lbl">Texte prêt pour le SMS</div>'
      +   '<textarea class="of-sms" id="of-sms" oninput="ofRecompter()">' + E(sms) + '</textarea>'
      +   '<div class="of-pied"><span id="of-compte">' + c.len + ' caractères · '
      +     c.parts + ' SMS' + (c.uni ? ' (Unicode)' : '') + '</span>'
      +     '<button class="btn bp sm" onclick="ofCopier(\'' + E(o.code) + '\',\'sms\')">Copier le texte</button></div>'
      +   '<div class="of-note">Le lien ouvre l’affiche en plein écran sur le téléphone. '
      +     'L’envoi se fait depuis <b>SMS patients</b>, vers les personnes qui ont accepté '
      +     'd’être informées des offres.</div>'
      + '</div></div>';
  }

  // La vignette, ou un cadre vide : une proposition peut attendre son visuel.
  function ofMiniature(o) {
    return ofAImage(o)
      ? '<img class="of-l-i" src="' + E(ofVignette(o)) + '" alt="">'
      : '<div class="of-l-i of-l-vide" title="affiche à venir">—</div>';
  }

  // Où en est le cadeau : « 12 / 50 réservés », ou rien s'il n'y en a pas.
  function ofCadeauTxt(o) {
    const st = parseInt(o && o.cadeau_stock, 10) || 0, pris = parseInt(o && o.cadeaux_pris, 10) || 0;
    if (!st && !pris) return '';
    return pris + ' / ' + st + ' cadeau' + (st > 1 ? 'x' : '') + ' réservé' + (pris > 1 ? 's' : '')
      + (pris >= st && st ? ' · épuisé' : '');
  }
  function ofLigne(o) {
    const e = ofEtat(o);
    const cad = ofCadeauTxt(o);
    return '<div class="of-l">'
      + ofMiniature(o)
      + '<div class="of-l-d"><div class="of-l-t">' + E(o.titre) + '</div>'
      +   '<div class="of-l-p">' + E(ofPeriode(o)) + ' · ' + E(ofLienCourt(o))
      +     (cad ? ' · <button type="button" class="of-cad-b" onclick="ofCadeauxVoir(\'' + E(o.code) + '\')">🎁 ' + E(cad) + '</button>' : '')
      +   '</div></div>'
      + '<span class="of-badge ' + e.cls + '">' + E(e.mot) + '</span>'
      + '<div class="of-l-n">' + (o.vues || 0) + '</div>'
      + (ofRedacteur
          ? '<button class="btn bs sm" onclick="ofOuvrirForm(\'' + E(o.code) + '\')">Modifier</button>'
            + '<button class="btn bs sm of-sup" onclick="ofSupprimer(\'' + E(o.code) + '\')">Supprimer</button>'
          : '')
      + '</div>';
  }

  // ── LA LIGNE D'UNE PROPOSITION ───────────────────────────────
  // Elle dit QUI PROPOSE : une operation se discute avec quelqu'un, pas avec
  // une liste. Et elle dit ce qui manque encore pour la publier — l'affiche,
  // le plus souvent, parce qu'on propose avant que le laboratoire ne l'envoie.
  function ofLigneProp(o) {
    const manque = [];
    if (!ofAImage(o)) manque.push('l’affiche');
    if (!String(o.titre || '').trim()) manque.push('le titre');
    const peut = ofRedacteur || ofMienne(o);
    return '<div class="of-l of-l-prop">'
      + ofMiniature(o)
      + '<div class="of-l-d"><div class="of-l-t">' + E(o.titre || 'Sans titre') + '</div>'
      +   '<div class="of-l-p">' + E(ofPeriode(o)) + ' · proposée par <b>'
      +     E(ofQui(o.propose_par)) + '</b>'
      +     (manque.length ? ' · <span class="of-manque">il manque ' + manque.join(' et ') + '</span>' : '')
      +   '</div></div>'
      + (peut ? '<button class="btn bs sm" onclick="ofOuvrirForm(\'' + E(o.code) + '\')">Modifier</button>' : '')
      + (ofRedacteur && !manque.length
          ? '<button class="btn bp sm" onclick="ofPublier(\'' + E(o.code) + '\')">Publier</button>' : '')
      + (peut ? '<button class="btn bs sm of-sup" onclick="ofSupprimer(\'' + E(o.code) + '\')">Retirer</button>' : '')
      + '</div>';
  }

  function ofForm() {
    const o = ofEdite ? (ofListe.find(x => x.code === ofEdite) || {}) : {};
    const neuf = !ofEdite;
    // CE QUE REMPLIT L'ÉQUIPE EST UNE PROPOSITION. Elle n'a ni adresse de lien
    // ni image de veille à choisir : ces deux-là engagent la pharmacie
    // au-dehors, et c'est le titulaire qui les pose en publiant.
    const prop = !ofRedacteur || (!neuf && ofPropose(o));
    const titre = neuf
      ? (ofRedacteur ? 'Nouvelle affiche' : 'Proposer une opération')
      : (ofPropose(o) ? 'Modifier la proposition' : 'Modifier l’affiche');
    // L'adresse se verrouille quand des SMS la portent peut-être déjà — donc
    // une fois publiée, pas avant.
    const codeFige = !neuf && !ofPropose(o);
    return '<div class="card" id="of-form-card" style="display:none">'
      + '<div class="ch"><span class="ct">' + titre + '</span>'
      +   '<button class="btn bs sm" onclick="ofFermerForm()">Annuler</button></div>'
      + '<div class="cb of-f">'
      +   '<label class="of-depot" id="of-depot">'
      +     '<input type="file" id="of-f" accept="image/jpeg,image/png,image/webp" onchange="ofChoisir(this)">'
      +     '<span id="of-depot-txt">'
      +       (neuf
               ? ('Déposer l’affiche (JPEG, PNG ou WebP)'
                  + (prop ? ' — facultatif, elle peut venir plus tard' : ''))
               : 'Remplacer l’affiche — facultatif')
      +     '</span>'
      +   '</label>'
      +   '<img id="of-apercu" class="of-apercu" style="display:none" alt="">'
      +   '<div class="fg"><label>Titre de l’offre</label>'
      +     '<input class="inp" id="of-titre" maxlength="120" value="' + E(o.titre || '') + '" '
      +       'oninput="ofTitreChange()" placeholder="Journee Avene -20%"></div>'
      +   (ofRedacteur
          ? '<div class="fg"><label>Adresse du lien</label>'
            + '<div class="of-code"><span>' + E(ofBase().replace(/^https?:\/\//, '')) + '/offre/</span>'
            + '<input class="inp" id="of-code" maxlength="32" value="' + E(o.code || '') + '" '
            +   (codeFige ? 'readonly ' : '') + 'placeholder="avene"></div>'
            + '<div class="of-aide">' + (codeFige
                ? 'L’adresse ne change plus : des SMS la portent peut-être déjà.'
                : 'Lettres, chiffres et tirets. C’est ce que lira le patient dans son SMS.')
            + '</div></div>'
          : '')
      +   '<div class="of-2"><div class="fg"><label>Premier jour</label>'
      +     '<input class="inp" type="date" id="of-debut" value="' + E(o.debut || '') + '"></div>'
      +     '<div class="fg"><label>Dernier jour (inclus)</label>'
      +     '<input class="inp" type="date" id="of-fin" value="' + E(o.fin || '') + '"></div></div>'
      +   '<div class="fg"><label>Mentions sous l’affiche</label>'
      +     '<textarea class="inp" id="of-mentions" rows="2" maxlength="600" '
      +       'placeholder="Offre valable le vendredi 16 octobre 2026, dans la limite des stocks disponibles. Hors medicaments.">'
      +       E(o.mentions || '') + '</textarea>'
      +     '<div class="of-aide">C’est ici que se lit l’astérisque de l’affiche.</div></div>'
      // LE CADEAU. Un nombre à zéro, et l'option n'existe pas sur la page ; au-
      // dessus, le patient lit « Réservez votre cadeau ! » sous l'affiche, et
      // chaque réservation décompte un cadeau jusqu'à épuisement.
      +   '<div class="of-cadeau"><div class="of-cadeau-t">Option cadeau</div>'
      +     '<div class="of-2"><div class="fg"><label>Nombre de cadeaux</label>'
      +       '<input class="inp" type="number" inputmode="numeric" min="0" max="9999" id="of-cadeau-stock" value="'
      +         E(String(o.cadeau_stock || 0)) + '"></div>'
      +       '<div class="fg"><label>Le cadeau</label>'
      +       '<input class="inp" id="of-cadeau-lib" maxlength="120" value="' + E(o.cadeau_libelle || '') + '" '
      +         'placeholder="Une trousse de voyage offerte"></div></div>'
      +     '<div class="of-aide">0 = pas de cadeau. Le patient réserve avec son nom et son téléphone ; '
      +       'à la fin du stock, l’option disparaît de la page.'
      +       ((o.cadeaux_pris || 0) ? ' Déjà <b>' + o.cadeaux_pris + '</b> réservé' + (o.cadeaux_pris > 1 ? 's' : '') + '.' : '')
      +     '</div></div>'
      +   (ofRedacteur
          ? '<label class="of-chk"><input type="checkbox" id="of-veille"' + (o.veille ? ' checked' : '') + '>'
            + '<span>C’est l’image de <b>veille</b> — celle qu’on montre quand aucune offre n’est en cours. '
            + 'Elle n’a pas de date, et il ne peut y en avoir qu’une.</span></label>'
          : '<div class="of-chk"><span>Votre proposition part au titulaire : il la complète, '
            + 'choisit l’adresse du lien et la publie. Rien n’est visible des patients avant.</span></div>')
      +   '<div class="of-act"><button class="btn bp" onclick="ofEnregistrer()">'
      +     (prop && neuf ? 'Proposer' : 'Enregistrer') + '</button>'
      +     ((ofRedacteur && !neuf && ofPropose(o))
              ? '<button class="btn bs" onclick="ofPublier(\'' + E(o.code) + '\')">Publier</button>' : '')
      +     '<span class="of-msg" id="of-msg"></span></div>'
      + '</div></div>';
  }

  window.ofRender = function () {
    const h = document.getElementById('of-host');
    if (!h) return;
    h.innerHTML =
      '<div class="card"><div class="ch"><span class="ct">'
      + '<svg class="ico"><use href="#ic-messagerie"></use></svg> L’offre en ligne</span>'
      + '<button class="btn bp sm" onclick="ofOuvrirForm(null)">'
      +   (ofRedacteur ? 'Nouvelle affiche' : 'Proposer une opération') + '</button>'
      + '</div><div class="cb">' + ofCarteCourante() + '</div></div>'
      + ofForm()
      + '<div id="of-cadeaux"></div>'
      + ofCarteProps()
      + (ofPubliees().length
          ? '<div class="card"><div class="ch"><span class="ct">Toutes les affiches</span>'
            + '<span class="of-th">ouvertures</span></div>'
            + '<div class="cb of-liste">' + ofPubliees().map(ofLigne).join('') + '</div></div>'
          : '')
      + '<div class="of-hote">Adresse de diffusion : <b>' + E(ofBase().replace(/^https?:\/\//, '')) + '</b>'
      +   (OF_DIFFUSION
            ? ' <button class="btn bs sm" onclick="ofBasculerHote()">'
              + (ofBase() === OF_DIFFUSION ? 'Utiliser l’adresse de secours' : 'Revenir au domaine principal')
              + '</button>'
            : ' — aucun domaine public réglé (variable <code>OFFRE_BASE_URL</code>)')
      +   '</div>';
  };

  // « À finaliser » : ce que l'équipe a proposé et qui attend un titulaire.
  // La carte ne s'affiche que s'il y a quelque chose dedans — un titre vide
  // sur un écran est une question sans réponse.
  function ofCarteProps() {
    const l = ofPropositions();
    if (!l.length) return '';
    return '<div class="card"><div class="ch"><span class="ct">'
      + 'Propositions de l’équipe <span class="of-n">' + l.length + '</span></span>'
      + '<span class="of-th">' + (ofRedacteur ? 'à finaliser' : 'en attente du titulaire') + '</span></div>'
      + '<div class="cb of-liste">' + l.map(ofLigneProp).join('') + '</div></div>';
  }

  // La pastille sur l'entrée de la barre latérale : une proposition qui dort
  // n'est pas une proposition, et personne ne vient voir cet écran chaque jour.
  // On emprunte la pastille de la maison (`sb-badge`) plutôt que d'en inventer
  // une : c'est elle qui sait se replacer dans un coin quand la barre est
  // repliée, et une seconde façon de compter serait une seconde à corriger.
  function ofPastille() {
    const el = document.getElementById('navb-of');
    if (!el) return;
    const n = window.ofDueCount();
    el.classList.remove('on');
    if (!n) { el.textContent = ''; return; }
    el.textContent = n > 99 ? '99+' : String(n);
    el.classList.add('on');
    el.title = n + ' proposition' + (n > 1 ? 's' : '') + ' à finaliser';
  }
  window.ofPastille = ofPastille;
  window.ofDueCount = () => (ofRedacteur ? ofPropositions().length : 0);

  window.ofRecompter = function () {
    const t = document.getElementById('of-sms'), c = document.getElementById('of-compte');
    if (!t || !c) return;
    const n = ofCompte(t.value);
    c.textContent = n.len + ' caractères · ' + n.parts + ' SMS' + (n.uni ? ' (Unicode — 70 par segment)' : '');
    c.className = (n.uni || n.parts > 1) ? 'of-cher' : '';
  };

  window.ofBasculerHote = function () {
    try {
      const local = localStorage.getItem(OF_CLE_HOTE) === 'local';
      localStorage.setItem(OF_CLE_HOTE, local ? 'public' : 'local');
    } catch (e) {}
    window.ofRender();
  };

  function ofFlash(t) {
    const m = document.getElementById('of-compte');
    if (!m) return;
    const avant = m.textContent;
    m.textContent = t;
    setTimeout(function () { m.textContent = avant; }, 1800);
  }

  window.ofCopier = async function (code, quoi) {
    const o = ofListe.find(x => x.code === code); if (!o) return;
    const zone = document.getElementById('of-sms');
    const txt = (quoi === 'sms') ? (zone ? zone.value : ofTexteSms(o)) : ofLien(o);
    try { await navigator.clipboard.writeText(txt); ofFlash('Copié.'); }
    catch (e) {
      // Pas de presse-papier (navigateur ancien, page non sécurisée) : on
      // sélectionne, et la personne fait Ctrl+C. Jamais d'échec muet.
      if (zone && quoi === 'sms') { zone.focus(); zone.select(); ofFlash('Appuyez sur Ctrl+C.'); }
      else ofFlash('Copie impossible — le lien est affiché ci-dessus.');
    }
  };

  // ── Le formulaire ─────────────────────────────────────────────────────────
  window.ofOuvrirForm = function (code) {
    ofEdite = code || null; ofImage = null; ofCodeTouche = !!code;
    window.ofRender();
    const c = document.getElementById('of-form-card');
    if (c) { c.style.display = ''; c.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }
  };
  window.ofFermerForm = function () { ofEdite = null; ofImage = null; window.ofRender(); };

  // Le code se devine du titre tant que personne ne l'a touché : « Journée
  // Avène -20% » donne « journee-avene-20 ». Dès qu'on écrit dedans, on ne
  // l'écrase plus.
  window.ofTitreChange = function () {
    const ti = document.getElementById('of-titre'), co = document.getElementById('of-code');
    if (!ti || !co || co.readOnly || ofCodeTouche) return;
    co.value = ofSlug(ti.value);
  };
  function ofSlug(v) {
    return String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
      .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
      .slice(0, 32).replace(/-+$/g, '');
  }

  // L'affiche est RÉDUITE AVANT L'ENVOI. Un export d'agence pèse volontiers
  // quatre mégaoctets ; ouvert en 4G devant la pharmacie, c'est une page qui
  // n'arrive pas. 1400 pixels de côté long suffisent à tout téléphone.
  function ofReduire(fichier) {
    return new Promise(function (ok, non) {
      const url = URL.createObjectURL(fichier);
      const img = new Image();
      img.onload = function () {
        URL.revokeObjectURL(url);
        const r = Math.min(1, OF_MAX_PX / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * r)), h = Math.max(1, Math.round(img.height * r));
        const c = document.createElement('canvas'); c.width = w; c.height = h;
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);   // un PNG transparent ne vire pas au noir
        ctx.drawImage(img, 0, 0, w, h);
        const d = c.toDataURL('image/jpeg', 0.86);
        ok({ mime: 'image/jpeg', data: d.split(',')[1], largeur: w, hauteur: h, apercu: d });
      };
      img.onerror = function () { URL.revokeObjectURL(url); non(new Error('Image illisible.')); };
      img.src = url;
    });
  }

  window.ofChoisir = async function (inp) {
    const f = inp && inp.files && inp.files[0];
    if (!f) return;
    const t = document.getElementById('of-depot-txt');
    if (t) t.textContent = 'Préparation…';
    try {
      ofImage = await ofReduire(f);
      const ap = document.getElementById('of-apercu');
      if (ap) { ap.src = ofImage.apercu; ap.style.display = ''; }
      if (t) t.textContent = 'Affiche prête (' + ofImage.largeur + '×' + ofImage.hauteur + ') — en choisir une autre';
    } catch (e) {
      ofImage = null;
      if (t) t.textContent = 'Image illisible — réessayer';
      ofDire(e.message, true);
    }
  };

  // ── LES RÉSERVATIONS DE CADEAUX ─────────────────────────────────────────
  // Une liste à part, chargée à la demande : des noms et des numéros de
  // patients n'ont rien à faire dans la liste des affiches qu'on rafraîchit.
  // Les gestionnaires ne reçoivent qu'un code d'offre ou un identifiant.
  let ofCadCode = null, ofCadListe = [];
  window.ofCadeauxVoir = async function (code) {
    ofCadCode = code; ofCadListe = [];
    ofCadeauxRendre('Chargement…');
    try {
      const r = await fetch('/api/offres/cadeaux?code=' + encodeURIComponent(code), { cache: 'no-store' });
      const j = await r.json();
      if (!r.ok || !j.ok) return ofCadeauxRendre(j.error || 'Lecture impossible.');
      ofCadListe = j.reservations || [];
      ofCadeauxRendre();
    } catch (e) { ofCadeauxRendre('Lecture impossible : ' + e.message); }
  };
  window.ofCadeauxFermer = function () { ofCadCode = null; ofCadListe = []; ofCadeauxRendre(); };
  window.ofCadeauRemis = async function (id, remis) {
    try {
      const r = await fetch('/api/offres/cadeaux/remis', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: id, remis: remis })
      });
      const j = await r.json().catch(() => null);
      if (!r.ok || !j || !j.ok) { alert((j && j.error) || 'Enregistrement impossible.'); return; }
      if (ofCadCode) window.ofCadeauxVoir(ofCadCode);
    } catch (e) { alert('Enregistrement impossible : ' + e.message); }
  };
  function ofCadeauxRendre(msg) {
    const h = document.getElementById('of-cadeaux'); if (!h) return;
    if (!ofCadCode) { h.innerHTML = ''; return; }
    const o = ofListe.find(x => x.code === ofCadCode) || {};
    const remis = ofCadListe.filter(r => r.remis).length;
    h.innerHTML = '<div class="card"><div class="ch"><span class="ct">🎁 Cadeaux réservés — ' + E(o.titre || ofCadCode) + '</span>'
      + '<button class="btn bs sm" onclick="ofCadeauxFermer()">Fermer</button></div><div class="cb">'
      + (msg ? '<div class="of-aide">' + E(msg) + '</div>'
        : (ofCadListe.length
            ? '<div class="of-aide" style="margin-bottom:10px">' + ofCadListe.length + ' réservation'
              + (ofCadListe.length > 1 ? 's' : '') + ' · ' + remis + ' remis' + (remis > 1 ? '' : '')
              + (o.cadeau_libelle ? ' · ' + E(o.cadeau_libelle) : '') + '</div>'
              + '<div class="of-cad-l">' + ofCadListe.map(function (r) {
                  const quand = r.cree ? new Date(r.cree).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : '';
                  return '<div class="of-cad-r' + (r.remis ? ' remis' : '') + '">'
                    + '<div class="of-cad-n"><b>' + E(r.nom) + '</b><span>' + E(r.tel) + ' · ' + E(quand) + '</span></div>'
                    + (r.remis
                        ? '<button class="btn bs sm" onclick="ofCadeauRemis(' + (+r.id) + ',false)">Remis ✓ — annuler</button>'
                        : '<button class="btn bp sm" onclick="ofCadeauRemis(' + (+r.id) + ',true)">Marquer remis</button>')
                    + '</div>';
                }).join('') + '</div>'
            : '<div class="of-aide">Aucune réservation pour le moment.</div>'))
      + '</div></div>';
  }

  function ofDire(t, mal) {
    const m = document.getElementById('of-msg');
    if (m) { m.textContent = t; m.className = 'of-msg' + (mal ? ' of-mal' : ''); }
  }

  window.ofEnregistrer = async function () {
    const v = function (id) { const e = document.getElementById(id); return e ? e.value.trim() : ''; };
    // Un collaborateur n'a pas de champ d'adresse : on la devine du titre, et
    // on évite celle d'une offre déjà en base — le titulaire la changera s'il
    // veut, tant qu'elle n'est pas publiée.
    const corps = {
      code: ofEdite || v('of-code') || ofCodeLibre(ofSlug(v('of-titre'))),
      titre: v('of-titre'),
      mentions: v('of-mentions'),
      debut: v('of-debut') || null,
      fin: v('of-fin') || null,
      veille: !!(document.getElementById('of-veille') || {}).checked,
      cadeauStock: parseInt(v('of-cadeau-stock'), 10) || 0,
      cadeauLibelle: v('of-cadeau-lib')
    };
    if (corps.cadeauStock < 0 || corps.cadeauStock > 9999) return ofDire('Le nombre de cadeaux va de 0 à 9 999.', true);
    if (ofImage) {
      corps.mime = ofImage.mime; corps.data = ofImage.data;
      corps.largeur = ofImage.largeur; corps.hauteur = ofImage.hauteur;
    }
    if (!corps.titre) return ofDire('Il manque le titre.', true);
    if (!corps.code) return ofDire('Il manque l’adresse du lien.', true);
    // L'AFFICHE N'EST EXIGÉE QU'AU MOMENT DE PUBLIER. On propose souvent une
    // opération avant d'avoir reçu le visuel du laboratoire ; exiger l'image
    // ici ferait perdre l'idée.
    if (ofRedacteur && !ofEdite && !ofImage) return ofDire('Il manque l’affiche.', true);
    ofDire('Envoi…');
    try {
      const r = await fetch('/api/offres', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps)
      });
      const j = await r.json();
      if (!r.ok || !j.ok) return ofDire(j.error || 'Enregistrement impossible.', true);
      ofEdite = null; ofImage = null; ofCodeTouche = false;
      await window.ofCharger();
    } catch (e) { ofDire('Enregistrement impossible : ' + e.message, true); }
  };

  function ofCodeLibre(base) {
    let c = base || 'offre', i = 2;
    while (ofListe.some(o => o.code === c && o.code !== ofEdite)) c = (base || 'offre') + '-' + (i++);
    return c.slice(0, 32);
  }

  // ── PUBLIER ─────────────────────────────────────────────
  // Le seul geste irréversible de cet écran : à partir de là, l'adresse est
  // publique et peut partir dans un SMS. On le dit avant.
  window.ofPublier = async function (code) {
    const o = ofListe.find(x => x.code === code); if (!o) return;
    if (!confirm('Publier « ' + (o.titre || '') + ' » ?\n\nL’affiche devient visible de tous à '
      + ofLienCourt(o) + ', et son adresse ne changera plus.')) return;
    try {
      const r = await fetch('/api/offres/publier', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: code })
      });
      const j = await r.json().catch(() => null);
      if (!r.ok || !j || !j.ok) { alert((j && j.error) || 'Publication impossible.'); return; }
      ofEdite = null; ofImage = null;
      await window.ofCharger();
    } catch (e) { alert('Publication impossible : ' + e.message); }
  };

  window.ofSupprimer = async function (code) {
    const o = ofListe.find(x => x.code === code); if (!o) return;
    const q = ofPropose(o)
      ? 'Retirer la proposition « ' + (o.titre || '') + ' » ?'
      : 'Supprimer « ' + o.titre + ' » ?\n\nLes SMS déjà envoyés qui portent cette adresse '
        + 'montreront l’image de veille.';
    if (!confirm(q)) return;
    try {
      const rep = await fetch('/api/offres/supprimer', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: code })
      });
      const j = await rep.json().catch(() => null);
      if (!rep.ok || !j || !j.ok) alert((j && j.error) || 'Suppression impossible.');
      await window.ofCharger();
    } catch (e) {}
  };

  window.ofCharger = async function () {
    try {
      const r = await fetch('/api/offres');
      const j = await r.json();
      if (r.ok && j.ok) {
        ofListe = j.offres || []; ofRedacteur = !!j.redacteur; ofJourServeur = j.jour || '';
        ofMoi = j.moi || '';
        OF_DIFFUSION = j.base || '';
      }
    } catch (e) {}
    window.ofRender();
    ofPastille();
  };

  // ── Injection ─────────────────────────────────────────────────────────────
  const OF_CSS = [
    '.of-vedette{display:flex;gap:18px;flex-wrap:wrap}',
    '.of-aff{width:168px;flex:none;border-radius:12px;border:1px solid var(--gray-200);background:#fff;object-fit:contain;align-self:flex-start}',
    '.of-v-d{flex:1;min-width:260px}',
    '.of-v-t{font-size:1.15rem;font-weight:700;color:var(--gray-900);margin:8px 0 3px}',
    '.of-v-p{font-size:.84rem;color:var(--gray-500)}',
    '.of-badge{display:inline-block;font-size:.68rem;font-weight:700;text-transform:uppercase;letter-spacing:.05em;border-radius:20px;padding:3px 10px;background:var(--gray-100);color:var(--gray-500)}',
    '.of-e-vive{background:var(--g-pale);color:var(--g-dark)}',
    '.of-e-avenir{background:var(--b-pale);color:var(--b-dark)}',
    '.of-e-fini{background:var(--gray-100);color:var(--gray-500)}',
    '.of-e-veille{background:var(--amber-pale);color:var(--amber)}',
    '.of-lien{display:flex;align-items:center;gap:9px;flex-wrap:wrap;margin:13px 0 4px}',
    '.of-lien code{flex:1;min-width:200px;background:var(--gray-100);border:1px solid var(--gray-200);border-radius:8px;padding:9px 12px;font-size:.85rem;color:var(--g-dark);word-break:break-all}',
    '.of-lbl{font-size:.7rem;font-weight:700;text-transform:uppercase;letter-spacing:.05em;color:var(--gray-500);margin:14px 0 5px}',
    '.of-sms{width:100%;min-height:72px;border:1px solid var(--gray-300);border-radius:8px;padding:10px 12px;font-family:inherit;font-size:.9rem;line-height:1.5;resize:vertical}',
    '.of-pied{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:7px;font-size:.8rem;color:var(--gray-500);flex-wrap:wrap}',
    '.of-cher{color:var(--amber);font-weight:600}',
    '.of-note{font-size:.78rem;color:var(--gray-500);line-height:1.6;margin-top:12px}',
    '.of-vide{padding:22px;text-align:center;color:var(--gray-500);font-size:.88rem;line-height:1.7}',
    '.of-vide b{display:block;color:var(--gray-900);font-size:.98rem;margin-bottom:4px}',
    '.of-liste{display:flex;flex-direction:column;gap:2px}',
    '.of-l{display:flex;align-items:center;gap:12px;padding:9px 4px;border-top:1px solid var(--gray-200)}',
    '.of-l:first-child{border-top:none}',
    '.of-l-i{width:38px;height:50px;object-fit:cover;border-radius:6px;border:1px solid var(--gray-200);flex:none}',
    '.of-l-d{flex:1;min-width:0}',
    '.of-l-t{font-weight:600;font-size:.92rem}',
    '.of-l-p{font-size:.78rem;color:var(--gray-500);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.of-l-n{font-variant-numeric:tabular-nums;font-weight:600;color:var(--gray-500);min-width:38px;text-align:right}',
    '.of-th{font-size:.68rem;text-transform:uppercase;letter-spacing:.05em;color:var(--gray-500)}',
    '.of-sup{color:var(--red)}',
    '.of-e-prop{background:var(--b-pale,#E7EEF8);color:var(--b-dark,#2B4C7E)}',
    '.of-l-prop{background:var(--gray-50,#FAFAFA)}',
    '.of-l-vide{display:flex;align-items:center;justify-content:center;color:var(--gray-300);background:var(--gray-100);font-size:.9rem}',
    '.of-manque{color:var(--amber)}',
    '.of-n{display:inline-block;background:var(--b-pale,#E7EEF8);color:var(--b-dark,#2B4C7E);border-radius:20px;padding:1px 8px;font-size:.74rem;font-weight:700;margin-left:5px;vertical-align:middle}',

    '.of-f .fg{margin-bottom:13px}',
    '.of-f label{display:block;font-size:.76rem;font-weight:600;color:var(--gray-700);margin-bottom:4px}',
    '.of-2{display:grid;grid-template-columns:1fr 1fr;gap:12px}',
    '.of-cadeau{border:1px solid var(--g-border);background:var(--g-pale);border-radius:14px;padding:12px 14px}',
    '.of-cadeau-t{font-weight:700;color:var(--g-dark);margin-bottom:8px}',
    '.of-cad-b{border:none;background:var(--g-pale);color:var(--g-dark);font:inherit;font-weight:700;border-radius:8px;padding:2px 8px;cursor:pointer}',
    '.of-cad-l{display:flex;flex-direction:column;gap:8px}',
    '.of-cad-r{display:flex;align-items:center;gap:12px;border:1px solid var(--gray-200);border-radius:12px;padding:10px 12px;background:#fff}',
    '.of-cad-r.remis{background:var(--gray-100);opacity:.8}',
    '.of-cad-n{flex:1;min-width:0;display:flex;flex-direction:column}',
    '.of-cad-n span{font-size:.82rem;color:var(--gray-500)}',
    '.of-depot{display:block;border:2px dashed var(--gray-300);border-radius:12px;padding:20px;text-align:center;cursor:pointer;color:var(--gray-500);font-size:.88rem;margin-bottom:13px}',
    '.of-depot:hover{border-color:var(--g-mid);color:var(--g-dark)}',
    '.of-depot input{display:none}',
    '.of-apercu{display:block;max-width:190px;border-radius:10px;border:1px solid var(--gray-200);margin-bottom:13px}',
    '.of-code{display:flex;align-items:center;gap:0}',
    '.of-code span{font-size:.84rem;color:var(--gray-500);background:var(--gray-100);border:1px solid var(--gray-300);border-right:none;border-radius:8px 0 0 8px;padding:9px 10px;white-space:nowrap}',
    '.of-code .inp{border-radius:0 8px 8px 0}',
    '.of-aide{font-size:.76rem;color:var(--gray-500);margin-top:4px}',
    '.of-chk{display:flex;gap:9px;align-items:flex-start;font-size:.82rem;color:var(--gray-700);line-height:1.55;background:var(--gray-100);border-radius:10px;padding:12px 14px}',
    '.of-chk input{margin-top:2px;flex:none}',
    '.of-act{display:flex;align-items:center;gap:14px;margin-top:16px}',
    '.of-msg{font-size:.84rem;color:var(--g-dark)}',
    '.of-mal{color:var(--red)}',
    '.of-hote{font-size:.78rem;color:var(--gray-500);text-align:center;padding:4px 0 10px}',
    '@media(max-width:600px){.of-aff{width:100%;max-width:220px;margin:0 auto}.of-2{grid-template-columns:1fr}}'
  ].join('\n');

  function ofInject() {
    if (document.getElementById('of-css')) return;
    const st = document.createElement('style');
    st.id = 'of-css'; st.textContent = OF_CSS;
    document.head.appendChild(st);

    const ref = document.querySelector('.sb-item[data-sec="sms"]')
      || document.querySelector('.sb-item[data-sec="messagerie"]')
      || document.querySelector('.sb-item[data-sec="livraisons"]');
    if (ref && !document.querySelector('.sb-item[data-sec="offres"]')) {
      const b = document.createElement('button');
      b.className = 'sb-item';
      b.setAttribute('data-sec', 'offres');
      b.setAttribute('onclick', "showSec('offres',this)");
      b.innerHTML = '<svg class="ico sb-ico"><use href="#ic-idee"></use></svg>'
        + '<span class="sb-label">Offres</span>'
        + '<span class="sb-badge" id="navb-of" title="Propositions à finaliser"></span>';
      ref.insertAdjacentElement('afterend', b);
    }
    const secRef = document.getElementById('sec-livraisons');
    if (secRef && !document.getElementById('sec-offres')) {
      const sec = document.createElement('section');
      sec.id = 'sec-offres'; sec.className = 'sec';
      sec.innerHTML = '<div id="of-host"></div>';
      secRef.parentNode.appendChild(sec);
    }
    if (typeof SEC_LABEL === 'object' && SEC_LABEL) SEC_LABEL.offres = 'Offres — affiches et liens';
    // Le code cesse de suivre le titre dès qu'on écrit dedans. L'écouteur est
    // posé sur le document : le formulaire est redessiné à chaque rendu, et un
    // écouteur posé sur le champ disparaîtrait avec lui.
    document.addEventListener('input', function (e) {
      if (e.target && e.target.id === 'of-code') ofCodeTouche = true;
    });
    // UNE PROPOSITION QUI DORT N'EN EST PAS UNE. On ne passe pas par cet écran
    // chaque matin : la liste se charge une fois, au calme, pour que la
    // pastille existe avant qu'on y pense.
    setTimeout(function () { if (window.ofCharger) window.ofCharger(); }, 4000);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ofInject);
  else ofInject();
})();
