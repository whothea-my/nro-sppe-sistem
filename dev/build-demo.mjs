// Bina demo satu fail (dev/mpb-demo.html) untuk diterbitkan sebagai artifact claude.ai.
// Menggabungkan app.css, lib/*.js, dev/local.js, public/app.js, schema.sql dan seed.sql.
// Guna:  node dev/build-demo.mjs
import { readFile, writeFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const read = (p) => readFile(join(root, p), "utf8");

// Tukar modul ES kepada blok dalam satu skrip: import -> ambil daripada M, export -> pulangkan objek.
function wrap(name, code) {
  const names = [];
  code = code.replace(/^export\s+((?:async\s+)?(?:function\*?|const|let|class))\s+([A-Za-z_$][\w$]*)/gm, (_, kw, n) => { names.push(n); return `${kw} ${n}`; });
  code = code.replace(/^import\s*\{([^}]*)\}\s*from\s*"([^"]+)";?/gm, (_, list, spec) => `const {${list}} = M[${JSON.stringify(spec.split("/").pop().replace(/\.js$/, ""))}];`);
  if (/^\s*(import|export)\b/m.test(code)) throw new Error(name + ": import/export yang tidak disokong");
  return `M[${JSON.stringify(name)}] = await (async () => {\n${code}\nreturn { ${names.join(", ")} };\n})();\n`;
}

const order = [["core", "lib/core.js"], ["mail", "lib/mail.js"], ["geo", "lib/geo.js"], ["auth", "lib/auth.js"], ["api", "lib/api.js"], ["local", "dev/local.js"], ["app", "public/app.js"]];
let js = "const M = {};\n";
for (const [n, p] of order) js += wrap(n, await read(p));
const sql = { schema: await read("schema.sql"), seed: await read("seed.sql"), seedData: await read("seed-data.sql"), pilotData: await read("pilot-data.sql") };
const css = await read("public/app.css");
const safe = (s) => s.replace(/<\/(script|style)/gi, "<\\/$1");
if (/<\/script/i.test(js)) throw new Error("Kod mengandungi </script");

const html = `<title>Pemantauan MPB</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700;800&display=swap">
<style>
${css}
</style>
<nav id="nav"></nav>
<main class="band"><div class="wrap" id="view"><p class="note">Memuatkan data demo…</p></div></main>
<div id="toast" role="status" aria-live="polite"></div>
<script>window.__MPB_DEMO = true; window.__MPB_SQL = ${safe(JSON.stringify(sql))};</script>
<script src="https://cdnjs.cloudflare.com/ajax/libs/sql.js/1.10.3/sql-asm.js"></script>
<script type="module">
${js}
</script>
`;
await writeFile(join(root, "dev", "mpb-demo.html"), html);
console.log("dev/mpb-demo.html", (html.length / 1024).toFixed(0) + " KB");
