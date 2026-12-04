/* ════════════════════════════════════════════════════════════════════════════
   Module DÉPÔTS — la boîte de réception des ordonnances envoyées par les
   patients depuis /o (voir depots.js et public/depot.html).

   Ce que le collaborateur fait ici, dans l'ordre où il le fait :
     1. il voit arriver un dépôt, avec son numéro (« D-47 ») ;
     2. il l'ouvre, le redresse et le détoure — au comptoir, sur grand écran,
        pas sur le téléphone du patient : c'est lui qui sait ce qui compte ;
     3. il le COPIE, et le colle directement dans le LGO. Un clic, un collage.
        Le téléchargement reste là pour les cas où le collage ne passe pas.
     4. soit il le rattache à un dossier — il devient alors une pièce de ce
        dossier et se conserve — soit il ne fait rien, et le dépôt s'efface
        tout seul au bout de sept jours.

   La règle de rétention tient en une phrase : RATTACHER, C'EST CONSERVER.
   Personne n'a de classification à retenir.

   Préfixe `od` / `od-` : rien ici ne touche à l'existant.
   ════════════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  const E = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));

  const odUser = () => (typeof currentUser !== 'undefined' && currentUser) ? currentUser : null;
  const odAdmin = () => (typeof isAdmin === 'function') ? isAdmin() : false;
  const odListe = () => (typeof depots !== 'undefined' && Array.isArray(depots)) ? depots : [];
  const odLocs = () => (typeof locations !== 'undefined' && Array.isArray(locations)) ? locations : [];
  const odRenouv = () => (typeof renouvellements !== 'undefined' && Array.isArray(renouvellements)) ? renouvellements : [];
  const odPatients = () => (typeof patients !== 'undefined' && Array.isArray(patients)) ? patients : [];
  const odSave = (now) => {
    try {
      if (now && typeof saveNow === 'function') saveNow();
      else if (typeof schedSave === 'function') schedSave();
    } catch (e) {}
  };

  const OD_JOURS = 7;
  const pad = n => String(n).padStart(2, '0');

  // ── Lecture ───────────────────────────────────────────────────────────────
  function odRattache(d) {
    return !!(d && d.lien && d.lien.type && d.lien.ref != null);
  }
  // La boîte : ce qui attend une décision. Le plus récent en tête — au comptoir
  // on cherche presque toujours celui qui vient d'arriver.
  function odEnBoite(l) {
    return (l || []).filter(d => d && !odRattache(d) && d.recuLe && !d.archiveLe)
      .slice().sort((a, b) => (b.ts || 0) - (a.ts || 0));
  }
  // LES ARCHIVES : tout ce qu'on a marqué « traité ». Deux sortes, qui ne
  // vivent pas aussi longtemps :
  //   - non rattaché : gardé une semaine, puis effacé par le serveur ;
  //   - rattaché : pièce d'un dossier, conservé. Aucun écran de dossier
  //     n'affiche ses pièces venues d'ici : sans cette liste, un rattaché
  //     traité n'aurait plus été visible nulle part.
  function odArchQuand(d) { return Number(odRattache(d) ? d.traiteLe : d.archiveLe) || 0; }
  function odArchives(l) {
    return (l || []).filter(d => d && (odRattache(d) ? d.traiteLe : d.archiveLe))
      .slice().sort((a, b) => odArchQuand(b) - odArchQuand(a));
  }
  // Un rattaché marqué « traité » quitte cet écran, et SEULEMENT cet écran :
  // il est une pièce de son dossier, où il reste. La purge ne le voit pas —
  // rattacher, c'est conserver.
  function odClasses(l) {
    return (l || []).filter(d => d && odRattache(d) && !d.traiteLe)
      .slice().sort((a, b) => (b.ts || 0) - (a.ts || 0));
  }
  // Combien de jours avant l'effacement. Zéro ou moins : il part au prochain
  // passage de la purge.
  function odRestant(d, maintenant) {
    if (!d || odRattache(d)) return null;
    // Même départ que la purge du serveur (depots.js, departRetention) : la
    // plus tardive de l'arrivée, du traitement et de la remise en boîte.
    const fin = Math.max(Number(d.ts || 0), Number(d.archiveLe || 0), Number(d.remisLe || 0))
      + OD_JOURS * 86400000;
    return Math.ceil((fin - (maintenant || Date.now())) / 86400000);
  }
  function odMotRestant(n) {
    if (n == null) return '';
    if (n <= 0) return 'effacé aujourd’hui';
    if (n === 1) return 'effacé demain';
    return 'effacé dans ' + n + ' jours';
  }
  function odQuand(ts) {
    const d = new Date(Number(ts) || Date.now());
    const h = pad(d.getHours()) + 'h' + pad(d.getMinutes());
    const auj = new Date();
    const memeJour = d.toDateString() === auj.toDateString();
    return memeJour ? h : pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + ' ' + h;
  }
  // De qui est cette ordonnance. Sans jeton, le patient l'a saisi lui-meme ;
  // avec un jeton, elle etait deja rattachee a un dossier, qui porte le nom.
  function odIdentite(d) {
    if (!d) return '';
    const n = ((d.nom || '') + ' ' + (d.prenom || '')).trim();
    if (n) return n + (d.naissance ? ' \u00b7 n\u00e9(e) le ' + odJour(d.naissance) : '');
    if (odRattache(d)) return odNomDossier(d.lien);
    return 'sans nom';
  }
  // Le nom du dossier n'est repete que s'il DIFFERE de celui du depot : deux
  // fois le meme nom sur une carte est du bruit, et un nom different est au
  // contraire une information — le rattachement s'est peut-etre trompe.
  function odDossierCourt(d) {
    const dos = odNomDossier(d.lien);
    const moi = ((d.nom || '') + ' ' + (d.prenom || '')).trim();
    return (dos && dos !== moi) ? dos + ' \u00b7 conserv\u00e9e' : 'conserv\u00e9e';
  }
  function odPrenomDe(id) {
    const l = (typeof staffDB !== 'undefined' && Array.isArray(staffDB)) ? staffDB : [];
    const s = l.find(x => x && x.id === id);
    return s ? (s.prenom || s.id) : 'un collaborateur';
  }
  function odJour(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
    return m ? m[3] + '/' + m[2] + '/' + m[1] : String(iso || '');
  }
  function odNomDossier(lien) {
    if (!lien) return '';
    // Un document demande a quelqu'un qui n'a ni location ni renouvellement en
    // cours — une carte de mutuelle, par exemple — vise la fiche patient.
    if (lien.type === 'patient') {
      const p = odPatients().find(x => x && String(x.id) === String(lien.ref));
      return p ? ((p.nom || '') + ' ' + (p.prenom || '')).trim() : 'fiche introuvable';
    }
    if (lien.type === 'location') {
      const l = odLocs().find(x => x && String(x.id) === String(lien.ref));
      return l ? ((l.nom || '') + ' ' + (l.prenom || '')).trim() : 'dossier introuvable';
    }
    const r = odRenouv().find(x => x && String(x.id) === String(lien.ref));
    return r ? ((r.nom || '') + ' ' + (r.prenom || '')).trim() : 'dossier introuvable';
  }

  // ── Le visualiseur : redresser, détourer, corriger la perspective ─────────
  //
  // Un seul principe, et tout en découle : CE QUI EST À L'ÉCRAN EST CE QUI
  // SERA COPIÉ. Pas de mode, pas d'aperçu, pas de « valider » qui referme la
  // fenêtre en laissant douter. On travaille sur une image, on la voit changer,
  // on la copie.
  //
  // Les coins se posent d'un CLIC, un par coin, dans l'ordre. Le glisser-
  // déposer n'a été gardé que pour rectifier un coin déjà posé : au comptoir,
  // viser puis maintenir puis lâcher au bon endroit est un geste de trop.
  //
  // Le détourage n'est pas un rectangle mais un quadrilatère : une ordonnance
  // photographiée de biais n'est jamais un rectangle à l'écran. « Recadrer »
  // la redresse par une homographie — elle ressort plate, comme posée sur la
  // vitre d'un scanner.
  let odVue = null;   // { depot, index, orig, travail, pose:[], glisse }

  const OD_COINS = ['en haut à gauche', 'en haut à droite', 'en bas à droite', 'en bas à gauche'];

  window.odOuvrirFichier = function (depotId, i) {
    const d = odListe().find(x => x && x.id === depotId); if (!d) return;
    const f = (d.fichiers || [])[i]; if (!f) return;
    if (f.fichMime === 'application/pdf') { window.open('/api/images/' + f.fichId, '_blank', 'noopener'); return; }
    odVue = { depot: d, index: i, orig: null, travail: null, pose: [], glisse: -1 };
    document.getElementById('od-ov-vue').classList.add('open');
    document.getElementById('od-v-etat').textContent = 'Chargement…';
    const img = new Image();
    img.onload = function () {
      const c = document.createElement('canvas');
      c.width = img.naturalWidth; c.height = img.naturalHeight;
      c.getContext('2d').drawImage(img, 0, 0);
      odVue.orig = c; odVue.travail = c; odVue.pose = [];
      odRendVue();
    };
    img.onerror = function () { document.getElementById('od-v-etat').textContent = 'Image illisible.'; };
    img.src = '/api/images/' + f.fichId;
  };
  window.odFermerVue = function () {
    document.getElementById('od-ov-vue').classList.remove('open');
    odVue = null;
  };

  // ── L'homographie ─────────────────────────────────────────────────────────
  // On cherche la matrice qui envoie le RECTANGLE de sortie sur le
  // QUADRILATÈRE de la photo : c'est le sens inverse du redressement, et c'est
  // celui dont on a besoin, puisqu'on balaie les pixels de la sortie pour aller
  // chercher leur couleur dans la source.
  // Huit inconnues, huit équations, un pivot de Gauss. Aucune bibliothèque.
  function odHomographie(dst, src) {
    const A = [], B = [];
    for (let i = 0; i < 4; i++) {
      const x = dst[i].x, y = dst[i].y, u = src[i].x, v = src[i].y;
      A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); B.push(u);
      A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); B.push(v);
    }
    for (let c = 0; c < 8; c++) {
      let p = c;
      for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
      if (Math.abs(A[p][c]) < 1e-12) return null;          // quadrilatère dégénéré
      const tA = A[c]; A[c] = A[p]; A[p] = tA;
      const tB = B[c]; B[c] = B[p]; B[p] = tB;
      for (let r = 0; r < 8; r++) {
        if (r === c) continue;
        const k = A[r][c] / A[c][c];
        if (!k) continue;
        for (let j = c; j < 8; j++) A[r][j] -= k * A[c][j];
        B[r] -= k * B[c];
      }
    }
    const h = [];
    for (let i = 0; i < 8; i++) h.push(B[i] / A[i][i]);
    h.push(1);
    return h;
  }
  const odDist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

  // Le redressement. Bilinéaire : au plus proche voisin, les petits caractères
  // d'une posologie deviennent illisibles.
  function odRedresser(base, q) {
    const l = Math.round(Math.max(odDist(q[0], q[1]), odDist(q[3], q[2])));
    const h = Math.round(Math.max(odDist(q[0], q[3]), odDist(q[1], q[2])));
    if (l < 8 || h < 8) return null;
    // On borne la sortie : au-delà, on fabrique des pixels sans rien apprendre.
    const f = Math.min(1, 2400 / Math.max(l, h));
    const L = Math.max(8, Math.round(l * f)), H = Math.max(8, Math.round(h * f));
    const M = odHomographie([{ x: 0, y: 0 }, { x: L, y: 0 }, { x: L, y: H }, { x: 0, y: H }], q);
    if (!M) return null;

    const sc = base.getContext('2d').getImageData(0, 0, base.width, base.height);
    const sd = sc.data, sw = base.width, sh = base.height;
    const out = new ImageData(L, H), od = out.data;
    let k = 0;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < L; x++, k += 4) {
        const w = M[6] * x + M[7] * y + M[8];
        const sx = (M[0] * x + M[1] * y + M[2]) / w;
        const sy = (M[3] * x + M[4] * y + M[5]) / w;
        if (sx < 0 || sy < 0 || sx > sw - 1 || sy > sh - 1) {
          od[k] = od[k + 1] = od[k + 2] = 255; od[k + 3] = 255; continue;
        }
        const x0 = sx | 0, y0 = sy | 0;
        const x1 = x0 + 1 < sw ? x0 + 1 : x0, y1 = y0 + 1 < sh ? y0 + 1 : y0;
        const ax = sx - x0, ay = sy - y0;
        const i00 = (y0 * sw + x0) * 4, i10 = (y0 * sw + x1) * 4;
        const i01 = (y1 * sw + x0) * 4, i11 = (y1 * sw + x1) * 4;
        for (let c = 0; c < 3; c++) {
          const haut = sd[i00 + c] + (sd[i10 + c] - sd[i00 + c]) * ax;
          const bas  = sd[i01 + c] + (sd[i11 + c] - sd[i01 + c]) * ax;
          od[k + c] = haut + (bas - haut) * ay;
        }
        od[k + 3] = 255;
      }
    }
    const c = document.createElement('canvas');
    c.width = L; c.height = H;
    c.getContext('2d').putImageData(out, 0, 0);
    return c;
  }

  // CE QUI SORT, toujours : l'image de travail, telle qu'elle est affichée.
  // Ni le canevas d'affichage, ni ses repères.
  function odCanvasFinal() { return odVue ? odVue.travail : null; }

  // ── Les actions ───────────────────────────────────────────────────────────
  window.odRecadrer = function () {
    const v = odVue; if (!v || v.pose.length !== 4) return;
    const c = odRedresser(v.travail, v.pose);
    if (!c) { alert('Les quatre coins ne forment pas une surface exploitable. Reprenez-les.'); return; }
    v.travail = c; v.pose = [];
    odRendVue();
  };
  window.odPivoter = function (sens) {
    const v = odVue; if (!v || !v.travail) return;
    const s = v.travail;
    const c = document.createElement('canvas');
    c.width = s.height; c.height = s.width;
    const ctx = c.getContext('2d');
    ctx.translate(c.width / 2, c.height / 2);
    ctx.rotate(sens * 90 * Math.PI / 180);
    ctx.drawImage(s, -s.width / 2, -s.height / 2);
    v.travail = c; v.pose = [];
    odRendVue();
  };
  window.odRecommencer = function () {
    const v = odVue; if (!v) return;
    v.travail = v.orig; v.pose = [];
    odRendVue();
  };
  window.odDefaire = function () {
    const v = odVue; if (!v || !v.pose.length) return;
    v.pose.pop();
    odRendVue();
  };

  // ── Rendu ─────────────────────────────────────────────────────────────────
  // DEUX canevas superposés, et c'est délibéré : les coins et le cadre ne sont
  // JAMAIS dessinés sur l'image. Quoi qu'il arrive — un clic droit sur la
  // photo, une capture — ce qu'on prend de cet écran est une ordonnance propre.
  function odRendVue() {
    const v = odVue; if (!v || !v.travail) return;
    const cv = document.getElementById('od-v-canvas');
    const rp = document.getElementById('od-v-repere');
    const ctx = cv.getContext('2d'), rc = rp.getContext('2d');
    const t = v.travail;

    const f = Math.min(1, 1040 / t.width, (window.innerHeight - 210) / t.height);
    const L = Math.round(t.width * f), H = Math.round(t.height * f);
    cv.width = L; cv.height = H;
    rp.width = L; rp.height = H;
    rp.style.width = L + 'px'; rp.style.height = H + 'px';
    rp.dataset.f = f;
    ctx.drawImage(t, 0, 0, L, H);

    rc.clearRect(0, 0, L, H);
    const n = v.pose.length;
    if (n) {
      rc.save();
      if (n === 4) {
        // Assombrir hors du document : le « trou » se fait par pair-impair.
        rc.beginPath();
        rc.rect(0, 0, L, H);
        rc.moveTo(v.pose[0].x * f, v.pose[0].y * f);
        for (let i = 3; i >= 1; i--) rc.lineTo(v.pose[i].x * f, v.pose[i].y * f);
        rc.closePath();
        rc.fillStyle = 'rgba(16,26,21,.58)';
        rc.fill('evenodd');
      }
      rc.beginPath();
      rc.moveTo(v.pose[0].x * f, v.pose[0].y * f);
      for (let i = 1; i < n; i++) rc.lineTo(v.pose[i].x * f, v.pose[i].y * f);
      if (n === 4) rc.closePath();
      rc.strokeStyle = '#7ED9A8'; rc.lineWidth = 2; rc.stroke();
      for (let i = 0; i < n; i++) {
        rc.beginPath();
        rc.arc(v.pose[i].x * f, v.pose[i].y * f, 11, 0, 6.2832);
        rc.fillStyle = '#fff'; rc.fill();
        rc.strokeStyle = '#1D5C3A'; rc.lineWidth = 3; rc.stroke();
        rc.fillStyle = '#1D5C3A'; rc.font = 'bold 12px system-ui';
        rc.textAlign = 'center'; rc.textBaseline = 'middle';
        rc.fillText(String(i + 1), v.pose[i].x * f, v.pose[i].y * f + 1);
      }
      rc.restore();
    }

    odDerniereTaille = t.width + ' × ' + t.height;
    document.getElementById('od-v-etat').textContent = odDerniereTaille + ' px';
    // La consigne dit TOUJOURS quel geste vient ensuite. C'est ce qui remplace
    // un mode d'emploi.
    document.getElementById('od-v-aide').textContent = n === 0
      ? 'Cliquez le coin ' + OD_COINS[0] + ' du document — ou copiez l’image telle quelle.'
      : n < 4
        ? 'Cliquez maintenant le coin ' + OD_COINS[n] + '.'
        : 'Les quatre coins sont posés. « Recadrer » redresse le document ; un coin mal placé se rattrape en le déplaçant.';
    const b = document.getElementById('od-v-recadrer');
    b.style.display = n === 4 ? '' : 'none';
    document.getElementById('od-v-defaire').style.display = (n > 0 && n < 4) ? '' : 'none';
    document.getElementById('od-v-reprendre').style.display =
      (v.travail !== v.orig || n) ? '' : 'none';
  }
  let odDerniereTaille = '';

  // ── Poser et rectifier les coins ──────────────────────────────────────────
  // Un CLIC pose le coin suivant. Une fois les quatre posés, un clic près d'un
  // coin le reprend et le glisse : c'est le seul cas où il faut maintenir.
  function odBrancherCadre() {
    const cv = document.getElementById('od-v-repere'); if (!cv) return;
    const pos = (ev) => {
      const r = cv.getBoundingClientRect();
      const t = (ev.touches && ev.touches[0]) || (ev.changedTouches && ev.changedTouches[0]) || ev;
      const f = Number(cv.dataset.f) || 1;
      return { x: (t.clientX - r.left) * (cv.width / r.width) / f,
               y: (t.clientY - r.top) * (cv.height / r.height) / f };
    };
    const proche = (p) => {
      const v = odVue;
      // Le doigt est gros, et l'écran du comptoir n'est pas un écran de
      // graphiste : on accepte large, proportionnellement à l'image.
      const seuil = Math.max(24, Math.min(v.travail.width, v.travail.height) / 16);
      let d = seuil, k = -1;
      for (let i = 0; i < v.pose.length; i++) {
        const dd = odDist(p, v.pose[i]);
        if (dd < d) { d = dd; k = i; }
      }
      return k;
    };
    const debut = (ev) => {
      const v = odVue; if (!v || !v.travail) return;
      ev.preventDefault();
      const p = pos(ev);
      const k = proche(p);
      if (k >= 0) { v.glisse = k; return; }      // rectification d'un coin posé
      if (v.pose.length < 4) {
        v.pose.push({ x: Math.max(0, Math.min(v.travail.width, p.x)),
                      y: Math.max(0, Math.min(v.travail.height, p.y)) });
        odRendVue();
      }
    };
    const bouge = (ev) => {
      const v = odVue; if (!v || v.glisse < 0) return;
      ev.preventDefault();
      const p = pos(ev);
      v.pose[v.glisse] = { x: Math.max(0, Math.min(v.travail.width, p.x)),
                           y: Math.max(0, Math.min(v.travail.height, p.y)) };
      odRendVue();
    };
    const fin = () => { if (odVue) odVue.glisse = -1; };
    cv.addEventListener('mousedown', debut);
    window.addEventListener('mousemove', bouge);
    window.addEventListener('mouseup', fin);
    cv.addEventListener('touchstart', debut, { passive: false });
    cv.addEventListener('touchmove', bouge, { passive: false });
    cv.addEventListener('touchend', fin);
  }

  // ── Sortir l'image : copier, ou télécharger ───────────────────────────────
  // Le presse-papiers n'accepte que le PNG — Chrome refuse le JPEG, et Safari
  // exige que le ClipboardItem soit construit avec une PROMESSE de blob, dans
  // le geste de l'utilisateur. D'où cette forme, qui marche partout.
  window.odCopier = async function () {
    const c = odCanvasFinal(); if (!c) return;
    const b = document.getElementById('od-v-copier');
    const avant = b.textContent;
    try {
      if (!navigator.clipboard || !window.ClipboardItem) throw new Error('presse-papiers indisponible');
      const png = new Promise(function (ok) { c.toBlob(ok, 'image/png'); });
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
      b.textContent = '✓ Copié · ' + odDerniereTaille;
      b.classList.add('od-ok');
      setTimeout(function () { b.textContent = avant; b.classList.remove('od-ok'); }, 1800);
    } catch (e) {
      // Pas de drame : on bascule sur le téléchargement, en le disant.
      odTelecharger();
      alert('Votre navigateur ne permet pas la copie directe.\n\n'
        + 'L’image a été téléchargée : vous pouvez l’insérer dans le logiciel depuis le dossier Téléchargements.');
    }
  };

  window.odTelecharger = function () {
    const c = odCanvasFinal(); if (!c || !odVue) return;
    const d = odVue.depot;
    const propre = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase();
    const nom = 'document-' + (propre(d.nom + '-' + d.prenom) || 'depot')
      + (odVue.index ? '-' + (odVue.index + 1) : '') + '.jpg';
    c.toBlob(function (b) {
      if (!b) return;
      const u = URL.createObjectURL(b);
      const a = document.createElement('a');
      a.href = u; a.download = nom;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(u); }, 4000);
    }, 'image/jpeg', 0.92);
  };

  // Enregistrer le redressement et le détourage DANS le dépôt : utile avant de
  // rattacher à un dossier, pour que la pièce conservée soit la bonne.
  window.odEnregistrerRecadrage = async function () {
    const v = odVue; if (!v) return;
    const c = odCanvasFinal(); if (!c) return;
    const b = document.getElementById('od-v-garder');
    b.disabled = true; b.textContent = 'Enregistrement…';
    try {
      const data = c.toDataURL('image/jpeg', 0.9).split(',')[1];
      const r = await fetch('/api/images', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mime: 'image/jpeg', data: data })
      });
      const j = await r.json().catch(function () { return null; });
      if (!r.ok || !j || !j.ok) { alert('Enregistrement refusé : ' + ((j && j.error) || r.status)); return; }
      const f = (v.depot.fichiers || [])[v.index];
      if (f) { f.fichId = j.id; f.fichMime = 'image/jpeg'; f.fichTaille = Math.round(data.length * 3 / 4); }
      v.depot.updatedAt = Date.now();
      odSave(true);
      // On ne referme PAS : refermer apres un enregistrement donne
      // l'impression que le travail a ete perdu. On le dit, on reste.
      const f2 = (v.depot.fichiers || [])[v.index];
      v.orig = v.travail;
      b.textContent = '\u2713 Remplac\u00e9'; b.classList.add('od-ok');
      setTimeout(function () { b.textContent = 'Remplacer dans le d\u00e9p\u00f4t'; b.classList.remove('od-ok'); }, 1800);
      window.odRender();
    } catch (e) {
      alert('Enregistrement impossible : ' + e.message);
    } finally { b.disabled = false; b.textContent = 'Enregistrer le recadrage'; }
  };

  // ── Rattacher à un dossier ────────────────────────────────────────────────
  let odRattId = null;
  window.odFormRattacher = function (id) {
    odRattId = id;
    document.getElementById('od-r-q').value = '';
    odRendRattacher();
    document.getElementById('od-ov-ratt').classList.add('open');
  };
  window.odFermerRattacher = function () { document.getElementById('od-ov-ratt').classList.remove('open'); };

  window.odRendRattacher = function () {
    const q = String((document.getElementById('od-r-q') || {}).value || '').trim().toLowerCase();
    const cand = [];
    odLocs().forEach(function (l) {
      if (!l || l.id == null) return;
      cand.push({ type: 'location', ref: l.id, qui: ((l.nom || '') + ' ' + (l.prenom || '')).trim(),
                  quoi: 'Location' + (l.num ? ' n° ' + l.num : '') });
    });
    odRenouv().forEach(function (r) {
      if (!r || r.id == null) return;
      cand.push({ type: 'renouvellement', ref: r.id, qui: ((r.nom || '') + ' ' + (r.prenom || '')).trim(),
                  quoi: 'Renouvellement' });
    });
    const l = cand.filter(function (c) { return !q || rechCorrespond(q, c.qui); }).slice(0, 40);
    const el = document.getElementById('od-r-liste');
    el.innerHTML = l.length
      ? l.map(function (c, i) {
          return '<button class="od-r-item" onclick="odRattacherA(' + i + ')">'
            + '<span class="od-r-qui">' + E(c.qui || '(sans nom)') + '</span>'
            + '<span class="od-r-quoi">' + E(c.quoi) + '</span></button>';
        }).join('')
      : '<div class="od-vide">Aucun dossier ne correspond.</div>';
    odRattCand = l;   // un gestionnaire ne reçoit qu'un indice, jamais un nom
  };
  let odRattCand = [];
  window.odRattacherA = function (i) {
    const c = odRattCand[i]; if (!c) return;
    const d = odListe().find(function (x) { return x && x.id === odRattId; }); if (!d) return;
    d.lien = { type: c.type, ref: c.ref };
    d.archiveLe = null;   // rattaché, il n'est plus une archive : il est conservé
    d.rattacheLe = Date.now(); d.rattachePar = (odUser() || {}).id || null;
    d.updatedAt = Date.now();
    if (typeof logAction === 'function') logAction('Dépôt rattaché', '');
    odSave(true); odFermerRattacher(); window.odRender();
  };
  window.odDetacher = function (id) {
    const d = odListe().find(function (x) { return x && x.id === id; }); if (!d) return;
    if (!confirm('Détacher ce dépôt de son dossier ?\n\nIl repartira dans la boîte, et sera effacé sept jours après son arrivée.')) return;
    d.lien = null; d.updatedAt = Date.now();
    odSave(true); window.odRender();
  };

  // ── Demander un document à un patient ─────────────────────────────────────
  //
  // L'affiche du comptoir suppose le patient DEVANT le comptoir. Au téléphone,
  // il fallait lui dicter une adresse — ou le renvoyer vers la boîte mail de
  // l'officine, qui est précisément ce que ce module remplace.
  //
  // Le lien envoyé ici PORTE le dossier : le dépôt arrive nominatif et déjà
  // rattaché, sans rien à saisir ni numéro à lire. Le mécanisme existait dans
  // depots.js depuis le premier jour (`/o/<jeton>`) ; rien ne l'appelait.
  //
  // LA CIBLE N'EST PAS LE RATTACHEMENT. Le dossier visé est rangé dans `cible`,
  // pas dans `lien` : tant que rien n'est arrivé, la demande doit rester
  // purgeable comme n'importe quel dépôt sans suite. C'est le serveur qui
  // recopie `cible` dans `lien` au moment du dépôt — donc au moment où il y a
  // vraiment quelque chose à conserver.
  // `court` est l'etiquette du bouton : « Une carte de mutuelle » sur deux
  // lignes dans une pastille de 160 px se lit moins bien que « Carte de
  // mutuelle » sur une seule.
  const OD_MOTIFS = {
    document:   { lbl: 'Un document',           court: 'Document',          txt: 'vous pouvez nous transmettre vos documents en photo ici' },
    ordonnance: { lbl: 'Une ordonnance',        court: 'Ordonnance',        txt: 'merci de nous envoyer votre ordonnance en photo ici' },
    mutuelle:   { lbl: 'Une carte de mutuelle', court: 'Carte de mutuelle', txt: 'merci de nous envoyer votre carte de mutuelle en photo ici' }
  };

  // 128 bits, en base64url : 22 caractères, la forme qu'attend jetonValide().
  function odJetonNeuf() {
    const a = new Uint8Array(16);
    (window.crypto || window.msCrypto).getRandomValues(a);
    let b = '';
    for (let i = 0; i < a.length; i++) b += String.fromCharCode(a[i]);
    return btoa(b).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  // Même adresse que les liens de renouvellement : un sous-domaine dédié
  // inspire plus confiance dans un SMS que le nom du back-office.
  function odBaseLien() {
    // `basePatients` d'abord, `renouvBase` ensuite : un poste ouvert depuis
    // ce matin parle peut-etre encore a un serveur d'avant le renommage.
    const c = window.APP_CONFIG || {};
    const b = c.basePatients || c.renouvBase;
    return (typeof b === 'string' && /^https?:\/\//i.test(b)) ? b.replace(/\/+$/, '') : location.origin;
  }
  // Un seul caractère accentué ferait basculer tout le message en Unicode,
  // donc de 160 à 70 caractères par segment.
  function odAscii(t) {
    return String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/[^A-Za-z0-9 '\-]/g, '').trim();
  }
  function odDemandes(l) {
    const n = Date.now();
    return (l || []).filter(d => d && d.jeton && !d.recuLe && !(d.expireLe && n > d.expireLe))
      .slice().sort((a, b) => (b.demandeLe || 0) - (a.demandeLe || 0));
  }
  function odMemeCible(a, b) {
    if (!a || !b) return false;
    return a.type === b.type && String(a.ref) === String(b.ref);
  }
  function odDemandeOuverte(cible) {
    if (!cible) return null;
    return odDemandes(odListe()).find(d => odMemeCible(d.cible, cible)) || null;
  }
  // LE TEXTE NE DIT PAS CE QU'IL Y A DANS LE DOCUMENT au-delà de ce qu'on a
  // demandé. Nommer un examen dans un SMS, c'est l'écrire sur un écran
  // verrouillé — et inviter le patient à envoyer ce qu'on ne lui a pas demandé.
  function odTexteSms(motif, prenom, lien) {
    const m = OD_MOTIFS[motif] || OD_MOTIFS.document;
    const sig = ' Pharmacie du Centre';
    const p = odAscii(prenom);
    const avec = 'Bonjour ' + p + ', ' + m.txt + ' : ' + lien + sig;
    // Le lien pèse une soixantaine de caractères — sa longueur exacte dépend du
    // domaine patient, qui se règle hors du code. Si le prénom fait déborder le segment,
    // on le laisse tomber plutôt que de payer un crédit de plus : le patient
    // reconnaît l'expéditeur, affiché en tête du SMS.
    return (p && avec.length <= 160) ? avec : ('Bonjour, ' + m.txt + ' : ' + lien + sig);
  }

  // ctx : {nom, prenom, tel, naissance, cible:{type,ref}, motif}
  window.odDemander = function (ctx) {
    ctx = ctx || {};
    if (typeof window.openSmsModal !== 'function') { odToast('Module SMS indisponible.'); return; }
    const tel = String(ctx.tel || '').trim();
    if (!tel) { odToast('Pas de numéro de mobile sur ce dossier.'); return; }
    const motif = OD_MOTIFS[ctx.motif] ? ctx.motif : 'document';
    const now = Date.now();
    const l = odListe();

    // On RÉUTILISE la demande en cours plutôt que d'en ouvrir une seconde : le
    // patient a peut-être gardé le premier SMS, et deux liens vivants pour la
    // même chose feraient deux dépôts à rattacher.
    let d = odDemandeOuverte(ctx.cible);
    if (!d) {
      let id = now; const pris = {}; l.forEach(function (x) { if (x) pris[x.id] = 1; });
      while (pris[id]) id++;
      d = {
        id: id, ts: now, origine: 'demande', jeton: odJetonNeuf(),
        nom: String(ctx.nom || '').slice(0, 60), prenom: String(ctx.prenom || '').slice(0, 60),
        naissance: ctx.naissance || null, tel: tel,
        cible: ctx.cible || null, motif: motif,
        demandeLe: now, demandePar: (odUser() || {}).id || null, envois: 0,
        expireLe: now + OD_JOURS * 86400000,
        fichiers: [], recuLe: null, lien: null, archiveLe: null, updatedAt: now
      };
      l.push(d);
    } else {
      d.motif = motif; d.tel = tel; d.updatedAt = now;
    }
    // LE JETON EST ENREGISTRÉ TOUT DE SUITE. S'il n'existait qu'en mémoire
    // jusqu'à l'envoi, la resynchronisation (toutes les 8 s) l'effacerait et le
    // lien du SMS ouvrirait sur « lien non valable ».
    odSave(true);

    const lien = odBaseLien() + '/o/' + d.jeton;
    const ordre = [motif].concat(Object.keys(OD_MOTIFS).filter(function (k) { return k !== motif; }));
    const tpls = ordre.map(function (k) {
      return { lbl: OD_MOTIFS[k].lbl, text: odTexteSms(k, d.prenom, lien) };
    });
    const ou = d.cible ? odNomDossier(d.cible) : '';

    window.openSmsModal({
      titre: 'Demander un document au patient',
      tel: tel, nom: d.nom, prenom: d.prenom, source: 'depot', tag: 'demande',
      info: '<strong>' + E(((d.nom || '') + ' ' + (d.prenom || '')).trim() || ou) + '</strong>'
        + '<div style="font-size:.78rem;color:var(--gray-500);margin-top:4px">'
        + 'Le lien est nominatif : ce que le patient enverra arrivera à son nom, '
        + 'déjà rattaché' + (ou ? ' à son dossier' : '') + '. Il reste valable sept jours.</div>',
      templates: tpls, text: tpls[0].text,
      onSent: function (r) {
        // La demande telle qu'elle est MAINTENANT : la resynchronisation a pu
        // remplacer la collection pendant qu'on rédigeait le SMS, et l'objet
        // qu'on tenait n'en fait alors plus partie.
        const df = odListe().find(function (x) { return x && x.id === d.id; }) || d;
        df.envois = (df.envois || 0) + 1;
        df.demandeLe = Date.now();
        df.smsId = (r && r.id) || null;
        df.updatedAt = Date.now();
        if (typeof logAction === 'function') logAction('Document demandé au patient', '');
        odToast('Lien envoyé à ' + (d.prenom || d.nom || 'ce patient') + '.');
        odSave(true); window.odRender();
      }
    });
  };

  window.odRelancer = function (id) {
    const d = odListe().find(function (x) { return x && x.id === id; }); if (!d) return;
    window.odDemander({ nom: d.nom, prenom: d.prenom, tel: d.tel, naissance: d.naissance,
                        cible: d.cible, motif: d.motif });
  };
  window.odAnnulerDemande = function (id) {
    const l = odListe(), i = l.findIndex(function (x) { return x && x.id === id; }); if (i < 0) return;
    if (!confirm('Annuler cette demande ?\n\nLe lien déjà envoyé au patient cessera de fonctionner.')) return;
    if (typeof markDeleted === 'function') markDeleted('depots', id);
    l.splice(i, 1);
    odSave(true); window.odRender();
  };

  // ── Choisir à qui demander ────────────────────────────────────────────────
  //
  // Trois boutons plutôt qu'un menu déroulant : au comptoir, un menu, c'est
  // deux gestes et une liste qui masque l'écran pendant qu'on la lit. Trois
  // choix se prennent d'un coup d'œil, et se touchent du doigt.
  const OD_MOT_ICO = {
    document:   '<path d="M14 3v5h5"/><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/>',
    ordonnance: '<rect x="5" y="3.5" width="14" height="17" rx="2"/><path d="M9 3.5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v1.3H9z"/><path d="M8.5 10h7"/><path d="M8.5 13.5h5"/>',
    mutuelle:   '<rect x="2.5" y="5.5" width="19" height="13" rx="2"/><path d="M2.5 10h19"/><path d="M6 14.5h4"/>'
  };
  const OD_MOT_CLES = Object.keys(OD_MOTIFS);
  let odDemCand = [], odDemMotif = 'document';

  function odRendMotifs() {
    const z = document.getElementById('od-d-motifs'); if (!z) return;
    z.innerHTML = OD_MOT_CLES.map(function (k, i) {
      return '<button type="button" class="' + (k === odDemMotif ? 'on' : '') + '"'
        + ' onclick="odMotif(' + i + ')">'
        + '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor"'
        + ' stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">'
        + OD_MOT_ICO[k] + '</svg>' + E(OD_MOTIFS[k].court || OD_MOTIFS[k].lbl) + '</button>';
    }).join('');
  }
  // Un gestionnaire ne reçoit qu'un indice, jamais une chaîne saisie.
  window.odMotif = function (i) {
    const k = OD_MOT_CLES[i]; if (!k) return;
    odDemMotif = k;
    odRendMotifs();
    const q = document.getElementById('od-d-q'); if (q) q.focus();
  };

  window.odFormDemander = function () {
    odDemMotif = 'document';
    odRendMotifs();
    window.odAnnulerNeuf();
    const q = document.getElementById('od-d-q'); if (q) q.value = '';
    odRendDemander();
    document.getElementById('od-ov-dem').classList.add('open');
    // Le curseur dans le champ tout de suite : on ouvre cette fenêtre pour
    // taper un nom, jamais pour la regarder.
    setTimeout(function () { if (q) q.focus(); }, 60);
  };
  window.odFermerDemander = function () { document.getElementById('od-ov-dem').classList.remove('open'); };

  window.odRendDemander = function () {
    const qBrut = String((document.getElementById('od-d-q') || {}).value || '').trim();
    const q = qBrut.toLowerCase();
    const cand = [];
    // Les dossiers d'abord : c'est là que le rattachement automatique a le plus
    // de valeur. La fiche patient ensuite, pour tout le reste.
    odLocs().forEach(function (l) {
      if (!l || l.id == null) return;
      cand.push({ type: 'location', ref: l.id, tel: l.tel || '', nom: l.nom || '', prenom: l.prenom || '',
                  quoi: 'Location' + (l.num ? ' n° ' + l.num : '') });
    });
    odRenouv().forEach(function (r) {
      if (!r || r.id == null) return;
      cand.push({ type: 'renouvellement', ref: r.id, tel: r.tel || '', nom: r.nom || '', prenom: r.prenom || '',
                  quoi: 'Renouvellement' });
    });
    odPatients().forEach(function (p) {
      if (!p || p.id == null) return;
      cand.push({ type: 'patient', ref: p.id, tel: p.tel || '', nom: p.nom || '', prenom: p.prenom || '',
                  quoi: 'Fiche patient' });
    });
    const l = cand.filter(function (c) {
      if (!c.tel) return false;                       // sans mobile, rien à envoyer
      return q.length >= 2 && rechCorrespond(q, c.nom, c.prenom, c.tel);
    }).slice(0, 40);
    odDemCand = l;                                    // un gestionnaire ne reçoit qu'un indice
    const el = document.getElementById('od-d-liste');
    if (!el) return;
    // Taper dans la recherche referme le formulaire : il a ete prerempli a
    // partir d'un autre nom, le garder ouvert servirait a creer la mauvaise fiche.
    window.odAnnulerNeuf();
    // ON PROPOSE DE CREER MEME QUAND LA LISTE N'EST PAS VIDE. Des homonymes
    // peuvent repondre a la recherche sans qu'aucun soit la bonne personne ;
    // n'offrir la creation qu'en cas de liste vide obligerait a inventer une
    // faute de frappe pour y arriver.
    const creer = q.length < 2 ? ''
      : '<button class="od-r-item od-creer" onclick="odNouveauPatient()">'
        + '<span><span class="od-r-qui">+ Créer la fiche de « ' + E(qBrut) + ' »</span>'
        + '<br><span class="od-d-tel">Le patient n’est pas encore dans la base</span></span>'
        + '</button>';
    el.innerHTML = q.length < 2
      ? '<div class="od-vide">Tapez les premières lettres d’un nom.</div>'
      : (l.length
          ? l.map(function (c, i) {
              // Une demande déjà partie se voit ici : sans cela on en enverrait
              // une deuxième sans savoir que la première attend.
              const deja = odDemandeOuverte({ type: c.type, ref: c.ref });
              return '<button class="od-r-item" onclick="odDemanderA(' + i + ')">'
                + '<span>'
                +   '<span class="od-r-qui">' + E(((c.nom || '') + ' ' + (c.prenom || '')).trim() || '(sans nom)') + '</span>'
                +   '<br><span class="od-d-tel">' + E(odTel(c.tel)) + '</span>'
                +   (deja ? ' <span class="od-d-deja">· déjà demandé</span>' : '')
                + '</span>'
                + '<span class="od-d-bad ' + (c.type === 'location' ? 'loc' : c.type === 'renouvellement' ? 'ren' : 'pat') + '">'
                + E(c.quoi) + '</span></button>';
            }).join('') + creer
          : '<div class="od-vide">Aucun dossier avec un mobile à ce nom.</div>' + creer);
  };
  // 0601020304 se lit mal d'un coup d'œil ; 06 01 02 03 04 se vérifie.
  function odTel(t) {
    const n = String(t || '').replace(/\D/g, '');
    return n.length === 10 ? n.replace(/(\d\d)(?=\d)/g, '$1 ') : String(t || '');
  }
  // ── CRÉER LA FICHE SANS QUITTER LA DEMANDE ────────────────────────────────
  //
  // Le cas qui manquait : quelqu'un demande un document à une personne qui
  // n'est pas encore dans la base. Il fallait sortir, ouvrir le Back Office,
  // créer la fiche, revenir, retaper le nom. Entre les deux, on oublie, ou on
  // envoie la demande au mauvais homonyme.
  //
  // Un gestionnaire ne reçoit jamais de texte saisi : `odNouveauPatient` ne
  // prend aucun argument et relit le champ de recherche lui-même.
  window.odNouveauPatient = function () {
    const q = String((document.getElementById('od-d-q') || {}).value || '').trim();
    // Dans CE champ-là, on tape le nom d'abord : « dupont jean ». Le premier
    // mot part donc dans NOM, le reste dans Prénom. C'est une proposition, pas
    // une décision — les deux champs restent modifiables.
    const mots = q.split(/\s+/).filter(Boolean);
    const v = function (id, val) { const e = document.getElementById(id); if (e) e.value = val; };
    v('od-n-nom', (mots[0] || '').toUpperCase());
    v('od-n-prenom', typeof capPrenom === 'function'
        ? capPrenom(mots.slice(1).join(' ')) : mots.slice(1).join(' '));
    v('od-n-tel', ''); v('od-n-dob', '');
    const e = document.getElementById('od-n-err'); if (e) e.textContent = '';
    const b = document.getElementById('od-d-neuf'); if (b) b.style.display = '';
    const li = document.getElementById('od-d-liste'); if (li) li.style.display = 'none';
    const pi = document.getElementById('od-d-pied'); if (pi) pi.style.display = 'none';
    // Le curseur sur le mobile : c'est la seule chose qu'on n'a pas devinée.
    setTimeout(function () { const t = document.getElementById('od-n-tel'); if (t) t.focus(); }, 60);
  };

  window.odAnnulerNeuf = function () {
    const b = document.getElementById('od-d-neuf'); if (b) b.style.display = 'none';
    const li = document.getElementById('od-d-liste'); if (li) li.style.display = '';
    const pi = document.getElementById('od-d-pied'); if (pi) pi.style.display = '';
  };

  window.odCreerEtDemander = function () {
    const lu = function (id) {
      const e = document.getElementById(id); return e ? String(e.value || '').trim() : '';
    };
    const dire = function (m) { const e = document.getElementById('od-n-err'); if (e) e.textContent = m; };
    const nom = lu('od-n-nom').toUpperCase();
    const prenom = (typeof capPrenom === 'function') ? capPrenom(lu('od-n-prenom')) : lu('od-n-prenom');
    if (!nom) { dire('Le nom est nécessaire.'); return; }
    // LA DATE DE NAISSANCE AUSSI. C'est une création : elle est ce qui
    // distinguera cette personne de son homonyme, aujourd'hui et dans six mois.
    const dob = (typeof dobIso === 'function') ? dobIso(lu('od-n-dob')) : lu('od-n-dob');
    if (!lu('od-n-dob')) { dire('La date de naissance est nécessaire — c’est elle qui distingue deux homonymes.'); return; }
    if (!dob) { dire('Date de naissance : écrivez-la en JJ/MM/AAAA, par exemple 12/03/1948.'); return; }
    // LE MOBILE EST LA CONDITION, PAS UN DÉTAIL. Une fiche sans mobile ne
    // pourrait recevoir aucune demande : on la refuserait ici, et personne ne
    // comprendrait pourquoi la demande n'est jamais partie.
    const ms = (typeof smsMsisdn === 'function') ? smsMsisdn(lu('od-n-tel')) : lu('od-n-tel');
    if (!ms) { dire('Un mobile français est nécessaire : c’est par SMS que part la demande.'); return; }
    if (typeof upsertPatient !== 'function') { dire('Création indisponible sur ce poste.'); return; }

    // `upsertPatient` NE CRÉE PAS TOUJOURS. S'il reconnaît une fiche existante —
    // même nom, date compatible — il la complète au lieu d'en faire une seconde.
    // C'est ce qu'on veut : le geste s'appelle « créer », son résultat est
    // « avoir la bonne fiche ».
    const p = upsertPatient({ nom: nom, prenom: prenom, tel: lu('od-n-tel'), dob: dob });
    if (!p || p.id == null) { dire('Création impossible.'); return; }
    if (typeof logAction === 'function') logAction('Fiche patient créée depuis une demande', '');   // le journal dit le geste, jamais pour qui
    // Une création est une action délibérée et rare : elle part tout de suite,
    // sans attendre le regroupement de 600 ms (piège n°6).
    try { if (typeof saveNow === 'function') saveNow(); } catch (e) {}

    window.odAnnulerNeuf();
    window.odFermerDemander();
    window.odDemander({ nom: p.nom, prenom: p.prenom, tel: p.tel,
                        cible: { type: 'patient', ref: p.id }, motif: odDemMotif });
  };

  window.odDemanderA = function (i) {
    const c = odDemCand[i]; if (!c) return;
    window.odFermerDemander();
    window.odDemander({ nom: c.nom, prenom: c.prenom, tel: c.tel,
                        cible: { type: c.type, ref: c.ref }, motif: odDemMotif });
  };

  // ── Traité / supprimé ─────────────────────────────────────────────────────
  // « Traité » est la marche normale : l'ordonnance est saisie dans le LGO, elle
  // n'a plus rien à faire ici. On n'attend pas les sept jours.
  // « TRAITÉ » ARCHIVE, IL N'EFFACE PLUS. L'effacement immédiat ne laissait
  // aucun recours au patient qui rappelle le lendemain (« vous avez bien reçu
  // mon ordonnance ? »). Le document sort de la boîte, reste une semaine dans
  // les traités, puis la purge du serveur l'efface avec son image. Le geste
  // étant réversible, il ne demande plus de confirmation.
  window.odTraite = function (id) {
    const d = odListe().find(function (x) { return x && x.id === id; }); if (!d) return;
    d.archiveLe = Date.now();
    d.archivePar = (odUser() || {}).id || null;
    d.updatedAt = Date.now();
    if (typeof logAction === 'function') logAction('Dépôt traité, archivé', '');
    odSave(true); window.odRender();
  };
  // Sur un document rattaché, « Traité » ne range rien en archive et n'efface
  // rien : il retire seulement la carte de la boîte de réception. Le document
  // reste dans son dossier, avec la rétention du dossier.
  window.odTraiteRattache = function (id) {
    const d = odListe().find(function (x) { return x && x.id === id; }); if (!d || !odRattache(d)) return;
    d.traiteLe = Date.now();
    d.traitePar = (odUser() || {}).id || null;
    d.updatedAt = Date.now();
    if (typeof logAction === 'function') logAction('Dépôt rattaché traité', '');
    odSave(true); window.odRender();
  };
  window.odRemettre = function (id) {
    const d = odListe().find(function (x) { return x && x.id === id; }); if (!d) return;
    if (odRattache(d)) {
      d.traiteLe = null; d.updatedAt = Date.now();
      odSave(true); window.odRender(); return;
    }
    d.archiveLe = null;
    d.remisLe = Date.now();     // sinon un dépôt de plus de sept jours partirait à la purge suivante
    d.updatedAt = Date.now();
    if (typeof logAction === 'function') logAction('Dépôt remis dans la boîte', '');
    odSave(true); window.odRender();
  };

  // ── Importer une ordonnance déjà reçue ────────────────────────────────────
  // Une ordonnance arrivée par mail, ou déjà dans un dossier du poste, n'a
  // aucune raison d'être privée de l'outil de redressement. On l'importe, elle
  // rejoint la boîte comme les autres, et elle suit la même règle : sept jours
  // si personne ne la rattache.
  let odImpFichiers = [];

  window.odFormImporter = function () {
    odImpFichiers = [];
    document.getElementById('od-i-nom').value = '';
    document.getElementById('od-i-prenom').value = '';
    document.getElementById('od-i-f').value = '';
    document.getElementById('od-i-liste').innerHTML = '';
    document.getElementById('od-ov-imp').classList.add('open');
    setTimeout(function () { document.getElementById('od-i-nom').focus(); }, 60);
  };
  window.odFermerImporter = function () { document.getElementById('od-ov-imp').classList.remove('open'); };

  window.odImpChoisir = function (input) {
    // `input.files` est une liste VIVANTE et le champ est vidé juste après :
    // sans cette copie, tout ce qui suit le premier `await` porte sur une liste
    // devenue vide. (Piège n° 5 du CLAUDE.md.)
    odImpFichiers = Array.prototype.slice.call(input.files || []).slice(0, 6);
    input.value = '';
    document.getElementById('od-i-liste').innerHTML = odImpFichiers.length
      ? odImpFichiers.map(function (f) {
          return '<div class="od-i-f">' + E(f.name) + ' <span>' + odPoids(f.size) + '</span></div>';
        }).join('')
      : '';
  };
  function odPoids(n) {
    n = Number(n) || 0;
    if (n < 1024) return n + ' o';
    if (n < 1048576) return Math.round(n / 1024) + ' Ko';
    return (n / 1048576).toFixed(1).replace('.', ',') + ' Mo';
  }
  const OD_IMP_TYPES = {
    'image/jpeg': 1, 'image/png': 1, 'image/webp': 1, 'image/gif': 1, 'application/pdf': 1
  };
  function odLireB64(f) {
    return new Promise(function (ok, ko) {
      const r = new FileReader();
      r.onload = function () {
        const v = String(r.result || ''), i = v.indexOf(',');
        i > 0 ? ok(v.slice(i + 1)) : ko(new Error('illisible'));
      };
      r.onerror = function () { ko(new Error('illisible')); };
      r.readAsDataURL(f);
    });
  }

  window.odImporter = async function () {
    const nom = String(document.getElementById('od-i-nom').value || '').trim();
    const prenom = String(document.getElementById('od-i-prenom').value || '').trim();
    if (!nom || !prenom) { alert('Le nom et le prénom du patient sont nécessaires.'); return; }
    if (!odImpFichiers.length) { alert('Choisissez au moins un fichier.'); return; }
    const b = document.getElementById('od-i-ok');
    b.disabled = true; b.textContent = 'Import…';
    try {
      const poses = [];
      for (const f of odImpFichiers) {
        const mime = OD_IMP_TYPES[f.type] ? f.type : (/\.pdf$/i.test(f.name) ? 'application/pdf' : null);
        if (!mime) { alert('« ' + f.name + ' » n’est ni une image ni un PDF.'); return; }
        if (f.size > 8 * 1024 * 1024) { alert('« ' + f.name + ' » dépasse 8 Mo.'); return; }
        const data = await odLireB64(f);
        const r = await fetch('/api/images', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mime: mime, data: data })
        });
        const j = await r.json().catch(function () { return null; });
        if (!r.ok || !j || !j.ok) { alert('Import refusé : ' + ((j && j.error) || r.status)); return; }
        poses.push({ fichId: j.id, fichMime: mime, fichNom: String(f.name || '').slice(0, 120), fichTaille: f.size });
      }
      const now = Date.now();
      odListe().push({
        id: now, ts: now, origine: 'import',
        nom: nom.toUpperCase(), prenom: prenom, naissance: null,
        fichiers: poses, recuLe: now, lien: null, archiveLe: null,
        parQui: (odUser() || {}).id || null, updatedAt: now
      });
      if (typeof logAction === 'function') logAction('Document importé', '');
      odSave(true); odFermerImporter(); window.odRender();
    } catch (e) {
      alert('Import impossible : ' + e.message);
    } finally { b.disabled = false; b.textContent = 'Importer'; }
  };

  // ── L'ordonnance récupérée pendant une livraison ──────────────────────────
  //
  // Une livraison cochée « ordonnance à récupérer » : au moment où le
  // préparateur la marque livrée, l'appareil photo s'ouvre. Il est chez le
  // patient, dans PILOT, sur son téléphone — il n'y a donc RIEN à saisir : le
  // nom, le prénom et la date de naissance sont dans la tâche de livraison et
  // dans l'annuaire.
  //
  // À l'enregistrement, deux choses d'un coup : l'ordonnance rejoint la boîte
  // de réception, et un dossier « € À facturer » s'ouvre dans les
  // renouvellements. L'ordonnance a été rapportée ; ce qui reste à faire, c'est
  // la facturer.
  let odLiv = null;   // { liv, photos:[{data, apercu, octets}] }

  // La date de naissance n'est pas sur la livraison : elle est dans l'annuaire,
  // qui est la seule source dont on soit sûr.
  function odNaissanceDe(nom, prenom) {
    const l = (typeof patients !== 'undefined' && Array.isArray(patients)) ? patients : [];
    const clef = (n, p) => (typeof ptClef === 'function')
      ? ptClef(n, p) : ((n || '').toUpperCase() + '|' + (p || '').toLowerCase());
    const c = clef(nom, prenom);
    const m = l.filter(x => x && clef(x.nom, x.prenom) === c);
    // Deux homonymes avec des dates différentes : on ne tranche pas à la place
    // du préparateur, on laisse vide plutôt que d'inventer.
    if (m.length !== 1) return null;
    return m[0].dob || null;
  }

  window.odCapturerLivraison = function (livId) {
    const l = (typeof deliveries !== 'undefined' && Array.isArray(deliveries)) ? deliveries : [];
    const liv = l.find(x => x && x.id === livId); if (!liv) return;
    odLiv = { liv: liv, photos: [] };
    const dob = odNaissanceDe(liv.nom, liv.prenom);
    document.getElementById('od-l-qui').textContent =
      (liv.nom || '') + ' ' + (liv.prenom || '')
      + (dob ? ' · né(e) le ' + odJour(dob) : '');
    document.getElementById('od-l-ou').textContent =
      [liv.adresse, liv.commune].filter(Boolean).join(', ');
    document.getElementById('od-l-liste').innerHTML = '';
    document.getElementById('od-l-f').value = '';
    odLivBoutons();
    document.getElementById('od-ov-liv').classList.add('open');
  };
  window.odFermerLivraison = function () {
    document.getElementById('od-ov-liv').classList.remove('open');
    odLiv = null;
  };
  function odLivBoutons() {
    const n = odLiv ? odLiv.photos.length : 0;
    document.getElementById('od-l-ok').style.display = n ? '' : 'none';
    document.getElementById('od-l-ok').textContent = n > 1
      ? 'Enregistrer les ' + n + ' pages' : 'Enregistrer l’ordonnance';
    document.getElementById('od-l-plus').textContent = n ? 'Ajouter une page' : 'Photographier l’ordonnance';
  }

  // Le même filtre que sur la page patient : une photo prise sur un pas de
  // porte porte l'ombre de la main et la lumière de l'entrée. On estime le fond
  // par une moyenne locale, puis on divise — l'ombre part, le trait reste.
  // On ne binarise pas : un seuil trop franc efface une posologie au crayon.
  function odFiltreDoc(src) {
    const w = src.width, h = src.height, d = src.data;
    const g = new Float32Array(w * h);
    for (var i = 0, p = 0; i < d.length; i += 4, p++) {
      g[p] = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    }
    const S = new Float64Array((w + 1) * (h + 1));
    for (var y = 0; y < h; y++) {
      var ligne = 0;
      for (var x = 0; x < w; x++) {
        ligne += g[y * w + x];
        S[(y + 1) * (w + 1) + (x + 1)] = S[y * (w + 1) + (x + 1)] + ligne;
      }
    }
    const r = Math.max(8, Math.round(Math.min(w, h) / 12));
    const out = new Uint8ClampedArray(d.length);
    for (var y2 = 0; y2 < h; y2++) {
      const y0 = Math.max(0, y2 - r), y1 = Math.min(h - 1, y2 + r);
      for (var x2 = 0; x2 < w; x2++) {
        const x0 = Math.max(0, x2 - r), x1 = Math.min(w - 1, x2 + r);
        const n = (x1 - x0 + 1) * (y1 - y0 + 1);
        const somme = S[(y1 + 1) * (w + 1) + (x1 + 1)] - S[y0 * (w + 1) + (x1 + 1)]
                    - S[(y1 + 1) * (w + 1) + x0] + S[y0 * (w + 1) + x0];
        const fond = somme / n;
        const q = y2 * w + x2;
        var v = fond > 1 ? (g[q] / fond) * 255 : 255;
        v = v <= 140 ? v * 0.55 : v >= 250 ? 255 : 77 + (v - 140) * ((255 - 77) / (250 - 140));
        const k = q * 4;
        out[k] = out[k + 1] = out[k + 2] = v; out[k + 3] = 255;
      }
    }
    return new ImageData(out, w, h);
  }

  window.odLivPhoto = function (input) {
    // `input.files` est une liste VIVANTE, vidée juste après : on la copie.
    const fichiers = Array.prototype.slice.call(input.files || []);
    input.value = '';
    if (!fichiers.length || !odLiv) return;
    const f = fichiers[0];
    const b = document.getElementById('od-l-plus');
    const avant = b.textContent; b.textContent = 'Traitement…';
    const url = URL.createObjectURL(f);
    const img = new Image();
    img.onload = function () {
      try {
        const k = Math.min(1, 2000 / Math.max(img.naturalWidth, img.naturalHeight));
        const c = document.createElement('canvas');
        c.width = Math.round(img.naturalWidth * k);
        c.height = Math.round(img.naturalHeight * k);
        const ctx = c.getContext('2d');
        ctx.drawImage(img, 0, 0, c.width, c.height);
        ctx.putImageData(odFiltreDoc(ctx.getImageData(0, 0, c.width, c.height)), 0, 0);
        const u = c.toDataURL('image/jpeg', 0.82);
        const data = u.split(',')[1] || '';
        odLiv.photos.push({ data: data, apercu: u, octets: Math.round(data.length * 3 / 4) });
        odLivRendre();
      } catch (e) {
        alert('La photo n’a pas pu être traitée. Réessayez.');
      }
      URL.revokeObjectURL(url);
      b.textContent = avant; odLivBoutons();
    };
    img.onerror = function () {
      URL.revokeObjectURL(url); b.textContent = avant;
      alert('Photo illisible. Réessayez.');
    };
    img.src = url;
  };
  window.odLivRetirer = function (i) {
    if (!odLiv) return;
    odLiv.photos.splice(i, 1); odLivRendre(); odLivBoutons();
  };
  function odLivRendre() {
    const el = document.getElementById('od-l-liste');
    el.innerHTML = odLiv.photos.map(function (p, i) {
      return '<div class="od-l-p"><img src="' + p.apercu + '" alt="">'
        + '<span>Page ' + (i + 1) + '</span>'
        + '<button onclick="odLivRetirer(' + i + ')" aria-label="Retirer">✕</button></div>';
    }).join('');
  }

  window.odLivEnregistrer = async function () {
    if (!odLiv || !odLiv.photos.length) return;
    const liv = odLiv.liv;
    const b = document.getElementById('od-l-ok');
    b.disabled = true; b.textContent = 'Enregistrement…';
    try {
      const poses = [];
      for (const p of odLiv.photos) {
        const r = await fetch('/api/images', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mime: 'image/jpeg', data: p.data })
        });
        const j = await r.json().catch(function () { return null; });
        if (!r.ok || !j || !j.ok) { alert('Enregistrement refusé : ' + ((j && j.error) || r.status)); return; }
        poses.push({ fichId: j.id, fichMime: 'image/jpeg', fichTaille: p.octets });
      }
      const now = Date.now();
      const dob = odNaissanceDe(liv.nom, liv.prenom);

      // Le dossier à facturer. `facturation` existe déjà dans le module des
      // renouvellements : badge « € À facturer », onglet « À préparer ». Rien
      // de nouveau à expliquer à l'équipe.
      let rid = null;
      if (typeof renouvellements !== 'undefined' && Array.isArray(renouvellements)) {
        const arch = (typeof renouvArchives !== 'undefined' && Array.isArray(renouvArchives)) ? renouvArchives : [];
        rid = renouvellements.concat(arch).reduce((m, x) => (x && x.id > m ? x.id : m), 0) + 1;
        renouvellements.push({
          id: rid,
          nom: String(liv.nom || '').toUpperCase(), prenom: String(liv.prenom || ''),
          dob: dob || '', tel: liv.tel || '', adresse: liv.adresse || '',
          date: odAujourdhui(), cycle: 0, ponctuel: true, nature: 'facturation',
          notes: 'Ordonnance récupérée lors de la livraison du ' + odJourFr(odAujourdhui()) + '.',
          updatedAt: now
        });
      }

      odListe().push({
        id: now, ts: now, origine: 'livraison',
        nom: String(liv.nom || '').toUpperCase(), prenom: String(liv.prenom || ''),
        naissance: dob || null,
        livraisonId: liv.id,
        fichiers: poses, recuLe: now,
        lien: rid ? { type: 'renouvellement', ref: rid } : null,   // rattaché = conservé
        archiveLe: null, parQui: (odUser() || {}).id || null, updatedAt: now
      });
      liv.ordoRecupereeLe = now; liv.updatedAt = now;

      if (typeof logAction === 'function') logAction('Ordonnance récupérée en livraison', '');
      odSave(true);
      odFermerLivraison();
      if (typeof renderD === 'function') renderD();
      if (typeof rnRender === 'function' && document.getElementById('sec-renouvellement')) rnRender();
      window.odRender();
      odToast('Ordonnance enregistrée · dossier « à facturer » ouvert.');
    } catch (e) {
      alert('Enregistrement impossible : ' + e.message);
    } finally { b.disabled = false; odLivBoutons(); }
  };

  function odAujourdhui() {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0')
      + '-' + String(d.getDate()).padStart(2, '0');
  }
  function odJourFr(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
    return m ? m[3] + '/' + m[2] + '/' + m[1] : String(iso || '');
  }
  function odToast(m) {
    const d = document.createElement('div');
    d.textContent = m;
    d.style.cssText = 'position:fixed;bottom:22px;left:50%;transform:translateX(-50%);'
      + 'background:#1D5C3A;color:#fff;padding:11px 20px;border-radius:10px;font-size:.88rem;'
      + 'z-index:99999;box-shadow:0 6px 20px rgba(0,0,0,.25)';
    document.body.appendChild(d);
    setTimeout(function () { d.remove(); }, 3200);
  }

  // ── Rendu de la boîte ─────────────────────────────────────────────────────
  function odVignettes(d) {
    return (d.fichiers || []).map(function (f, i) {
      if (!f || !f.fichId) return '';
      const pdf = f.fichMime === 'application/pdf';
      return '<button class="od-vig' + (pdf ? ' pdf' : '') + '" onclick="odOuvrirFichier(' + (+d.id) + ',' + i + ')" '
        + 'title="' + (pdf ? 'Ouvrir le PDF' : 'Ouvrir, redresser, détourer') + '">'
        + (pdf ? '<span>PDF</span>' : '<img src="/api/images/' + E(f.fichId) + '" alt="" loading="lazy">')
        + '</button>';
    }).join('');
  }

  function odCarte(d, dansBoite) {
    if (dansBoite === 'archive') return odCarteArchive(d);
    const n = odRestant(d);
    const urgent = n != null && n <= 2;
    return '<div class="od-c' + (urgent ? ' urgent' : '') + '">'
      + '<div class="od-c-h">'
      +   '<span class="od-qui">' + E(odIdentite(d)) + '</span>'
      +   '<span class="od-meta">'
      +     (d.origine === 'comptoir' ? 'Déposée depuis l’affiche'
              : d.origine === 'import' ? 'Importée par ' + E(odPrenomDe(d.parQui))
              : d.origine === 'recuperation' ? 'Récupérée chez le patient'
              : 'Envoyée par lien')
      +     ' · ' + E(odQuand(d.ts))
      +   '</span>'
      +   (dansBoite
          ? '<span class="od-reste' + (urgent ? ' urgent' : '') + '">' + E(odMotRestant(n)) + '</span>'
          : '<span class="od-lie">' + E(odDossierCourt(d)) + '</span>')
      + '</div>'
      + '<div class="od-c-v">' + odVignettes(d) + '</div>'
      + '<div class="od-c-a">'
      + (dansBoite
          ? '<button class="btn bp sm" onclick="odFormRattacher(' + (+d.id) + ')">Rattacher à un dossier</button>'
            + '<button class="btn bs sm" onclick="odTraite(' + (+d.id) + ')">Traité</button>'
          : '<button class="btn bs sm" onclick="odTraiteRattache(' + (+d.id) + ')">Traité</button>')
      + '</div></div>';
  }

  function odCarteArchive(d) {
    const lie = odRattache(d);
    const par = lie ? d.traitePar : d.archivePar;
    return '<div class="od-c od-c-arch">'
      + '<div class="od-c-h">'
      +   '<span class="od-qui">' + E(odIdentite(d)) + '</span>'
      +   '<span class="od-meta">Traité ' + E(odQuand(odArchQuand(d)))
      +     (par ? ' par ' + E(odPrenomDe(par)) : '') + '</span>'
      +   (lie
          ? '<span class="od-lie">' + E(odDossierCourt(d)) + '</span>'
          : '<span class="od-reste">' + E(odMotRestant(odRestant(d))) + '</span>')
      + '</div>'
      + '<div class="od-c-v">' + odVignettes(d) + '</div>'
      + '<div class="od-c-a">'
      +   '<button class="btn bs sm" onclick="odRemettre(' + (+d.id) + ')">Remettre dans la boîte</button>'
      +   (lie ? '' : '<button class="btn bs sm" onclick="odFormRattacher(' + (+d.id) + ')">Rattacher à un dossier</button>')
      + '</div></div>';
  }
  // Repliées par défaut : elles ne sont pas le travail du jour. La recherche
  // vit HORS de la zone redessinée toutes les huit secondes (piège n°9).
  let odArchOuvert = false;
  window.odArchBascule = function () { odArchOuvert = !odArchOuvert; window.odRender(); };

  window.odRender = function () {
    if (!document.getElementById('sec-depots')) return;
    const boite = odEnBoite(odListe());
    const classes = odClasses(odListe());

    const nb = document.getElementById('od-nb');
    if (nb) nb.textContent = boite.length ? '· ' + boite.length : '';

    const el = document.getElementById('od-boite');
    if (el) {
      el.innerHTML = boite.length
        ? boite.map(function (d) { return odCarte(d, true); }).join('')
        : '<div class="od-vide">Aucun document en attente.<br>'
          + '<span class="od-vide-s">Ce que les patients envoient depuis l’affiche, ou depuis le lien qu’on leur a adressé, arrive ici.</span></div>';
    }
    // Les demandes parties, dont rien n'est encore revenu. Sans cette liste,
    // une demande envoyée mardi et oubliée ne se rappelle à personne : le
    // patient ne dira jamais qu'il n'a pas cliqué.
    const dem = odDemandes(odListe());
    const hd = document.getElementById('od-h-dem');
    if (hd) hd.style.display = dem.length ? '' : 'none';
    const ed = document.getElementById('od-dem');
    if (ed) {
      ed.style.display = dem.length ? '' : 'none';
      ed.innerHTML = dem.map(function (d) {
        const m = OD_MOTIFS[d.motif] || OD_MOTIFS.document;
        const ou = d.cible ? odNomDossier(d.cible) : '';
        const qui = ((d.nom || '') + ' ' + (d.prenom || '')).trim() || ou || '(sans nom)';
        const rest = Math.max(0, Math.ceil(((d.expireLe || 0) - Date.now()) / 86400000));
        return '<div class="od-dem">'
          + '<div class="od-dem-t"><b>' + E(qui) + '</b> · ' + E(m.lbl.toLowerCase()) + '</div>'
          + '<div class="od-dem-s">Demandé ' + odQuand(d.demandeLe) + ' par ' + E(odPrenomDe(d.demandePar))
          + (d.envois > 1 ? ' · relancé ' + (d.envois - 1) + ' fois' : '')
          + ' · lien valable encore ' + rest + ' jour' + (rest > 1 ? 's' : '') + '</div>'
          + '<div class="od-dem-a">'
          + '<button class="btn bs sm" onclick="odRelancer(' + d.id + ')">Relancer</button>'
          + '<button class="btn bs sm" onclick="odAnnulerDemande(' + d.id + ')">Annuler</button>'
          + '</div></div>';
      }).join('');
    }

    const archTous = odArchives(odListe());
    const aq = String((document.getElementById('od-arch-q') || {}).value || '').trim().toLowerCase();
    const arch = aq ? archTous.filter(function (d) { return odIdentite(d).toLowerCase().indexOf(aq) >= 0; }) : archTous;
    const ha = document.getElementById('od-h-arch');
    if (ha) ha.style.display = archTous.length ? '' : 'none';
    const hb = document.getElementById('od-arch-b');
    if (hb) hb.textContent = (odArchOuvert ? '▾ ' : '▸ ') + 'Archives · ' + archTous.length;
    const hz = document.getElementById('od-arch-z');
    if (hz) hz.style.display = odArchOuvert ? '' : 'none';
    const hy = document.getElementById('od-arch-aide');
    if (hy) hy.style.display = (odArchOuvert && archTous.length) ? '' : 'none';
    const ea = document.getElementById('od-arch');
    if (ea) {
      ea.style.display = odArchOuvert ? '' : 'none';
      ea.innerHTML = arch.length
        ? arch.map(function (d) { return odCarte(d, 'archive'); }).join('')
        : '<div class="od-vide">Aucune archive à ce nom.</div>';
    }

    const hc = document.getElementById('od-h-classes');
    if (hc) hc.style.display = classes.length ? '' : 'none';
    const ec = document.getElementById('od-classes');
    if (ec) {
      ec.style.display = classes.length ? '' : 'none';
      ec.innerHTML = classes.map(function (d) { return odCarte(d, false); }).join('');
    }
    // La pastille du menu : on ne découvre pas une ordonnance en attente en
    // ouvrant le module par hasard.
    const b = document.querySelector('.sb-item[data-sec="depots"]');
    if (b) {
      let p = b.querySelector('.od-pastille');
      if (boite.length) {
        if (!p) { p = document.createElement('span'); p.className = 'od-pastille'; b.appendChild(p); }
        p.textContent = boite.length;
      } else if (p) p.remove();
    }
  };

  // Pour l'accueil : une pastille à côté des autres.
  window.odAlerteAccueil = function () {
    if (!document.querySelector('.sb-item[data-sec="depots"]')) return '';
    const n = odEnBoite(odListe()).length;
    if (!n) return '';
    return '<button class="ac-al" onclick="showSec(\'depots\')"><span class="ac-pt"></span>'
      + n + ' document' + (n > 1 ? 's' : '') + ' déposé' + (n > 1 ? 's' : '') + ' à traiter</button>';
  };

  // ── Back office : l'interrupteur ──────────────────────────────────────────
  // La valeur n'est pas lue dans le bloc mais demandee au serveur : c'est LUI
  // qui decide s'il accepte un depot, et l'ecran doit montrer sa reponse, pas
  // une copie qui pourrait diverger.
  let odOuvert = null;
  window.odRendBO = async function () {
    const el = document.getElementById('od-bo'); if (!el) return;
    el.innerHTML = '<div style="color:var(--gray-500);font-size:.85rem">Lecture de l\u2019\u00e9tat\u2026</div>';
    try {
      const j = await (await fetch('/api/depot/etat', { cache: 'no-store' })).json();
      odOuvert = !!(j && j.ouvert);
    } catch (e) { odOuvert = null; }
    if (odOuvert === null) {
      el.innerHTML = '<div style="color:#B3261E;font-size:.85rem">\u00c9tat indisponible : serveur injoignable.</div>';
      return;
    }
    el.innerHTML =
      '<div class="od-bo-l">'
      + '<span class="od-pt' + (odOuvert ? ' on' : '') + '"></span>'
      + '<span class="od-bo-t">' + (odOuvert
          ? 'Le d\u00e9p\u00f4t est <b>ouvert</b> : les patients peuvent nous envoyer leurs documents.'
          : 'Le d\u00e9p\u00f4t est <b>ferm\u00e9</b> : la page affiche un message d\u2019indisponibilit\u00e9.') + '</span>'
      + (odAdmin()
          ? '<button class="btn ' + (odOuvert ? 'bs' : 'bp') + ' sm" id="od-bo-b" onclick="odBasculerOuverture()">'
            + (odOuvert ? 'Fermer le d\u00e9p\u00f4t' : 'Ouvrir le d\u00e9p\u00f4t') + '</button>'
          : '')
      + '</div>'
      + '<div style="font-size:.78rem;color:var(--gray-500);margin-top:9px;line-height:1.55">'
      + 'Fermer arr\u00eate imm\u00e9diatement les nouveaux d\u00e9p\u00f4ts, sans toucher \u00e0 ceux d\u00e9j\u00e0 re\u00e7us. '
      + 'C\u2019est la contrepartie d\u2019une adresse publique : si l\u2019affiche est photographi\u00e9e et que quelqu\u2019un '
      + 's\u2019amuse, on ferme en un clic, sans attendre un d\u00e9ploiement.</div>';
  };

  window.odBasculerOuverture = async function () {
    if (!odAdmin()) return;
    const vers = !odOuvert;
    if (!vers && !confirm('Fermer le d\u00e9p\u00f4t en ligne ?\n\n'
      + 'Les patients qui scannent l\u2019affiche verront un message d\u2019indisponibilit\u00e9, '
      + 'et les liens envoy\u00e9s par SMS ne fonctionneront plus.')) return;
    const b = document.getElementById('od-bo-b');
    if (b) { b.disabled = true; b.textContent = '\u2026'; }
    try {
      const r = await fetch('/api/depot/ouverture', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ouvert: vers })
      });
      const j = await r.json().catch(function () { return null; });
      if (!r.ok || !j || !j.ok) { alert('Refus\u00e9 : ' + ((j && j.error) || r.status)); }
      else if (typeof logAction === 'function') {
        logAction('D\u00e9p\u00f4t en ligne ' + (vers ? 'ouvert' : 'ferm\u00e9'), '');
      }
    } catch (e) { alert('Impossible : ' + e.message); }
    window.odRendBO();
  };

  // ── CSS ───────────────────────────────────────────────────────────────────
  const OD_CSS = `
  #sec-depots{padding:0}
  .od-wrap{max-width:980px;margin:0 auto}
  .od-bar{display:flex;align-items:center;gap:10px;margin-bottom:18px;flex-wrap:wrap}
  .od-title{display:flex;align-items:center;gap:8px;font-size:18px;font-weight:700;color:#1D5C3A}
  .od-grow{flex:1}
  .od-h{font-size:.78rem;font-weight:700;text-transform:uppercase;letter-spacing:.05em;
    color:var(--gray-500);margin:26px 0 10px 2px}

  .od-c{background:#fff;border:1px solid #e7ece9;border-radius:13px;padding:14px 16px;margin-bottom:11px}
  .od-c-arch{background:#f7f8f7;opacity:.85}
  .od-arch-h{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
  .od-arch-b{border:none;background:none;font:inherit;font-weight:700;color:inherit;cursor:pointer;padding:0;text-transform:inherit;letter-spacing:inherit}
  #od-arch-q{font-size:.82rem;padding:5px 9px;border:1px solid var(--gray-200);border-radius:7px;text-transform:none;letter-spacing:0}
  .od-c-arch .od-c-v{filter:grayscale(.6)}
  .od-c:hover{border-color:#cdd8d1}
  .od-c.urgent{border-color:#F3C9A0;background:#FFFBF6}
  .od-c-h{display:flex;align-items:center;gap:11px;flex-wrap:wrap}
  .od-num{background:#1D5C3A;color:#fff;border-radius:8px;padding:4px 11px;font-weight:800;
    font-size:.92rem;letter-spacing:.03em;font-variant-numeric:tabular-nums;flex:none}
  .od-qui{font-weight:700;font-size:.95rem;color:#1a2b22}
  .od-meta{font-size:.82rem;color:var(--gray-500)}
  .od-reste{margin-left:auto;font-size:.78rem;color:var(--gray-500)}
  .od-reste.urgent{color:#B35309;font-weight:700}
  .od-lie{margin-left:auto;font-size:.8rem;color:#1D5C3A;font-weight:600}
  .od-c-v{display:flex;gap:9px;flex-wrap:wrap;margin-top:12px}
  .od-vig{width:96px;height:124px;border:1px solid #dfe8e2;border-radius:9px;overflow:hidden;
    background:#fff;padding:0;cursor:zoom-in;flex:none;display:block}
  .od-vig img{width:100%;height:100%;object-fit:cover;display:block}
  .od-vig:hover{border-color:#1D5C3A}
  .od-vig.pdf{display:flex;align-items:center;justify-content:center;background:#F1F6F3;
    font-size:.74rem;font-weight:800;color:#1D5C3A;letter-spacing:.05em;cursor:pointer}
  .od-c-a{display:flex;gap:9px;margin-top:13px;flex-wrap:wrap}
  .od-vide{padding:2.2rem 1rem;text-align:center;color:var(--gray-500);font-size:.9rem;
    background:#fff;border:1px dashed #e0e7e3;border-radius:13px;line-height:1.7}
  .od-vide-s{font-size:.82rem}
  .od-bo-l{display:flex;align-items:center;gap:11px;flex-wrap:wrap}
  .od-bo-t{font-size:.9rem}
  .od-pt{width:10px;height:10px;border-radius:50%;background:#C62828;flex:none}
  .od-pt.on{background:#2E7D52}
  .od-bo-l .btn{margin-left:auto}
  .od-pastille{margin-left:auto;background:#C62828;color:#fff;border-radius:999px;
    min-width:19px;height:19px;padding:0 5px;font-size:.7rem;font-weight:800;
    display:inline-flex;align-items:center;justify-content:center}

  /* ── Le visualiseur ── */
  .od-ov{position:fixed;inset:0;background:rgba(16,26,21,.93);z-index:9000;
    display:none;flex-direction:column;align-items:center;padding:14px}
  .od-ov.open{display:flex}
  .od-v-tete{display:flex;align-items:baseline;gap:11px;width:100%;max-width:1100px;margin-bottom:8px}
  .od-v-bar{display:flex;align-items:center;gap:8px;width:100%;max-width:1100px;
    flex-wrap:wrap;justify-content:flex-end;margin-bottom:10px}
  .od-v-t{color:#fff;font-weight:700;font-size:1rem;flex:none}
  .od-v-etat{color:#9fb3a8;font-size:.8rem;font-variant-numeric:tabular-nums}
  .od-v-sp{flex:1}
  .od-b{font:inherit;font-size:.85rem;font-weight:600;cursor:pointer;border-radius:9px;
    padding:9px 13px;border:1px solid rgba(255,255,255,.28);background:transparent;color:#fff}
  .od-b:hover{background:rgba(255,255,255,.12)}
  .od-b.pri{background:#2E7D52;border-color:#2E7D52;font-weight:700}
  .od-b.pri:hover{background:#34936a}
  .od-b.od-ok{background:#1D5C3A;border-color:#1D5C3A}
  .od-b:disabled{opacity:.5;cursor:default}
  .od-v-zone{flex:1;overflow:auto;display:flex;align-items:flex-start;justify-content:center;width:100%}
  /* Deux calques : l'image dessous, les rep\u00e8res dessus. Ce qui se copie ne
     porte jamais de cadre. */
  .od-v-pile{position:relative;line-height:0}
  #od-v-canvas{display:block;border-radius:6px;background:#fff;box-shadow:0 8px 30px rgba(0,0,0,.4)}
  #od-v-repere{position:absolute;left:0;top:0;cursor:crosshair;touch-action:none}
  .od-v-aide{color:#9fb3a8;font-size:.78rem;margin-top:9px;text-align:center}

  /* ── Rattachement ── */
  .od-d-lbl{font-size:.72rem;font-weight:700;text-transform:uppercase;letter-spacing:.06em;
    color:var(--gray-500);margin-bottom:8px}
  .od-seg{display:flex;gap:8px;flex-wrap:wrap}
  .od-seg button{flex:1 1 0;min-width:0;display:flex;align-items:center;justify-content:center;gap:8px;
    white-space:nowrap;font:inherit;font-size:.88rem;font-weight:600;color:var(--gray-700);background:#fff;
    border:1.5px solid #e7ece9;border-radius:11px;padding:13px 12px;cursor:pointer;
    transition:border-color .12s,background .12s,color .12s}
  .od-seg button:hover{border-color:#9ccbb2;background:#F7FBF9}
  .od-seg button.on{border-color:#1D5C3A;background:#1D5C3A;color:#fff}
  .od-seg svg{flex:0 0 auto}
  /* Sur un telephone, trois etiquettes cote a cote sortent de l'ecran : on les
     empile, et le doigt vise une bande pleine largeur. */
  @media(max-width:560px){
    .od-seg{flex-direction:column}
    .od-seg button{justify-content:flex-start;padding:12px 14px}
  }
  .od-d-ch{display:flex;align-items:center;gap:9px;border:1.5px solid #e7ece9;border-radius:11px;
    padding:0 13px;background:#fff;color:var(--gray-500)}
  .od-d-ch:focus-within{border-color:#1D5C3A;color:#1D5C3A}
  .od-d-ch input{flex:1;border:none;outline:none;background:none;font:inherit;font-size:1rem;
    padding:13px 0;color:var(--gray-900)}
  .od-d-pied{font-size:.78rem;color:var(--gray-500);margin-top:12px;line-height:1.5}
  .od-d-tel{font-size:.8rem;color:var(--gray-500);font-variant-numeric:tabular-nums}
  .od-d-bad{margin-left:auto;font-size:.72rem;font-weight:700;border-radius:20px;padding:3px 10px;white-space:nowrap}
  .od-d-bad.loc{background:#E0F2F1;color:#00695C}
  .od-d-bad.ren{background:#E8F5E9;color:#1D5C3A}
  .od-d-bad.pat{background:var(--gray-100);color:var(--gray-600)}
  .od-d-deja{font-size:.74rem;color:#B26A00;font-weight:600}
  .od-r-liste{max-height:44vh;overflow:auto;margin-top:12px;min-height:96px}
  .od-r-item{display:flex;align-items:center;gap:10px;width:100%;text-align:left;
    font:inherit;background:#fff;border:1px solid #e7ece9;border-radius:10px;
    padding:11px 13px;margin-bottom:7px;cursor:pointer}
  /* La creation se distingue des resultats : c'est un geste, pas un choix. */
  .od-creer{border-style:dashed !important}
  .od-creer .od-r-qui{color:var(--g-dark,#1D5C3A)}
  .od-neuf{margin-top:4px}
  .od-neuf-g{display:grid;grid-template-columns:1fr 1fr;gap:9px}
  .od-neuf-g input{padding:10px 12px;font-size:.92rem;font-family:inherit;
    border:1px solid var(--gray-300,#ccc);border-radius:8px;width:100%}
  .od-neuf-g input:focus{outline:none;border-color:var(--g-mid,#2E7D54)}
  .od-neuf-e{color:var(--red,#C62828);font-size:.82rem;min-height:18px;margin-top:7px}
  .od-neuf-b{display:flex;gap:8px;flex-wrap:wrap;margin-top:4px}
  @media(max-width:520px){.od-neuf-g{grid-template-columns:1fr}}
  .od-r-item:hover{border-color:#1D5C3A;background:#F7FBF9}
  .od-r-qui{font-weight:700;font-size:.92rem}
  .od-i-choisir{display:block;margin-top:14px;padding:13px;border:1px dashed #cfdbd3;
    border-radius:11px;text-align:center;font-size:.88rem;font-weight:600;
    color:#1D5C3A;cursor:pointer;background:#F7FBF9}
  .od-i-choisir:hover{border-color:#1D5C3A}
  .od-i-choisir input{display:none}
  .od-i-f{font-size:.82rem;padding:7px 10px;border:1px solid #e7ece9;border-radius:8px;
    margin-top:7px;display:flex;gap:8px}
  .od-i-f span{margin-left:auto;color:var(--gray-500);font-variant-numeric:tabular-nums}
  .od-l-qui{font-size:1.05rem;font-weight:700;color:#1a2b22}
  .od-l-ou{font-size:.84rem;color:var(--gray-500);margin-top:2px}
  /* Le bouton est pris sur un pas de porte, parfois d'une seule main : il
     occupe toute la largeur et se vise sans regarder. */
  .od-l-btn{display:block;margin-top:18px;padding:20px 16px;border-radius:13px;
    background:#1D5C3A;color:#fff;text-align:center;font-size:1.02rem;font-weight:700;
    cursor:pointer}
  .od-l-btn:hover{background:#17492e}
  .od-l-btn input{display:none}
  .od-l-liste{display:flex;gap:9px;flex-wrap:wrap;margin-top:12px}
  .od-l-p{position:relative;width:84px}
  .od-l-p img{width:84px;height:108px;object-fit:cover;border-radius:8px;
    border:1px solid #dfe8e2;display:block;background:#fff}
  .od-l-p span{font-size:.72rem;color:var(--gray-500);display:block;text-align:center;margin-top:3px}
  .od-l-p button{position:absolute;top:-7px;right:-7px;width:22px;height:22px;border-radius:50%;
    border:none;background:#C62828;color:#fff;font-size:.72rem;cursor:pointer;font-family:inherit}
  .od-r-quoi{margin-left:auto;font-size:.78rem;color:var(--gray-500)}
  .od-dem{display:flex;align-items:center;gap:12px;flex-wrap:wrap;border:1px solid var(--gray-200);
    border-radius:10px;padding:9px 13px;margin-bottom:7px;background:#fff}
  .od-dem-t{font-size:.9rem}
  .od-dem-s{font-size:.76rem;color:var(--gray-500)}
  .od-dem-a{margin-left:auto;display:flex;gap:6px}
  @media(max-width:640px){.od-dem-a{margin-left:0;width:100%}}
  @media(max-width:640px){ .od-vig{width:78px;height:102px} }`;

  // ── Gabarit ───────────────────────────────────────────────────────────────
  const OD_SECTION =
    '<div class="od-wrap">'
    + '<div class="od-bar"><div class="od-title">'
    +   '<svg class="ico"><use href="#ic-boite-reception"></use></svg> Boîte de réception'
    +   ' <span id="od-nb" style="color:var(--gray-500);font-weight:600"></span></div>'
    + '<span class="od-grow"></span>'
    + '<button class="btn bp sm" onclick="odFormDemander()">'
    +   '<svg class="ico"><use href="#ic-envoyer"></use></svg> Demander un document</button>'
    + '<button class="btn bs sm" onclick="odFormImporter()">'
    +   '<svg class="ico"><use href="#ic-joindre"></use></svg> Importer un document</button>'
    + '<a class="btn bs sm" href="/documents/affiche-depot-ordonnance.pdf" target="_blank" rel="noopener"'
    +   ' style="text-decoration:none">Affiche</a></div>'
    + '<div id="od-boite"></div>'
    + '<div class="od-h" id="od-h-dem" style="display:none">Demandés au patient, en attente</div>'
    + '<div id="od-dem" style="display:none"></div>'
    + '<div class="od-h" id="od-h-classes" style="display:none">Rattachées à un dossier</div>'
    + '<div id="od-classes" style="display:none"></div>'
    + '<div class="od-h od-arch-h" id="od-h-arch" style="display:none">'
    +   '<button type="button" class="od-arch-b" id="od-arch-b" onclick="odArchBascule()">Archives</button>'
    +   '<span id="od-arch-z" style="display:none"><input id="od-arch-q" placeholder="Chercher un nom…" autocomplete="off" oninput="odRender()"></span>'
    + '</div>'
    + '<div class="od-vide-s" id="od-arch-aide" style="display:none;margin:-2px 0 8px">Non rattachés : effacés une semaine après leur traitement. Rattachés : conservés avec leur dossier.</div>'
    + '<div id="od-arch" style="display:none"></div>'
    + '</div>';

  const OD_MODALES =
    '<div class="od-ov" id="od-ov-vue">'
    + '<div class="od-v-tete">'
    +   '<span class="od-v-t">Document déposé</span>'
    +   '<span class="od-v-etat" id="od-v-etat"></span>'
    +   '<span class="od-v-sp"></span>'
    +   '<button class="od-b" onclick="odFermerVue()">Fermer</button>'
    + '</div>'
    + '<div class="od-v-bar">'
    +   '<button class="od-b" onclick="odPivoter(-1)" title="Pivoter à gauche">⟲</button>'
    +   '<button class="od-b" onclick="odPivoter(1)" title="Pivoter à droite">⟳</button>'
    +   '<button class="od-b" id="od-v-defaire" onclick="odDefaire()" style="display:none">Annuler le dernier coin</button>'
    +   '<button class="od-b" id="od-v-reprendre" onclick="odRecommencer()" style="display:none">Repartir de l’original</button>'
    +   '<button class="od-b pri" id="od-v-recadrer" onclick="odRecadrer()" style="display:none">Recadrer</button>'
    +   '<button class="od-b" id="od-v-garder" onclick="odEnregistrerRecadrage()" title="Remplace la pi\u00e8ce dans le d\u00e9p\u00f4t par l\u2019image ci-dessus">Remplacer dans le d\u00e9p\u00f4t</button>'
    +   '<button class="od-b" onclick="odTelecharger()">Télécharger</button>'
    +   '<button class="od-b pri" id="od-v-copier" onclick="odCopier()">Copier l’image</button>'
    + '</div>'
    + '<div class="od-v-zone" id="od-v-zone"><div class="od-v-pile">'
    +   '<canvas id="od-v-canvas"></canvas><canvas id="od-v-repere"></canvas></div></div>'
    + '<div class="od-v-aide" id="od-v-aide"></div>'
    + '</div>'

    + '<div class="overlay" id="od-ov-imp">'
    + '<div class="mbox" style="max-width:520px">'
    +   '<div class="mbox-h"><b>Importer un document</b>'
    +     '<button class="x" onclick="odFermerImporter()">✕</button></div>'
    +   '<div class="mbox-b">'
    +     '<p style="font-size:.82rem;color:var(--gray-500);margin:0 0 14px;line-height:1.55">'
    +       'Pour un document re\u00e7u par mail ou d\u00e9j\u00e0 pr\u00e9sent sur ce poste. Il rejoint la bo\u00eete '
    +       'et passe par le m\u00eame outil de redressement.</p>'
    +     '<div style="display:flex;gap:10px">'
    +       '<label style="flex:1;font-size:.78rem;font-weight:600;color:var(--gray-500)">Nom'
    +         '<input class="inp" id="od-i-nom" autocomplete="off"></label>'
    +       '<label style="flex:1;font-size:.78rem;font-weight:600;color:var(--gray-500)">Pr\u00e9nom'
    +         '<input class="inp" id="od-i-prenom" autocomplete="off"></label>'
    +     '</div>'
    +     '<label class="od-i-choisir">\uD83D\uDCCE Choisir le ou les fichiers'
    +       '<input type="file" id="od-i-f" accept="image/*,application/pdf" multiple onchange="odImpChoisir(this)">'
    +     '</label>'
    +     '<div id="od-i-liste"></div>'
    +     '<div style="display:flex;gap:10px;margin-top:16px">'
    +       '<button class="btn bp" id="od-i-ok" onclick="odImporter()">Importer</button>'
    +       '<button class="btn bs" onclick="odFermerImporter()">Annuler</button>'
    +     '</div>'
    +   '</div>'
    + '</div></div>'

    + '<div class="overlay" id="od-ov-liv">'
    + '<div class="mbox" style="max-width:520px">'
    +   '<div class="mbox-h"><b>Ordonnance \u00e0 r\u00e9cup\u00e9rer</b>'
    +     '<button class="x" onclick="odFermerLivraison()">✕</button></div>'
    +   '<div class="mbox-b">'
    +     '<div class="od-l-qui" id="od-l-qui"></div>'
    +     '<div class="od-l-ou" id="od-l-ou"></div>'
    +     '<label class="od-l-btn" id="od-l-plus-w">'
    +       '<span id="od-l-plus">Photographier l\u2019ordonnance</span>'
    +       '<input type="file" id="od-l-f" accept="image/*" capture="environment" onchange="odLivPhoto(this)">'
    +     '</label>'
    +     '<div class="od-l-liste" id="od-l-liste"></div>'
    +     '<button class="btn bp" id="od-l-ok" onclick="odLivEnregistrer()" style="display:none;width:100%;margin-top:14px;justify-content:center"></button>'
    +     '<button class="btn bs" onclick="odFermerLivraison()" style="width:100%;margin-top:8px;justify-content:center">Plus tard</button>'
    +     '<div style="font-size:.76rem;color:var(--gray-500);margin-top:12px;line-height:1.5">'
    +       'L\u2019ordonnance rejoint la bo\u00eete de r\u00e9ception, et un dossier '
    +       '<b>\u00ab \u20AC \u00c0 facturer \u00bb</b> s\u2019ouvre dans les renouvellements.</div>'
    +   '</div>'
    + '</div></div>'

    + '<div class="overlay" id="od-ov-dem">'
    + '<div class="mbox" style="max-width:560px">'
    +   '<div class="mbox-h"><b>Demander un document</b>'
    +     '<button class="x" onclick="odFermerDemander()">✕</button></div>'
    +   '<div class="mbox-b">'
    +     '<div class="od-d-lbl">Ce qu’on demande</div>'
    +     '<div class="od-seg" id="od-d-motifs"></div>'
    +     '<div class="od-d-lbl" style="margin-top:16px">À qui</div>'
    // Le champ et sa liste dans un même bloc qui ne contient qu'eux : c'est la
    // condition du clavier (kb-module). Sans lui, les champs masqués de la
    // création de fiche, voisins, faisaient refuser la liste aux flèches.
    +     '<div class="od-d-zone">'
    +     '<div class="od-d-ch">'
    +       '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor"'
    +         ' stroke-width="1.9" stroke-linecap="round"><circle cx="11" cy="11" r="6.5"/>'
    +         '<path d="M16 16l4 4"/></svg>'
    +       '<input id="od-d-q" placeholder="Nom du patient…" oninput="odRendDemander()"'
    +         ' autocomplete="off" spellcheck="false">'
    +     '</div>'
    +     '<div class="od-r-liste kb-liste" id="od-d-liste"></div>'
    +     '</div>'
    // LA CREATION VIT HORS DE LA LISTE, et c'est volontaire : `odRendDemander`
    // reconstruit `#od-d-liste` a chaque frappe dans la recherche. Un formulaire
    // place dedans perdrait ce qu'on vient d'y taper (piege n°9).
    +     '<div class="od-neuf" id="od-d-neuf" style="display:none">'
    +       '<div class="od-d-lbl">Nouvelle fiche patient</div>'
    +       '<div class="od-neuf-g">'
    +         '<input id="od-n-nom" placeholder="NOM" autocomplete="off" spellcheck="false">'
    +         '<input id="od-n-prenom" placeholder="Prénom" autocomplete="off" spellcheck="false">'
    +         '<input id="od-n-tel" placeholder="Mobile — 06 12 34 56 78" inputmode="tel" autocomplete="off">'
    +         '<input id="od-n-dob" type="text" inputmode="numeric" maxlength="10" placeholder="Date de naissance — JJ/MM/AAAA" oninput="dobMasque(this)">'
    +       '</div>'
    +       '<div class="od-neuf-e" id="od-n-err"></div>'
    +       '<div class="od-neuf-b">'
    +         '<button class="btn bp" onclick="odCreerEtDemander()">Créer la fiche et envoyer la demande</button>'
    +         '<button class="btn bs" onclick="odAnnulerNeuf()">Annuler</button>'
    +       '</div>'
    +       '<div class="od-d-pied">Le <b>mobile est obligatoire</b> : c’est par SMS que part la '
    +         'demande, et la <b>date de naissance</b> distingue deux '
    +         'homonymes — aujourd’hui ou dans six mois.</div>'
    +     '</div>'
    +     '<div class="od-d-pied" id="od-d-pied">'
    +       'Le lien envoyé est <b>nominatif</b> : ce que le patient enverra arrivera à son nom et '
    +       'déjà rattaché à son dossier. Il reste valable sept jours. '
    +       'Seuls les dossiers portant un mobile apparaissent ici.</div>'
    +   '</div>'
    + '</div></div>'

    + '<div class="overlay" id="od-ov-ratt">'
    + '<div class="mbox" style="max-width:520px">'
    +   '<div class="mbox-h"><b>Rattacher à un dossier</b>'
    +     '<button class="x" onclick="odFermerRattacher()">✕</button></div>'
    +   '<div class="mbox-b">'
    +     '<input class="inp" id="od-r-q" placeholder="Nom du patient…" oninput="odRendRattacher()" autocomplete="off">'
    +     '<div class="od-r-liste kb-liste" id="od-r-liste"></div>'
    +     '<div style="font-size:.78rem;color:var(--gray-500);margin-top:10px">'
    +       'Un document rattaché à un dossier est <b>conservé</b> et suit la rétention de ce dossier. '
    +       'Sans rattachement, il est effacé sept jours après son arrivée.</div>'
    +   '</div>'
    + '</div></div>';

  function odInject() {
    if (document.getElementById('od-css')) return;
    const st = document.createElement('style');
    st.id = 'od-css'; st.textContent = OD_CSS;
    document.head.appendChild(st);

    const navRef = document.querySelector('.sb-item[data-sec="renouvellement"]')
      || document.querySelector('.sb-item[data-sec="preparations"]')
      || document.querySelector('.sb-item[data-sec="livraisons"]');
    if (navRef && !document.querySelector('.sb-item[data-sec="depots"]')) {
      const b = document.createElement('button');
      b.className = 'sb-item';
      b.setAttribute('data-sec', 'depots');
      b.setAttribute('onclick', "showSec('depots',this)");
      b.innerHTML = '<svg class="ico sb-ico"><use href="#ic-boite-reception"></use></svg>'
        + '<span class="sb-label">Boîte de réception</span>';
      navRef.insertAdjacentElement('afterend', b);
    }

    const secRef = document.getElementById('sec-livraisons');
    if (secRef && !document.getElementById('sec-depots')) {
      const sec = document.createElement('section');
      sec.id = 'sec-depots'; sec.className = 'sec';
      sec.innerHTML = OD_SECTION;
      secRef.parentNode.appendChild(sec);
      const m = document.createElement('div');
      m.innerHTML = OD_MODALES;
      while (m.firstChild) document.body.appendChild(m.firstChild);
      odBrancherCadre();
      window.odRender();
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', odInject);
  else odInject();
})();
