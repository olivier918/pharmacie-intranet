// ─────────────────────────────────────────────────────────────
// Portail d'authentification côté serveur — Pharmacie du Centre
// Ferme le trou « API ouverte » : sans session valide, /api/* renvoie 401
// et toute page renvoie l'écran de connexion. N'AFFECTE PAS index.html.
//
// Activation par variables d'environnement (déploiement sûr) :
//   GATE_PASSWORD   : mot de passe commun du portail. NON défini => portail DÉSACTIVÉ
//                     (comportement identique à aujourd'hui, aucun risque de blocage).
//   SESSION_SECRET  : secret de signature des cookies (sinon généré au démarrage
//                     => déconnexion à chaque redéploiement ; à définir en prod).
//   AUTH_DISABLED   : 'true' pour forcer la désactivation (soupape de secours).
// La 2e sécurité (PIN individuel dans l'appli) reste inchangée par-dessus.
// ─────────────────────────────────────────────────────────────
const crypto = require('crypto');

const GATE_PASSWORD = process.env.GATE_PASSWORD || '';
const AUTH_DISABLED = process.env.AUTH_DISABLED === 'true' || !GATE_PASSWORD;
const SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const COOKIE = 'phc_session';
const MAX_AGE_MS = 12 * 60 * 60 * 1000; // 12 h
const SECURE = process.env.NODE_ENV === 'production' || !!process.env.DATABASE_URL;

// Chemins joignables sans session. /api/paiement/webhook est appelé par Stripe,
// qui n'a évidemment pas de cookie : cette route est authentifiée autrement, par
// la signature cryptographique de chaque requête (voir paiement.js). Elle est de
// toute façon déclarée avant ce portail dans server.js ; on l'inscrit ici aussi
// pour que la règle reste vraie si l'ordre des middlewares changeait un jour.
// Les fichiers d'identite visuelle sont joignables sans session : sans eux la page
// d'acces s'affiche sans logo ni favicon. Ils ne revelent rien d'autre que la marque.
const MARQUE = ['/favicon.ico', '/icon-192.png', '/icon-512.png', '/icon-maskable-512.png',
  '/apple-touch-icon.png', '/manifest.webmanifest', '/pilot-mark.png', '/pilot-lockup.png'];
const ALLOW = new Set(['/api/login', '/api/logout', '/api/health', '/api/version', '/login', '/api/paiement/webhook'].concat(MARQUE));

// Préfixes joignables sans session : la page de confirmation envoyée au PATIENT
// par SMS. Le patient n'a évidemment pas de compte ; l'accès est protégé par le
// jeton aléatoire contenu dans le lien, qui ne donne accès qu'à SA demande et à
// rien d'autre (voir /api/renouv/:token dans server.js).
const ALLOW_PREFIXES = ['/r/', '/api/renouv/'];

function b64url(buf) { return Buffer.from(buf).toString('base64url'); }

function sign(payloadObj) {
  const payload = b64url(JSON.stringify(payloadObj));
  const mac = crypto.createHmac('sha256', SECRET).update(payload).digest('base64url');
  return payload + '.' + mac;
}

function verify(token) {
  if (!token || token.indexOf('.') < 0) return null;
  const [payload, mac] = token.split('.');
  const expected = crypto.createHmac('sha256', SECRET).update(payload).digest('base64url');
  const a = Buffer.from(mac), b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  let obj;
  try { obj = JSON.parse(Buffer.from(payload, 'base64url').toString()); } catch (e) { return null; }
  if (!obj || !obj.exp || Date.now() > obj.exp) return null;
  return obj;
}

function parseCookies(req) {
  const out = {};
  (req.headers.cookie || '').split(';').forEach((p) => {
    const i = p.indexOf('=');
    if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
  });
  return out;
}

function isAuthed(req) {
  if (AUTH_DISABLED) return true;
  return !!verify(parseCookies(req)[COOKIE]);
}

// Comparaison de mots de passe à temps constant (longueurs différentes tolérées)
function samePassword(input, expected) {
  const a = crypto.createHash('sha256').update(String(input)).digest();
  const b = crypto.createHash('sha256').update(String(expected)).digest();
  return crypto.timingSafeEqual(a, b);
}

function setCookie(res, debut, ajouter) {
  const maintenant = Date.now();
  const token = sign({ exp: maintenant + MAX_AGE_MS, debut: debut || maintenant });
  const parts = [`${COOKIE}=${token}`, 'HttpOnly', 'Path=/', 'SameSite=Lax', `Max-Age=${Math.floor(MAX_AGE_MS / 1000)}`];
  if (SECURE) parts.push('Secure');
  if (ajouter && typeof res.append === 'function') res.append('Set-Cookie', parts.join('; '));
  else res.setHeader('Set-Cookie', parts.join('; '));
}

// ── LE COOKIE D'ACCÈS GLISSE TANT QUE LE POSTE SERT ─────────────────────────
// Il durait douze heures à partir de la saisie du mot de passe commun, sans
// jamais se prolonger. Tapé à 7 h, il expirait à 19 h, en pleine journée :
// chaque enregistrement répondait « session expirée », et seul un
// rechargement faisait réapparaître l'écran d'accès. On le renouvelle donc à
// l'usage dès qu'il lui reste moins de six heures.
//
// Avec une borne : au-delà de sept jours depuis la saisie du mot de passe, on
// ne prolonge plus — le mot de passe commun se retape une fois par semaine,
// et un cookie volé ne vit pas indéfiniment.
const GLISSE_SOUS_MS = 6 * 60 * 60 * 1000;
const PLAFOND_MS = 7 * 24 * 60 * 60 * 1000;
function aRenouveler(obj, maintenant) {
  if (!obj || !obj.exp) return false;
  const t = maintenant || Date.now();
  // Un cookie d'avant cette règle n'a pas de `debut` : il est né douze heures
  // avant son échéance.
  const debut = obj.debut || (obj.exp - MAX_AGE_MS);
  return (obj.exp - t) < GLISSE_SOUS_MS && (t - debut) < PLAFOND_MS;
}

function clearCookie(res) {
  const parts = [`${COOKIE}=`, 'HttpOnly', 'Path=/', 'Max-Age=0'];
  if (SECURE) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

const LOGIN_HTML = `<!doctype html><html lang="fr"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>PILOT — Accès officine</title>
<link rel="icon" href="/favicon.ico" sizes="any">
<link rel="icon" type="image/png" sizes="192x192" href="/icon-192.png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="manifest" href="/manifest.webmanifest">
<meta name="theme-color" content="#1D5C3A">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="apple-mobile-web-app-title" content="PILOT">
<style>
  *{box-sizing:border-box} body{margin:0;font-family:'Segoe UI',system-ui,Arial,sans-serif;
    background:linear-gradient(135deg,#1D5C3A,#0f3d25);min-height:100vh;display:flex;align-items:center;justify-content:center}
  .card{background:#fff;border-radius:16px;padding:34px 30px;width:min(92vw,360px);box-shadow:0 18px 50px rgba(0,0,0,.25);text-align:center}
  h1{font-size:18px;color:#1D5C3A;margin:0 0 4px} p{color:#666;font-size:13px;margin:0 0 20px}
  input{width:100%;padding:12px 14px;font-size:15px;border:1px solid #cfe0d6;border-radius:10px;outline:none}
  input:focus{border-color:#1D5C3A}
  button{width:100%;margin-top:14px;padding:12px;font-size:15px;font-weight:600;color:#fff;background:#1D5C3A;border:none;border-radius:10px;cursor:pointer}
  button:disabled{opacity:.6;cursor:default}
  .who{width:100%;padding:10px 14px;font-size:14px;border:1px solid #e2ebe6;border-radius:10px;
    background:#f4f7f5;color:#6b7a72;margin-bottom:10px;cursor:default;text-align:center}
  .who:focus{outline:none}
  .err{color:#c62828;font-size:13px;margin-top:12px;min-height:18px}
</style></head><body>
<form class="card" id="f" name="portail-officine" method="post" action="/api/login">
  <h1>PILOT</h1>
  <p>Accès officine — poste partagé</p>
  <!-- Champ « compte » en lecture seule. Sans identifiant, Chrome enregistrait ce
       mot de passe sous un utilisateur vide, sur le meme domaine que l'ecran de
       connexion de l'appli : les deux entrees se melangeaient. Un identifiant fixe
       et distinct donne deux entrees separees dans le gestionnaire de mots de passe. -->
  <input class="who" type="text" id="u" name="username" value="acces-officine"
         autocomplete="username" readonly tabindex="-1" aria-label="Compte">
  <input type="password" id="pw" name="password" placeholder="Mot de passe d'accès" autocomplete="current-password" autofocus>
  <button type="submit" id="b">Entrer</button>
  <div class="err" id="e"></div>
</form>
<script>
  const f=document.getElementById('f'),pw=document.getElementById('pw'),b=document.getElementById('b'),e=document.getElementById('e');
  f.addEventListener('submit',async(ev)=>{ev.preventDefault();e.textContent='';b.disabled=true;b.textContent='…';
    try{const r=await fetch('/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({password:pw.value})});
      if(r.ok){location.replace('/');return;}
      e.textContent='Mot de passe incorrect.';}catch(err){e.textContent='Erreur de connexion.';}
    b.disabled=false;b.textContent='Entrer';pw.select();
  });
</script></body></html>`;

// Enregistre les routes de connexion (AVANT le portail pour rester joignables)
function install(app) {
  app.post('/api/login', (req, res) => {
    if (AUTH_DISABLED) return res.json({ ok: true, disabled: true });
    const pw = (req.body && req.body.password) || '';
    if (pw && samePassword(pw, GATE_PASSWORD)) { setCookie(res); return res.json({ ok: true }); }
    return res.status(401).json({ ok: false, error: 'invalid_password' });
  });
  app.post('/api/logout', (req, res) => { clearCookie(res); res.json({ ok: true }); });
}

// Middleware portail : à placer AVANT express.static et les routes /api de données
// Jeton d'appareil : un poste dedie (Raspberry du comptoir) n'a ni clavier ni
// session. Il presente un jeton dans l'en-tete Authorization — pas dans l'URL,
// qui finirait dans les journaux des serveurs et des proxys. Ce jeton n'ouvre
// QUE le flux de la sonnette : il ne donne acces ni aux donnees, ni aux envois.
const SONNETTE_TOKEN = (process.env.SONNETTE_TOKEN || '').trim();
function appareilSonnette(req) {
  if (!SONNETTE_TOKEN) return false;
  if (req.path !== '/api/sonnette/stream') return false;
  const h = String(req.headers.authorization || '');
  if (h.slice(0, 7) !== 'Bearer ') return false;
  const a = Buffer.from(h.slice(7)), b = Buffer.from(SONNETTE_TOKEN);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function gate(req, res, next) {
  if (AUTH_DISABLED) return next();
  if (ALLOW.has(req.path)) return next();
  if (appareilSonnette(req)) return next();
  if (ALLOW_PREFIXES.some(p => req.path.startsWith(p))) return next();
  const jeton = verify(parseCookies(req)[COOKIE]);
  if (jeton) {
    if (aRenouveler(jeton)) setCookie(res, jeton.debut || (jeton.exp - MAX_AGE_MS), true);
    return next();
  }
  if (req.path.startsWith('/api/')) return res.status(401).json({ ok: false, error: 'auth_required' });
  return res.status(200).type('html').send(LOGIN_HTML);
}

module.exports = { install, gate, AUTH_DISABLED, SONNETTE_TOKEN: !!SONNETTE_TOKEN,
  aRenouveler, GLISSE_SOUS_MS, PLAFOND_MS };
