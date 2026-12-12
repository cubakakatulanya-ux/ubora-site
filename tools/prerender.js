/* ==========================================================================
   UBORA — Génération des pages statiques
   Produit une page HTML complète pour chaque adresse du site (lisible par
   Google, Bing et les autres moteurs sans exécuter de JavaScript), ainsi que
   sitemap.xml et robots.txt. Les actualités publiées dans la base sont
   incluses.

   À lancer depuis le dossier du site, après une modification du contenu :
     node tools/prerender.js
   ========================================================================== */
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const crypto = require("crypto");

const ROOT = path.join(__dirname, "..");
const read = f => fs.readFileSync(path.join(ROOT, f), "utf8");
const write = (f, s) => { const p = path.join(ROOT, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, s); };

/* Version anglaise : moteur (tools/i18n-moteur.js) + dictionnaire (tools/en.json) → i18n.js, chargé par les pages /en/ */
const DICO = fs.existsSync(path.join(ROOT, "tools/en.json")) ? JSON.parse(read("tools/en.json")) : {};
write("i18n.js", read("tools/i18n-moteur.js") + "\nconst EN_I18N = " + JSON.stringify(DICO) + ";\n");

/* Charge le code du site dans un bac à sable, sans navigateur. */
const ctx = { window: { UBORA_PRERENDER: true }, console, URLSearchParams, Date, Intl, Math, JSON };
vm.createContext(ctx);
const S = vm.runInContext(["i18n.js", "data.js", "db.js", "admin.js", "app.js"].map(read).join("\n;\n") +
  "\n;({ HERO, traduire, cheminNews, TITRES, DATA_ONG: ONG, SEO_POLES, resolve, typoHTML, menuHTML, footerHTML, tickerHTML, allNews, esc, DATA, POLES, OUTILS, CONFIG, SUPABASE, UboraDB, TITRES })", ctx);

async function chargerBase() {
  /* la clé publique n'est plus dans data.js : on la prend dans le Worker (ou dans la variable SUPABASE_ANON) */
  const cle = process.env.SUPABASE_ANON || (read("worker.js").match(/const CLE_PUBLIQUE = "([^"]+)"/) || [])[1];
  const h = { apikey: cle, Authorization: "Bearer " + cle };
  const get = async (table, order) => {
    const r = await fetch(`${S.SUPABASE.url}/rest/v1/${table}?select=*&publie=eq.true&order=${order}`, { headers: h });
    if (!r.ok) throw new Error(table + " : " + r.status);
    return r.json();
  };
  try {
    const [a, f, o, e, r] = await Promise.all([get("site_actualites", "date.desc"), get("site_formations", "date.asc"), get("site_offres", "publie_le.desc"),
      get("site_equipe", "ordre.asc,nom.asc"), get("site_realisations", "ordre.asc,created_at.desc")]);
    S.DATA.actualites = a.map(S.UboraDB.mappers.actualites);
    S.DATA.formations = f.map(S.UboraDB.mappers.formations);
    S.DATA.offres = o.map(S.UboraDB.mappers.offres);
    S.DATA.equipe = e.map(S.UboraDB.mappers.equipe);
    S.DATA.realisations = r.map(S.UboraDB.mappers.realisations);
    console.log(`Base : ${a.length} actualité(s), ${f.length} formation(s), ${o.length} offre(s), ${e.length} membre(s) de l'équipe, ${r.length} réalisation(s).`);
  } catch (e) {
    console.warn("Base injoignable, pages générées sans le contenu publié :", e.message);
  }
}

const attr = s => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
const texte = s => String(s).replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
const fine = s => s.replace(/ ([;:!?»])/g, " $1").replace(/« /g, "« ");
const jsonld = o => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, "\\u003c")}</script>`;

const ORG = {
  "@type": ["Organization", "ProfessionalService"],
  "@id": "https://uborardc.com/#organisation",
  name: "Ubora",
  alternateName: ["Ubora, entreprise sociale", "Ubora RDC", "Entreprise Sociale Ubora"],
  url: "https://uborardc.com",
  logo: { "@type": "ImageObject", url: "https://uborardc.com/icon-512.png", width: 512, height: 512 },
  image: "https://uborardc.com/partage.jpg",
  slogan: "Des familles qui épargnent, des entrepreneurs qui vendent, des coopératives qui durent.",
  founder: { "@type": "Person", name: "Christian Cubaka Katulanya", jobTitle: "Directeur Gérant", image: "https://uborardc.com/img/equipe/christian-cubaka-800.webp" },
  email: "contact@uborardc.com",
  telephone: "+243998275144",
  description: "Entreprise à caractère social : ses prestations financent l'accompagnement des groupes d'épargne (AVEC), des entrepreneurs et des coopératives, et ses excédents sont réinvestis sur le terrain, dans toute la RDC. Ubora ne prête pas : elle mobilise le capital des financeurs au profit de ceux qu'elle accompagne.",
  foundingDate: "2024",
  address: { "@type": "PostalAddress", streetAddress: "Avenue Mapendo, Quartier Kalubwe", addressLocality: "Lubumbashi", addressRegion: "Haut-Katanga", addressCountry: "CD" },
  openingHoursSpecification: [{ "@type": "OpeningHoursSpecification", dayOfWeek: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"], opens: "08:00", closes: "16:00" }],
  areaServed: { "@type": "Country", name: "République démocratique du Congo" },
  contactPoint: [{ "@type": "ContactPoint", telephone: "+243998275144", contactType: "customer service", availableLanguage: ["fr", "sw"] }],
  sameAs: [S.CONFIG.youtube].filter(Boolean),
  knowsAbout: ["Associations villageoises d'épargne et de crédit", "entrepreneuriat social", "inclusion financière", "entrepreneuriat", "incubation", "coopératives agricoles", "accès au marché", "protection de l'environnement", "recyclage"]
};
const legal = S.CONFIG.legal || {};
ORG.hasOfferCatalog = { "@type": "OfferCatalog", name: "Les domaines d'Ubora", itemListElement: S.POLES.map(p => ({ "@type": "Offer", itemOffered: { "@type": "Service", name: p.nom, url: S.CONFIG.site + p.chemin, description: (S.SEO_POLES[p.id] || [])[1] || texte(p.carte) } })) };
ORG.identifier = [["RCCM", legal.rccm], ["Identification nationale", legal.idnat], ["Numéro d'impôt", legal.impot]]
  .filter(([, v]) => v).map(([k, v]) => ({ "@type": "PropertyValue", propertyID: k, value: v }));

function donneesStructurees(chemin, r) {
  const url = S.CONFIG.site + (chemin === "/" ? "/" : chemin);
  if (chemin === "/") return jsonld({ "@context": "https://schema.org", "@graph": [ORG, { "@type": "WebSite", "@id": "https://uborardc.com/#site", url: "https://uborardc.com/", name: "Ubora", alternateName: ["Ubora RDC", "Ubora, entreprise sociale", "uborardc.com"], inLanguage: "fr", publisher: { "@id": ORG["@id"] } }] });
  const miettes = { "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: "Accueil", item: "https://uborardc.com/" }] };
  const graph = [miettes];
  const parts = chemin.split("/").filter(Boolean);
  if (["actualites", "articles"].includes(parts[0]) && parts[1]) {
    miettes.itemListElement.push({ "@type": "ListItem", position: 2, name: S.TITRES[parts[0]], item: "https://uborardc.com/" + parts[0] }, { "@type": "ListItem", position: 3, name: texte(r.title.replace(/ · Ubora$/, "")), item: url });
    const n = S.allNews().find(x => x.slug === parts[1]);
    if (n) graph.push({ "@type": "NewsArticle", headline: n.titre, description: n.extrait, datePublished: n.date, inLanguage: "fr", mainEntityOfPage: url, image: "https://uborardc.com/partage.jpg", author: { "@id": ORG["@id"] }, publisher: { "@id": ORG["@id"] } });
  } else if (parts[0] === "outils" && parts[1]) {
    /* page de présentation d'un logiciel */
    const o = S.OUTILS.find(x => x.id === parts[1]);
    miettes.itemListElement.push({ "@type": "ListItem", position: 2, name: "Nos outils", item: "https://uborardc.com/outils" }, { "@type": "ListItem", position: 3, name: o.nom, item: url });
    graph.push({ "@type": "SoftwareApplication", name: o.nom, description: texte(o.resume), url, applicationCategory: "BusinessApplication", operatingSystem: "Web", inLanguage: "fr", publisher: { "@id": ORG["@id"] } });
  } else {
    const P = S.POLES.find(p => p.chemin === chemin);
    if (chemin === "/ong") graph.push({ "@type": "NGO", name: "UBORA", url, foundingDate: "2025-11-01", description: texte(S.DATA_ONG.mission), areaServed: { "@type": "Country", name: "République démocratique du Congo" }, address: { "@type": "PostalAddress", streetAddress: "Avenue Mapendo n° 11, Quartier Kalubwe 2", addressLocality: "Lubumbashi", addressRegion: "Haut-Katanga", addressCountry: "CD" } });
    if (chemin === "/equipe" || chemin === "/ong") miettes.itemListElement.push({ "@type": "ListItem", position: 2, name: "À propos", item: "https://uborardc.com/a-propos" });
    miettes.itemListElement.push({ "@type": "ListItem", position: miettes.itemListElement.length + 1, name: texte(P ? P.nom : r.court), item: url });
    if (P) graph.push({ "@type": "Service", name: P.nom, description: (S.SEO_POLES[P.id] || [])[1] || texte(P.lead), url, serviceType: texte(P.carte), areaServed: { "@type": "Country", name: "République démocratique du Congo" }, provider: { "@id": ORG["@id"] } });
  }
  return jsonld({ "@context": "https://schema.org", "@graph": graph });
}

async function main() {
  /* feuille de style servie : allégée et compactée à partir de styles.css (tools/css.js) */
  const css = require("./css")();
  console.log(`styles.min.css : ${Math.round(css.avant / 1024)} Ko → ${Math.round(css.apres / 1024)} Ko`);
  await chargerBase();

  const version = crypto.createHash("sha1").update(["styles.css", "data.js", "db.js", "admin.js", "app.js", "chat.js", "i18n.js"].map(read).join("")).digest("hex").slice(0, 10);
  const shell = read("tools/shell.html");
  const menu = S.menuHTML(), footer = S.footerHTML(), ticker = S.tickerHTML();

  const chemins = ["/", ...S.POLES.map(p => p.chemin), "/a-propos", "/approche", "/solutions", "/equipe", "/articles", "/actualites", "/realisations", "/contact", "/ong", "/mentions", "/confidentialite", "/conditions",
    ...S.OUTILS.filter(o => o.fiche).map(o => "/outils/" + o.id),
    ...S.allNews().map(S.cheminNews)];
  const pages = [];

  const donnees = `<script type="application/json" id="ubora-donnees">${JSON.stringify({ actualites: S.DATA.actualites, formations: S.DATA.formations, offres: S.DATA.offres, equipe: S.DATA.equipe, realisations: S.DATA.realisations }).replace(/</g, String.fromCharCode(92) + "u003c")}</script>`;

  /* les articles retirés de la base ne doivent plus répondre : on efface les anciens fichiers */
  for (const rub of ["actualites", "articles"]) if (fs.existsSync(path.join(ROOT, rub))) {
    const garder = new Set(S.allNews().map(n => S.cheminNews(n) + ".html"));
    for (const f of fs.readdirSync(path.join(ROOT, rub))) if (f.endsWith(".html") && !garder.has("/" + rub + "/" + f)) fs.unlinkSync(path.join(ROOT, rub, f));
  }

  const manquants = new Set();
  const enChemin = c => c === "/" ? "/en" : "/en" + c;
  const unArticle = c => c.startsWith("/actualites/") || c.startsWith("/articles/");
  const aVersionEN = c => !unArticle(c);
  const shellEN = S.traduire(shell, manquants);
  const menuEN = S.traduire(menu, manquants), footerEN = S.traduire(footer, manquants), tickerEN = S.traduire(ticker, manquants);
  const pagesEN = [];
  const alternates = c => aVersionEN(c) ? [["fr", S.CONFIG.site + (c === "/" ? "/" : c)], ["en", S.CONFIG.site + enChemin(c)], ["x-default", S.CONFIG.site + (c === "/" ? "/" : c)]]
    .map(([l, h]) => `<link rel="alternate" hreflang="${l}" href="${h}">`).join("\n") : "";
  const langue = (html, fr, c) => html
    .replace("{{ALTERNATES}}", alternates(c))
    .replace("{{LOCALE}}", fr ? "fr_FR" : "en_GB")
    .replace("{{AUTRE}}", fr ? (aVersionEN(c) ? enChemin(c) : unArticle(c) ? "/en/" + c.split("/")[1] : "/en") : (c === "/" ? "/" : c))
    .replace(/{{AUTRE_LANGUE}}/g, fr ? "en" : "fr")
    .replace("{{AUTRE_LIBELLE}}", fr ? "English version" : "Version française")
    .replace("{{AUTRE_CODE}}", fr ? "EN" : "FR")
    .replace("{{I18N}}", fr ? "" : `<script src="/i18n.js?v={{VERSION}}"></script>\n`)
    .replace("{{CHAT}}", fr ? `<script src="/chat.js?v={{VERSION}}"></script>` : "")
    .replace('<html lang="fr">', fr ? '<html lang="fr">' : '<html lang="en">');

  const precharge = c => c === "/" ? html => html.replace('<link rel="stylesheet"', `<link rel="preload" as="image" href="/img/avec-800.webp" imagesrcset="${S.HERO.srcset}" imagesizes="${S.HERO.sizes}" fetchpriority="high">\n<link rel="stylesheet"`) : html => html;
  for (const chemin of chemins) {
    const r = S.resolve(chemin, "", "uborardc.com");
    if (r.redirect) continue;
    const canon = S.CONFIG.site + (chemin === "/" ? "/" : chemin);
    const robots = r.robots;
    if (aVersionEN(chemin)) {
      S.traduire(r.html, manquants);
      const e = S.resolve(enChemin(chemin), "", "uborardc.com");
      [r.title, r.desc].forEach(t => S.traduire(t, manquants));
      const htmlEN = langue(shellEN, false, chemin)
        .replace(/{{TITLE}}/g, attr(texte(e.title)))
        .replace(/{{DESC}}/g, attr(texte(e.desc)))
        .replace(/{{CANON}}/g, S.CONFIG.site + enChemin(chemin))
        .replace("{{ROBOTS}}", e.robots)
        .replace("{{OGTYPE}}", "website")
        .replace("{{JSONLD}}", "")
        .replace("{{DONNEES}}", () => donnees)
        .replace(/{{VERSION}}/g, version)
        .replace("{{MENU}}", () => menuEN)
        .replace("{{TICKER}}", () => tickerEN)
        .replace("{{FOOTER}}", () => footerEN)
        .replace("{{APP}}", () => e.html);
      write(chemin === "/" ? "en.html" : "en" + chemin + ".html", precharge(chemin)(htmlEN));
      if (e.robots.startsWith("index")) pagesEN.push(chemin);
    }
    const html = langue(shell, true, chemin)
      .replace(/{{TITLE}}/g, attr(fine(texte(r.title))))
      .replace(/{{DESC}}/g, attr(fine(texte(r.desc))))
      .replace(/{{CANON}}/g, canon)
      .replace("{{ROBOTS}}", robots)
      .replace("{{OGTYPE}}", unArticle(chemin) ? "article" : "website")
      .replace("{{JSONLD}}", donneesStructurees(chemin, r))
      .replace("{{DONNEES}}", () => donnees)
      .replace(/{{VERSION}}/g, version)
      .replace("{{MENU}}", () => S.typoHTML(menu))
      .replace("{{TICKER}}", () => S.typoHTML(ticker))
      .replace("{{FOOTER}}", () => S.typoHTML(footer))
      .replace("{{APP}}", () => S.typoHTML(r.html));
    const fichier = chemin === "/" ? "index.html" : chemin.slice(1) + ".html";
    write(fichier, precharge(chemin)(html));
    if (robots.startsWith("index")) pages.push(chemin);
  }

  /* Page 404 : vraie erreur, jamais indexée, sans adresse canonique */
  const r404 = S.resolve("/page-introuvable", "", "uborardc.com");
  write("404.html", langue(shell, true, "/actualites/x")
    .replace(/[ \t]*<link rel="canonical"[^>]*>\r?\n?/, "")
    .replace(/[ \t]*<meta property="og:url"[^>]*>\r?\n?/, "")
    .replace(/{{TITLE}}/g, attr(fine(texte(r404.title))))
    .replace(/{{DESC}}/g, attr(fine(texte(r404.desc))))
    .replace(/{{CANON}}/g, "")
    .replace("{{ROBOTS}}", "noindex, follow")
    .replace("{{OGTYPE}}", "website")
    .replace("{{JSONLD}}", "")
    .replace("{{DONNEES}}", () => donnees)
    .replace(/{{VERSION}}/g, version)
    .replace("{{MENU}}", () => S.typoHTML(menu))
    .replace("{{TICKER}}", () => S.typoHTML(ticker))
    .replace("{{FOOTER}}", () => S.typoHTML(footer))
    .replace("{{APP}}", () => S.typoHTML(r404.html)));

  /* Dates de dernière modification : l'empreinte du contenu de chaque page est gardée dans tools/lastmod.json ;
     la date n'avance que lorsque le contenu change réellement (une date fausse serait ignorée par les moteurs). */
  const fichierDates = path.join(ROOT, "tools/lastmod.json");
  const dates = fs.existsSync(fichierDates) ? JSON.parse(fs.readFileSync(fichierDates, "utf8")) : {};
  const aujourdhui = new Date().toISOString().slice(0, 10);
  for (const c of pages) {
    const empreinte = crypto.createHash("sha1").update(S.resolve(c, "", "uborardc.com").html).digest("hex").slice(0, 12);
    if (!dates[c] || dates[c].empreinte !== empreinte) dates[c] = { empreinte, date: aujourdhui };
  }
  for (const c of Object.keys(dates)) if (!pages.includes(c)) delete dates[c];
  fs.writeFileSync(fichierDates, JSON.stringify(dates, null, 1) + "\n");

  /* Plan du site */
  const prio = c => c === "/" ? "1.0" : S.POLES.some(p => p.chemin === c) ? "0.9" : c === "/realisations" || c.startsWith("/outils/") ? "0.8" : unArticle(c) ? "0.6" : "0.7";
  /* seule la date des articles est connue avec certitude ; les autres pages n'en indiquent pas */
  const modif = c => { const n = S.allNews().find(x => S.cheminNews(x) === c); return `<lastmod>${n ? n.date : dates[c].date}</lastmod>`; };
  const versions = c => pagesEN.includes(c) ? `<xhtml:link rel="alternate" hreflang="fr" href="${S.CONFIG.site}${c === "/" ? "/" : c}"/><xhtml:link rel="alternate" hreflang="en" href="${S.CONFIG.site}${enChemin(c)}"/>` : "";
  write("sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${pages.map(c => `  <url><loc>${S.CONFIG.site}${c === "/" ? "/" : c}</loc>${modif(c)}<priority>${prio(c)}</priority>${versions(c)}</url>`).join("\n")}
${pagesEN.filter(c => pages.includes(c)).map(c => `  <url><loc>${S.CONFIG.site}${enChemin(c)}</loc>${modif(c)}<priority>${(prio(c) - .1).toFixed(1)}</priority>${versions(c)}</url>`).join("\n")}
  <url><loc>https://bp.uborardc.com/</loc><priority>0.8</priority></url>
  <url><loc>https://akiba.uborardc.com/</loc><priority>0.8</priority></url>
  <url><loc>https://academie.uborardc.com/</loc><priority>0.8</priority></url>
  <url><loc>https://hub.uborardc.com/</loc><priority>0.8</priority></url>
  <url><loc>https://akibas.uborardc.com/</loc><priority>0.7</priority></url>
  <url><loc>https://asbl.uborardc.com/</loc><priority>0.8</priority></url>
</urlset>
`);

  write("robots.txt", `User-agent: *
Allow: /
Disallow: /admin

Sitemap: ${S.CONFIG.site}/sitemap.xml
`);

  /* textes encore sans traduction anglaise : à ajouter dans tools/en.json */
  const liste = [...manquants].filter(k => !(k in DICO) && !/^{{[A-Z_]+}}$/.test(k));
  fs.writeFileSync(path.join(ROOT, "tools/en-manquants.json"), JSON.stringify(Object.fromEntries(liste.map(k => [k, ""])), null, 1) + "\n");
  console.log(`Version anglaise : ${pagesEN.length} pages, ${liste.length} texte(s) sans traduction (tools/en-manquants.json).`);
  console.log(`${pages.length} pages générées (version ${version}), sitemap.xml et robots.txt mis à jour.`);
}

main().catch(e => { console.error(e); process.exit(1); });
