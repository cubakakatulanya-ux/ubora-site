/* ==========================================================================
   UBORA — Routage à l'entrée du site (Cloudflare Worker)
   Une seule adresse par page, pour les visiteurs comme pour les moteurs :
   - http:// et www. renvoient (301) vers https://uborardc.com ;
   - chaque sous-domaine de pôle affiche la page de son pôle à sa racine
     (avec.uborardc.com affiche /avec, dont l'adresse canonique est
     https://uborardc.com/avec) ; ses autres pages renvoient vers uborardc.com ;
   - bp.uborardc.com affiche le générateur de business plan ;
   - hub.uborardc.com est servi par un autre Worker (Ubora Incubation) : il ne passe plus ici ;
   - une adresse inconnue reçoit une vraie erreur 404 (fichier 404.html).
   Les en-têtes de sécurité sont posés ici, sur toutes les réponses.
   ========================================================================== */
const APEX = "uborardc.com";
const POLES = { ong: "/ong", avec: "/avec", pme: "/pme", coop: "/cooperatives", fin: "/financement", market: "/marche", vert: "/vert" };
const ANCIENNES = {
  "/solutions/ubora-avec": "/avec", "/solutions/akiba": "/outils/akiba", "/solutions/ubora-pme": "/pme", "/solutions/ubora-coop": "/cooperatives",
  "/solutions/ubora-fin": "/financement", "/solutions/ubora-market": "/marche", "/solutions/ubora-hub": "/outils/hub", "/solutions/uborahub": "/outils/hub",
  "/services": "/approche#bailleurs", "/diagnostic": "/contact",
  "/rediger": "https://admin.uborardc.com/", "/admin": "https://admin.uborardc.com/", "/hub": "/outils/hub",
  /* pages fusionnées le 18 novembre 2026 */
  "/soutenir": "/a-propos#soutenir", "/formations": "/academie#sessions",
  /* nouvelle organisation du 19 novembre 2026 */
  "/carrieres": "/equipe#carrieres", "/poles": "/solutions", "/outils": "/solutions", "/conseil": "/approche#bailleurs"
};
const FICHIER = /\.[a-z0-9]{2,5}$/i;
const VIDEO = /\.(mp4|webm)$/i;

const CSP_SITE = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob: https://uoshpvqdszygezkuhhco.supabase.co; connect-src 'self' https://uoshpvqdszygezkuhhco.supabase.co wss://uoshpvqdszygezkuhhco.supabase.co; frame-src 'none'; manifest-src 'self'; media-src 'self'; object-src 'none'; worker-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; upgrade-insecure-requests";
const CSP_PUBLIC = CSP_SITE.replace(/connect-src [^;]*;/, "connect-src 'self';");
const CSP_GENERATEUR = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; img-src 'self' data: blob:; connect-src 'self' https://hub.uborardc.com; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";
const ENTETES = {
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "accelerometer=(), browsing-topics=(), camera=(), display-capture=(), geolocation=(), gyroscope=(), hid=(), magnetometer=(), microphone=(), payment=(), serial=(), usb=()",
  "Cross-Origin-Opener-Policy": "same-origin",
  /* les fichiers du site ne peuvent être chargés que par uborardc.com et ses sous-domaines */
  "Cross-Origin-Resource-Policy": "same-site",
  "X-Permitted-Cross-Domain-Policies": "none"
};

/* essai du 30 novembre 2026 : une seule page, avant de généraliser */
const SANS_SCRIPT_TIERS = chemin => chemin === "/conditions";

const renvoi = (adresse, code = 301) => Response.redirect(adresse, code);

/* Compteur de visites : le site signale chaque page vue à /_v, le Worker ajoute le pays et le type
   d'appareil, puis l'inscrit dans la base (table site_visites, lue dans l'espace équipe).
   Ni cookie, ni adresse IP, ni identifiant de visiteur ne sont enregistrés. */
const BASE = "https://uoshpvqdszygezkuhhco.supabase.co";
const CLE_PUBLIQUE = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVvc2hwdnFkc3p5Z2V6a3VoaGNvIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTAyNjYwNzQsImV4cCI6MjEwNTg0MjA3NH0.mMV8Z2dl981BGl0o_CLSAsxPsO3QzQlAAWWwT4YVVW4";
const ROBOT = /bot|crawl|spider|slurp|preview|monitor|headless|lighthouse|curl|wget|python|scrapy|facebookexternalhit|whatsapp|telegram/i;
const duSite = h => h === APEX || h.endsWith("." + APEX);

async function visite(request) {
  const agent = request.headers.get("User-Agent") || "";
  let origine = "";
  try { origine = new URL(request.headers.get("Origin") || "").hostname; } catch (e) {}
  if (!duSite(origine) || !agent || ROBOT.test(agent)) return null;
  if (Number(request.headers.get("Content-Length") || 0) > 1000) return null;
  let b;
  try { b = JSON.parse((await request.text()).slice(0, 1000)); } catch (e) { return null; }
  if (!b || typeof b.c !== "string" || !b.c.startsWith("/")) return null;
  let source = null;
  try { const h = new URL(String(b.r || "")).hostname.toLowerCase().replace(/^www\./, ""); if (h && !duSite(h)) source = h.slice(0, 100); } catch (e) {}
  const pays = String((request.cf && request.cf.country) || "").toUpperCase();
  return {
    chemin: b.c.split(/[?#]/)[0].slice(0, 200),
    source,
    pays: /^[A-Z]{2}$/.test(pays) ? pays : null,
    appareil: /ipad|tablet|android(?!.*mobile)/i.test(agent) ? "tablette" : /mobi|iphone|android/i.test(agent) ? "mobile" : "ordinateur",
    nouveau: b.n === true
  };
}
const inscrire = ligne => fetch(BASE + "/rest/v1/site_visites", {
  method: "POST",
  headers: { apikey: CLE_PUBLIQUE, Authorization: "Bearer " + CLE_PUBLIQUE, "Content-Type": "application/json", Prefer: "return=minimal" },
  body: JSON.stringify(ligne)
}).catch(() => {});

/* ==========================================================================
   API du site (22 novembre 2026) : tout ce qui écrit dans la base passe par ici.
   La clé publique Supabase reste dans le Worker ; les limites sont appliquées par
   adresse IP (empreinte salée, jamais conservée en clair, effacée au bout de 15 minutes au plus).
   ========================================================================== */
const MO = 1024 * 1024;
const LIMITES = {
  connexion: { essais: 5, fenetre: 60, blocage: 900 },          /* 5 essais par minute, puis 15 minutes de blocage */
  message: { essais: 5, fenetre: 600 }, abonnement: { essais: 5, fenetre: 600 }, question: { essais: 30, fenetre: 600 }
};
const TABLES = { message: "site_messages", abonnement: "site_abonnes", question: "site_questions" };
const CHAMPS = { message: ["nom", "organisation", "telephone", "email", "besoin", "message"], abonnement: ["email"], question: ["question", "repondu", "page"] };
const json = (o, status = 200, extra = {}) => new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex", ...ENTETES, ...extra } });
async function empreinteIP(request) {
  const ip = request.headers.get("CF-Connecting-IP") || request.headers.get("X-Forwarded-For") || "inconnue";
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("ubora-limites-2026|" + ip));
  return [...new Uint8Array(d)].slice(0, 16).map(b => b.toString(16).padStart(2, "0")).join("");
}
/* compteurs et blocages dans le cache de Cloudflare (par centre de données), avec une durée de vie */
const cleCache = (sorte, nom, ip) => `https://${APEX}/__${sorte}/${nom}/${ip}`;
async function compter(nom, ip, fenetre) {
  const c = caches.default, url = cleCache("limites", nom, ip);
  const r = await c.match(url); const n = (r ? parseInt(await r.text(), 10) || 0 : 0) + 1;
  await c.put(url, new Response(String(n), { headers: { "Cache-Control": `public, max-age=${fenetre}` } }));
  return n;
}
const estBloque = async (nom, ip) => !!(await caches.default.match(cleCache("blocage", nom, ip)));
const bloquer = (nom, ip, duree) => caches.default.put(cleCache("blocage", nom, ip), new Response("1", { headers: { "Cache-Control": `public, max-age=${duree}` } }));
async function lireJSON(request, max) {
  if (Number(request.headers.get("Content-Length") || 0) > max) return null;
  try { const t = await request.text(); return t.length > max ? null : JSON.parse(t); } catch (e) { return null; }
}
/* vrai type d'une image, d'après ses premiers octets (la déclaration du navigateur ne compte pas) */
function typeImage(o) {
  if (o.length >= 3 && o[0] === 0xFF && o[1] === 0xD8 && o[2] === 0xFF) return ["image/jpeg", "jpg"];
  if (o.length >= 8 && [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A].every((b, i) => o[i] === b)) return ["image/png", "png"];
  if (o.length >= 12 && String.fromCharCode(...o.slice(0, 4)) === "RIFF" && String.fromCharCode(...o.slice(8, 12)) === "WEBP") return ["image/webp", "webp"];
  return null;
}
async function api(request, chemin, sd) {
  const nom = chemin.slice(5);
  let origine = ""; try { origine = new URL(request.headers.get("Origin") || "").hostname; } catch (e) {}
  if (nom === "config") {
    /* la clé publique n'est remise qu'à l'espace équipe, qui en a besoin pour sa session */
    if (request.method !== "GET" || sd !== "admin") return json({ erreur: "Introuvable." }, 404);
    return json({ url: BASE, cle: CLE_PUBLIQUE });
  }
  if (nom === "contenu") {
    if (request.method !== "GET") return json({ erreur: "Méthode non autorisée." }, 405, { Allow: "GET" });
    const h = { apikey: CLE_PUBLIQUE, Authorization: "Bearer " + CLE_PUBLIQUE };
    const lu = await Promise.all([["actualites", "date.desc"], ["formations", "date.asc"], ["offres", "publie_le.desc"], ["equipe", "ordre.asc,nom.asc"], ["realisations", "ordre.asc,created_at.desc"]]
      .map(([t, o]) => fetch(`${BASE}/rest/v1/site_${t}?select=*&publie=eq.true&order=${o}`, { headers: h }).then(r => r.ok ? r.json() : null).catch(() => null)));
    const [actualites, formations, offres, equipe, realisations] = lu;
    return json({ actualites, formations, offres, equipe, realisations }, 200, { "Cache-Control": "public, max-age=60" });
  }
  if (request.method !== "POST") return json({ erreur: "Méthode non autorisée." }, 405, { Allow: "POST" });
  if (!duSite(origine)) return json({ erreur: "Origine refusée." }, 403);
  const ip = await empreinteIP(request);

  if (nom === "connexion") {
    const L = LIMITES.connexion;
    if (await estBloque("connexion", ip)) return json({ erreur: "Trop de tentatives de connexion. Réessayez dans 15 minutes.", bloque: true }, 429, { "Retry-After": String(L.blocage) });
    if (await compter("connexion", ip, L.fenetre) > L.essais) {
      await bloquer("connexion", ip, L.blocage);
      return json({ erreur: "Trop de tentatives de connexion. Réessayez dans 15 minutes.", bloque: true }, 429, { "Retry-After": String(L.blocage) });
    }
    const b = await lireJSON(request, 2048);
    if (!b || typeof b.email !== "string" || typeof b.password !== "string" || b.email.length > 160 || b.password.length > 200) return json({ erreur: "Adresse e-mail ou mot de passe incorrect." }, 400);
    const r = await fetch(`${BASE}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: CLE_PUBLIQUE, "Content-Type": "application/json" }, body: JSON.stringify({ email: b.email.trim(), password: b.password }) });
    if (r.status === 429) return json({ erreur: "Trop de tentatives de connexion. Réessayez dans quelques minutes.", bloque: true }, 429);
    const d = await r.json().catch(() => ({}));
    /* même réponse pour une adresse inconnue et un mauvais mot de passe : rien ne révèle qui a un compte */
    if (!r.ok || !d.access_token) return json({ erreur: "Adresse e-mail ou mot de passe incorrect." }, 401);
    return json({ ok: true, session: { access_token: d.access_token, refresh_token: d.refresh_token, expires_in: d.expires_in, token_type: d.token_type } });
  }

  if (nom === "media") {
    const jeton = request.headers.get("Authorization") || "";
    if (!/^Bearer [A-Za-z0-9._-]{20,}$/.test(jeton)) return json({ erreur: "Connexion requise." }, 401);
    const dossier = new URL(request.url).searchParams.get("dossier") || "divers";
    if (!/^[a-z0-9-]{1,30}$/.test(dossier)) return json({ erreur: "Dossier invalide." }, 400);
    if (Number(request.headers.get("Content-Length") || 0) > 5 * MO) return json({ erreur: "Image trop lourde : 5 Mo au plus." }, 413);
    const octets = new Uint8Array(await request.arrayBuffer());
    if (octets.length > 5 * MO) return json({ erreur: "Image trop lourde : 5 Mo au plus." }, 413);
    const type = typeImage(octets);
    if (!type) return json({ erreur: "Seules les images JPEG, PNG et WebP sont acceptées." }, 415);
    const fichier = `${dossier}/${crypto.randomUUID()}.${type[1]}`;
    const r = await fetch(`${BASE}/storage/v1/object/site-medias/${fichier}`, { method: "POST", headers: { apikey: CLE_PUBLIQUE, Authorization: jeton, "Content-Type": type[0], "Cache-Control": "max-age=31536000", "x-upsert": "false" }, body: octets });
    if (!r.ok) return json({ erreur: r.status === 400 || r.status === 401 || r.status === 403 ? "Envoi refusé : réservé à l'équipe du site." : "L'envoi n'a pas abouti." }, r.status === 400 || r.status === 401 || r.status === 403 ? 403 : 502);
    return json({ ok: true, url: `${BASE}/storage/v1/object/public/site-medias/${fichier}` });
  }

  if (TABLES[nom]) {
    const L = LIMITES[nom];
    if (await compter(nom, ip, L.fenetre) > L.essais) return json({ ok: false, limite: true, erreur: "Trop d'envois depuis cette connexion. Réessayez un peu plus tard." }, 429, { "Retry-After": String(L.fenetre) });
    const b = await lireJSON(request, 8192);
    if (!b || typeof b !== "object") return json({ ok: false, erreur: "Envoi illisible." }, 400);
    const ligne = Object.fromEntries(CHAMPS[nom].filter(k => k in b).map(k => [k, b[k]]));
    const r = await fetch(`${BASE}/rest/v1/${TABLES[nom]}`, { method: "POST", headers: { apikey: CLE_PUBLIQUE, Authorization: "Bearer " + CLE_PUBLIQUE, "Content-Type": "application/json", Prefer: "return=minimal" }, body: JSON.stringify(ligne) });
    if (r.ok) return json({ ok: true }, 201);
    const e = await r.json().catch(() => ({}));
    return json({ ok: false, code: e.code || null, limite: /trop/i.test(e.message || ""), erreur: "L'envoi a été refusé." }, r.status >= 500 ? 502 : 400);
  }
  return json({ erreur: "Introuvable." }, 404);
}

/* Panne imprévue : une page simple, sans aucun détail technique, et un code 503 que les moteurs savent attendre. */
const PANNE = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>Ubora · site momentanément indisponible</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;font:17px/1.6 system-ui,sans-serif;color:#1F2933;background:#fff;padding:24px}main{max-width:520px}h1{font-weight:400;font-size:28px;margin:0 0 12px}a{color:#1E7A46}</style></head>
<body><main><h1>Le site est momentanément indisponible.</h1><p>Réessayez dans quelques minutes. Si c'est urgent, écrivez-nous sur WhatsApp au <a href="https://wa.me/243998275144">+243 998 275 144</a> ou à <a href="mailto:contact@uborardc.com">contact@uborardc.com</a>.</p><p><a href="/">Réessayer</a></p></main></body></html>`;

export default {
  async fetch(request, env, ctx) {
    try { return await servir(request, env, ctx); }
    catch (e) {
      console.error("ubora-site", e && e.message);
      return new Response(PANNE, { status: 503, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Retry-After": "120", ...ENTETES, "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'" } });
    }
  }
};

async function servir(request, env, ctx) {
    const url = new URL(request.url);
    const hote = url.hostname.toLowerCase();
    const chemin = url.pathname;

    /* 1. Une seule origine : https et sans www */
    if (url.protocol === "http:" || hote === "www." + APEX) {
      url.protocol = "https:";
      if (hote === "www." + APEX) url.hostname = APEX;
      return renvoi(url.href);
    }
    const sd = hote.endsWith("." + APEX) ? hote.slice(0, -(APEX.length + 1)) : "";

    /* 1 bis. Compteur de visites */
    if (chemin === "/_v") {
      if (request.method === "POST" && sd !== "admin") {
        const ligne = await visite(request);
        if (ligne) ctx.waitUntil(inscrire(ligne));
      }
      return new Response(null, { status: 204, headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
    }
    /* 1 ter. API du site (connexion, formulaires, photos) */
    if (chemin.startsWith("/api/")) return api(request, chemin, sd);
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Méthode non autorisée", { status: 405, headers: { Allow: "GET, HEAD", "Cache-Control": "no-store", ...ENTETES } });
    }
    const versSite = () => renvoi(`https://${APEX}${chemin}${url.search}`);

    /* 2. Anciennes adresses du site */
    const sansSlash = chemin.replace(/\/+$/, "");
    /* version anglaise : les anciennes adresses mènent aussi à leur équivalent sous /en */
    const enAncienne = /^\/en\//.test(sansSlash) && ANCIENNES[sansSlash.slice(3)];
    if (enAncienne && !enAncienne.startsWith("http")) return renvoi(`https://${APEX}/en${enAncienne}`);
    const ancienne = ANCIENNES[sansSlash];
    /* une ancienne adresse d'offre d'emploi mène à l'offre, dans « Nous rejoindre » */
    const offre = /^\/carrieres\/([^/]+)\/?$/.exec(chemin);
    if (offre) return renvoi(`https://${APEX}/equipe#offre-${offre[1]}`);
    if (ancienne) return renvoi(ancienne.startsWith("http") ? ancienne : `https://${APEX}${ancienne}`);

    /* 3. Sous-domaines */
    let cible = null;
    if (POLES[sd]) {
      if (chemin === "/") cible = POLES[sd];
      else if (!FICHIER.test(chemin)) return versSite();
    } else if (sd === "bp") {
      if (chemin === "/") cible = "/generateur/";
      else if (chemin === "/generateur" || chemin === "/generateur/") return renvoi(`https://bp.${APEX}/`);
      else if (!FICHIER.test(chemin)) return versSite();
    } else if (sd === "admin") {
      if (chemin !== "/" && !FICHIER.test(chemin)) return versSite();
    } else if (!sd && (chemin === "/generateur" || chemin === "/generateur/")) {
      return renvoi(`https://bp.${APEX}/`);
    }

    /* 4. Pas de barre oblique finale (sauf à la racine) */
    if (!cible && chemin.length > 1 && chemin.endsWith("/")) {
      url.pathname = chemin.replace(/\/+$/, "");
      return renvoi(url.href);
    }

    /* 5. Fichiers du site, avec les en-têtes de sécurité */
    const demande = cible ? new Request(new URL(cible, url), request) : request;
    const reponse = await env.ASSETS.fetch(demande);
    let r = new Response(reponse.body, reponse);
    /* Vidéos : les iPhone ne lisent une vidéo que si le serveur sait en envoyer un morceau (en-tête Range).
       Les fichiers du site sont rendus entiers ; on découpe donc ici le morceau demandé. */
    if (VIDEO.test(chemin) && reponse.status === 200) {
      r.headers.set("Accept-Ranges", "bytes");
      const m = /^bytes=(\d*)-(\d*)$/.exec((request.headers.get("Range") || "").trim());
      if (m && (m[1] || m[2])) {
        const tout = await r.arrayBuffer(), n = tout.byteLength;
        const debut = m[1] ? parseInt(m[1], 10) : Math.max(0, n - parseInt(m[2], 10));
        const fin = m[1] && m[2] ? Math.min(parseInt(m[2], 10), n - 1) : n - 1;
        const entetes = new Headers(reponse.headers);
        entetes.set("Accept-Ranges", "bytes");
        if (debut >= n || debut > fin) {
          entetes.set("Content-Range", `bytes */${n}`);
          r = new Response(null, { status: 416, headers: entetes });
        } else {
          entetes.set("Content-Range", `bytes ${debut}-${fin}/${n}`);
          entetes.set("Content-Length", String(fin - debut + 1));
          r = new Response(tout.slice(debut, fin + 1), { status: 206, headers: entetes });
        }
      }
    }
    for (const [cle, valeur] of Object.entries(ENTETES)) r.headers.set(cle, valeur);
    r.headers.set("Content-Security-Policy", sd === "bp" || chemin.startsWith("/generateur") ? CSP_GENERATEUR : sd === "admin" ? CSP_SITE : CSP_PUBLIC);
    if (sd === "admin") r.headers.set("X-Robots-Tag", "noindex, nofollow");
    if (sd === "admin" && !FICHIER.test(chemin)) r.headers.set("Cache-Control", "no-store");
    if (chemin.startsWith("/img/")) r.headers.set("Cache-Control", "public, max-age=2592000");
    /* polices et bibliothèque : leur nom porte leur version, on peut les garder un an */
    else if (reponse.ok && (chemin.startsWith("/polices/") || chemin.startsWith("/lib/"))) r.headers.set("Cache-Control", "public, max-age=31536000, immutable");
    else if (chemin === "/logo.png") r.headers.set("Cache-Control", "public, max-age=604800");
    /* fichiers versionnés (?v=…) : leur adresse change à chaque mise à jour, on peut les garder un an */
    if (reponse.ok && /\.(css|js)$/.test(chemin) && url.searchParams.has("v")) r.headers.set("Cache-Control", "public, max-age=31536000, immutable");
    else if (reponse.ok && (/^\/(favicon|icon-|apple-touch-icon)/.test(chemin) || chemin === "/partage.jpg")) r.headers.set("Cache-Control", "public, max-age=604800");
    /* Pages : « no-transform » interdit à Cloudflare d'y ajouter son script de mesure (Web Analytics). Cet en-tête coupe aussi
       la compression de Cloudflare : le Worker annonce donc lui-même l'encodage, et l'exécution du Worker compresse. */
    if (SANS_SCRIPT_TIERS(chemin) && r.body && (r.headers.get("Content-Type") || "").startsWith("text/html")) {
      r.headers.set("Cache-Control", (r.headers.get("Cache-Control") || "public, max-age=0, must-revalidate") + ", no-transform");
      const accepte = (request.cf && request.cf.clientAcceptEncoding) || request.headers.get("Accept-Encoding") || "";
      const encodage = accepte.includes("br") ? "br" : accepte.includes("gzip") ? "gzip" : "";
      r.headers.append("Vary", "Accept-Encoding");
      if (encodage && request.method === "GET") {
        const h = new Headers(r.headers);
        h.set("Content-Encoding", encodage); h.delete("Content-Length");
        r = new Response(r.body, { status: r.status, headers: h, encodeBody: "automatic" });
      }
    }
    return r;
}
