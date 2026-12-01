/* ce que reçoit réellement un navigateur : encodage, taille transmise, script tiers */
import https from "node:https"; import zlib from "node:zlib";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36";
const lire = (u, ae, method = "GET") => new Promise((ok, ko) => https.request(u, { method, headers: { "User-Agent": UA, "Accept": "text/html", ...(ae ? { "Accept-Encoding": ae } : {}) } }, r => {
  const m = []; r.on("data", d => m.push(d)); r.on("end", () => ok({ r, b: Buffer.concat(m) }));
}).on("error", ko).end());
for (const u of process.argv.slice(2)) for (const ae of ["gzip, deflate, br, zstd", "br", "gzip", ""]) {
  const { r, b } = await lire(u, ae), e = r.headers["content-encoding"] || "";
  let t = ""; try { t = (e === "br" ? zlib.brotliDecompressSync(b) : e === "gzip" ? zlib.gunzipSync(b) : e === "zstd" ? zlib.zstdDecompressSync(b) : b).toString(); } catch (x) { t = "ILLISIBLE " + x.message; }
  console.log(u.replace("https://", ""), "|", ae || "(aucun)", "→", r.statusCode, e || "brut", b.length, "o | texte", t.length, t.includes("o-pied") ? "complet" : t.slice(0, 60), "| script tiers", t.includes("cloudflareinsights"), "|", r.headers["cache-control"], "|", r.headers.vary || "", r.headers.etag || "");
}
