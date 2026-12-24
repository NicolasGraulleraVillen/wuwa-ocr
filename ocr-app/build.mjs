// Empaqueta el programa de OCR en un único WuWa-OCR.exe (Node SEA): esbuild → pack con los
// recursos → inyección en una copia de node.exe. Salida: dist-ocr/WuWa-OCR.exe
import { build } from "esbuild";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { gzipSync } from "node:zlib";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const version = JSON.parse(readFileSync("package.json", "utf8")).version;
const out = "dist-ocr";
const stage = join(out, "stage");
rmSync(out, { recursive: true, force: true });
mkdirSync(stage, { recursive: true });

const common = { bundle: true, platform: "node", target: "node24", format: "cjs", legalComments: "none", minify: true, logLevel: "warning" };

// import.meta.url → ruta del fichero empaquetado (las plantillas y el .ps1 van a su lado).
await build({
  ...common,
  entryPoints: ["ocr-app/main.ts"],
  outfile: join(stage, "main.cjs"),
  define: { "import.meta.url": "__importMetaUrl" },
  banner: { js: 'const __importMetaUrl = require("node:url").pathToFileURL(__filename).href;' },
  loader: { ".json": "json" },
});

// Worker de Tesseract: solo el núcleo relaxedsimd (Node 24 lo soporta), sin empaquetar: va suelto junto al worker.
const onlyOneCore = {
  name: "un-solo-nucleo",
  setup(b) {
    b.onResolve({ filter: /^tesseract\.js-core\/tesseract-core/ }, (a) => (a.path.endsWith("-relaxedsimd") ? { path: "./tesseract-core-relaxedsimd.js", external: true } : { path: a.path, namespace: "vacio" }));
    b.onLoad({ filter: /.*/, namespace: "vacio" }, () => ({ contents: "module.exports = null;", loader: "js" }));
  },
};
await build({
  ...common,
  entryPoints: [require.resolve("tesseract.js/src/worker-script/node/index.js")],
  outfile: join(stage, "worker.cjs"),
  plugins: [onlyOneCore],
});

const core = dirname(require.resolve("tesseract.js-core/package.json"));
const files = [
  ["main.cjs", join(stage, "main.cjs")],
  ["worker.cjs", join(stage, "worker.cjs")],
  ["tesseract-core-relaxedsimd.js", join(core, "tesseract-core-relaxedsimd.js")],
  ["tesseract-core-relaxedsimd.wasm", join(core, "tesseract-core-relaxedsimd.wasm")],
  ["windows-helper.ps1", "src/ocr/platform/windows-helper.ps1"],
  ["data/known-names.json", "src/ocr/data/known-names.json"],
  ["data/character-names-en.json", "src/ocr/data/character-names-en.json"],
  ["data/set-icons.json", "src/ocr/data/set-icons.json"],
  ["data/set-icons.png", "src/ocr/data/set-icons.png"],
  ["lang/spa/spa.traineddata.gz", join(dirname(require.resolve("@tesseract.js-data/spa/package.json")), "4.0.0_best_int", "spa.traineddata.gz")],
  ["lang/eng/eng.traineddata.gz", join(dirname(require.resolve("@tesseract.js-data/eng/package.json")), "4.0.0_best_int", "eng.traineddata.gz")],
].map(([name, path]) => ({ name, data: readFileSync(path) }));

const id = createHash("sha1").update(version).update(Buffer.concat(files.map((f) => f.data))).digest("hex").slice(0, 10);
const head = Buffer.from(JSON.stringify({ id, version, files: files.map((f) => ({ name: f.name, size: f.data.length })) }));
const len = Buffer.alloc(4);
len.writeUInt32LE(head.length);
writeFileSync(join(out, "pack.gz"), gzipSync(Buffer.concat([len, head, ...files.map((f) => f.data)]), { level: 9 }));

copyFileSync("ocr-app/loader.cjs", join(out, "loader.cjs"));
writeFileSync(join(out, "sea-config.json"), JSON.stringify({ main: join(out, "loader.cjs"), output: join(out, "sea.blob"), disableExperimentalSEAWarning: true, assets: { "pack.gz": join(out, "pack.gz") } }));
execFileSync(process.execPath, ["--experimental-sea-config", join(out, "sea-config.json")], { stdio: "inherit" });

const exe = join(out, "WuWa-OCR.exe");
copyFileSync(process.execPath, exe);
const postject = join("node_modules", "postject", "dist", "cli.js");
execFileSync(process.execPath, [postject, exe, "NODE_SEA_BLOB", join(out, "sea.blob"), "--sentinel-fuse", "NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2"], { stdio: "inherit" });
// El .exe lleva dentro Node (~90 MB): comprimido ocupa unos 39 MB, que es lo que se publica.
if (process.platform === "win32") {
  execFileSync("powershell.exe", ["-NoProfile", "-Command", `Compress-Archive -Path '${exe}' -DestinationPath '${join(out, "WuWa-OCR.zip")}' -CompressionLevel Optimal -Force`], { stdio: "inherit" });
}
console.log(`ok: ${exe} (${(readFileSync(exe).length / 1e6).toFixed(1)} MB), recursos ${(readFileSync(join(out, "pack.gz")).length / 1e6).toFixed(1)} MB`);
