// Bandeau de l'espace bêta. Servi UNIQUEMENT quand PILOT_ENV=beta (voir
// beta.js) : la prod ne le connaît pas. Il ne touche à aucune collection et
// ne passe par aucun rendu de l'application — il vit à côté, en position
// fixe, pour ne rien déplacer dans les écrans qu'on est justement en train
// d'essayer.
(function () {
  if (window.__betaBandeau) return;
  window.__betaBandeau = true;

  var css = document.createElement('style');
  css.textContent =
    '#beta-cadre{position:fixed;inset:0;border:4px solid #f59e0b;pointer-events:none;z-index:2147483646}' +
    '#beta-pastille{position:fixed;left:12px;bottom:12px;z-index:2147483647;max-width:calc(100vw - 24px);' +
    'background:#f59e0b;color:#1f2937;font:600 13px/1.35 system-ui,sans-serif;border-radius:10px;' +
    'box-shadow:0 2px 10px rgba(0,0,0,.25);padding:6px 12px;cursor:pointer}' +
    '#beta-pastille strong{letter-spacing:.08em}' +
    '#beta-pastille .beta-detail{display:none;margin-top:6px;font-weight:400;max-width:340px}' +
    '#beta-pastille.ouvert .beta-detail{display:block}' +
    '#beta-pastille button{margin-top:8px;background:#1f2937;color:#fff;border:0;border-radius:6px;' +
    'padding:5px 12px;font:600 13px system-ui,sans-serif;cursor:pointer}' +
    '#beta-pastille button[disabled]{opacity:.6;cursor:wait}';
  document.head.appendChild(css);

  var cadre = document.createElement('div');
  cadre.id = 'beta-cadre';
  var p = document.createElement('div');
  p.id = 'beta-pastille';
  p.setAttribute('role', 'note');
  p.title = 'Espace bêta — cliquer pour le détail';
  p.innerHTML = '<strong>BÊTA</strong> <span class="beta-court">espace d’essai</span>' +
    '<div class="beta-detail"></div>';
  document.body.appendChild(cadre);
  document.body.appendChild(p);

  var detail = p.querySelector('.beta-detail');
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]; }); }

  function remplir(e) {
    var quand = e.derniereCopie && e.derniereCopie.le
      ? new Date(e.derniereCopie.le).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })
      : null;
    var r = e.retenus || {};
    detail.innerHTML =
      '<div>Ce que vous faites ici ne touche pas la prod.</div>' +
      '<div>' + (quand ? 'Données recopiées de la prod le ' + esc(quand) + '.' : 'Pas encore de copie de la prod.') + '</div>' +
      '<div>Aucun SMS, mail ni paiement ne part. Depuis le démarrage, ' +
      (r.sms || 0) + ' SMS et ' + (r.mail || 0) + ' mail(s) ont été retenus.</div>' +
      '<div>Les ordonnances scannées et les photos ne sont pas recopiées.</div>' +
      (e.peutRecopier ? '<button type="button" class="beta-recopier">Recopier la prod</button>' : '');
  }

  function charger() {
    return fetch('/api/beta', { credentials: 'same-origin' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (e) { if (e) remplir(e); })
      .catch(function () {});
  }

  p.addEventListener('click', function (ev) {
    var b = ev.target.closest && ev.target.closest('.beta-recopier');
    if (!b) {
      p.classList.toggle('ouvert');
      if (p.classList.contains('ouvert')) charger();
      return;
    }
    ev.stopPropagation();
    if (!confirm('Remplacer toutes les données de la bêta par celles de la prod ?\n\n' +
      'Ce qui a été saisi en bêta sera perdu. La prod n’est pas touchée.\n\n' +
      'Fermez les autres onglets de la bêta avant : ils renverraient leurs anciennes données.')) return;
    b.disabled = true;
    b.textContent = 'Recopie en cours…';
    fetch('/api/beta/recopier', { method: 'POST', credentials: 'same-origin' })
      .then(function (r) { return r.json(); })
      .then(function (r) {
        if (!r.ok) throw new Error(r.error || 'échec');
        // Les collections en mémoire sont celles d'avant la recopie : un
        // enregistrement les renverrait. On recharge sans enregistrer.
        location.reload();
      })
      .catch(function (e) {
        alert('Recopie impossible : ' + e.message);
        b.disabled = false;
        b.textContent = 'Recopier la prod';
      });
  });
})();
