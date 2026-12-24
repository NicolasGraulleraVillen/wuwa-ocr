// Punto de entrada del .exe (Node SEA): deja los recursos embebidos en una carpeta de caché
// la primera vez (o al cambiar de versión) y ejecuta desde ahí el programa.
const sea = require("node:sea");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const zlib = require("node:zlib");
const { createRequire } = require("node:module");

const pack = zlib.gunzipSync(Buffer.from(sea.getAsset("pack.gz")));
const headLen = pack.readUInt32LE(0);
const head = JSON.parse(pack.subarray(4, 4 + headLen).toString("utf8"));
const base = process.env.LOCALAPPDATA || os.tmpdir();
const dir = path.join(base, "WuWa-OCR", head.id);

if (!fs.existsSync(path.join(dir, ".ok"))) {
  fs.rmSync(path.join(base, "WuWa-OCR"), { recursive: true, force: true });
  let off = 4 + headLen;
  for (const f of head.files) {
    const target = path.join(dir, f.name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, pack.subarray(off, off + f.size));
    off += f.size;
  }
  fs.writeFileSync(path.join(dir, ".ok"), "");
}
process.env.WUWA_OCR_DIR = dir;
process.env.WUWA_OCR_VERSION = head.version;
createRequire(path.join(dir, "x.cjs"))("./main.cjs");
