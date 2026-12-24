// Driver de Windows para el recorrido: lanza windows-helper.ps1 (PowerShell
// viene con Windows, no hacen falta módulos nativos ni permisos de administrador)
// y le pasa órdenes por stdin.
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { readFileSync, rmSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline";
import type { RgbaImage } from "../image.ts";
import type { ScanDriver } from "../scanner.ts";

export interface WindowsDriver extends ScanDriver {
  /** Rectángulo del área cliente del juego en pantalla, o null si no está abierto. */
  findGame(): Promise<{ x: number; y: number; width: number; height: number } | null>;
  focusGame(): Promise<void>;
  cursor(): Promise<{ x: number; y: number }>;
  cancelRequested(): Promise<boolean>;
  /** Si el juego está en primer plano; si no, qué ventana lo está. */
  gameInForeground(): Promise<{ ok: boolean; other?: string }>;
  /** Permisos de administrador de este programa y del juego. */
  elevation(): Promise<Elevation>;
  close(): void;
}

export type ElevationState = "si" | "no" | "desconocido" | "sin-juego";
export interface Elevation {
  self: ElevationState;
  game: ElevationState;
}

export async function createWindowsDriver(helperPath?: string): Promise<WindowsDriver> {
  const script = helperPath ?? fileURLToPath(new URL("./windows-helper.ps1", import.meta.url));
  const proc: ChildProcessWithoutNullStreams = spawn(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", script],
    { stdio: ["pipe", "pipe", "pipe"], windowsHide: true },
  );
  const lines = createInterface({ input: proc.stdout });
  const queue: Array<(line: string) => void> = [];
  let stderr = "";
  proc.stderr.on("data", (d) => (stderr += d));
  const ready = new Promise<void>((resolve, reject) => {
    queue.push((l) => (l === "ready" ? resolve() : reject(new Error(l))));
    proc.on("exit", (code) => reject(new Error(`El ayudante de Windows terminó (${code}): ${stderr.trim()}`)));
  });
  lines.on("line", (l) => queue.shift()?.(l.trim()));
  await ready;

  let busy: Promise<unknown> = Promise.resolve();
  const send = (cmd: string): Promise<string[]> => {
    const run = busy.then(
      () =>
        new Promise<string[]>((resolve, reject) => {
          queue.push((l) => {
            if (l.startsWith("ok")) resolve(l.split(" ").slice(1));
            else if (l === "none") resolve([]);
            else reject(new Error(l));
          });
          proc.stdin.write(cmd + "\n");
        }),
    );
    busy = run.catch(() => undefined);
    return run;
  };

  const dir = mkdtempSync(join(tmpdir(), "wuwa-ocr-"));
  const capFile = join(dir, "capture.bgra");

  return {
    async findGame() {
      const r = await send("window");
      if (!r.length) return null;
      const [x, y, width, height] = r.map(Number);
      return { x, y, width, height };
    },
    async focusGame() {
      await send("focus");
    },
    async capture(): Promise<RgbaImage> {
      const [w, h] = (await send(`capture ${capFile}`)).map(Number);
      const bgra = readFileSync(capFile);
      const data = new Uint8Array(w * h * 4);
      for (let i = 0; i < data.length; i += 4) {
        data[i] = bgra[i + 2];
        data[i + 1] = bgra[i + 1];
        data[i + 2] = bgra[i];
        data[i + 3] = 255;
      }
      return { width: w, height: h, data };
    },
    async click(x, y) {
      await send(`click ${Math.round(x)} ${Math.round(y)}`);
    },
    async scroll(x, y, notches) {
      await send(`scroll ${Math.round(x)} ${Math.round(y)} ${Math.round(notches)}`);
    },
    async cursor() {
      const [x, y] = (await send("cursor")).map(Number);
      return { x, y };
    },
    async elevation() {
      const [self, game] = (await send("elevation")) as ElevationState[];
      return { self, game };
    },
    async gameInForeground() {
      const r = await send("foreground");
      return r[0] === "1" ? { ok: true } : { ok: false, other: r.slice(1).join(" ") };
    },
    async cancelRequested() {
      return (await send("cancelkey"))[0] === "1";
    },
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    close() {
      try {
        proc.stdin.write("exit\n");
      } catch {
        /* ya cerrado */
      }
      setTimeout(() => proc.kill(), 500).unref();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
