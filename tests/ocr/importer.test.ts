// Prueba de extremo a extremo con píxeles reales: un driver que "reproduce" las
// capturas de samples/ocr, una por clic, pasando por el recorrido, Tesseract,
// los iconos de set, la validación y la conversión al modelo del inventario.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { decodePng, type RgbaImage } from "../../src/ocr/image.ts";
import { importEchoesFromGame, type GameDriver } from "../../src/ocr/importer.ts";

const load = (f: string) => decodePng(readFileSync(new URL(`../../samples/ocr/${f}`, import.meta.url)));

class ReplayDriver implements GameDriver {
  private i = 0;
  closed = false;
  clicks = 0;
  private readonly frames: RgbaImage[];
  constructor(frames: RgbaImage[]) {
    this.frames = frames;
  }
  async findGame() {
    return { width: 1920, height: 1080 };
  }
  async focusGame() {}
  async capture() {
    return this.frames[this.i];
  }
  async click() {
    this.clicks++;
    if (this.clicks > 1) this.i = Math.min(this.frames.length - 1, this.i + 1);
  }
  async scroll() {}
  async sleep() {}
  close() {
    this.closed = true;
  }
}

describe("importEchoesFromGame con capturas reales", () => {
  it("importa los +25, para en el +5 sin importarlo y marca los sets por id", async () => {
    const driver = new ReplayDriver(
      ["echo_cost4_pabellon_25.png", "echo_cost3_polilla_25.png", "echo_cost1_junroca_25.png", "echo_cost4_pabellon_05.png"].map(load),
    );
    const r = await importEchoesFromGame({ driver });
    expect(r.stopReason).toBe("not-max-level");
    expect(r.imported.map((e) => e.name)).toEqual(["Pabellón de los Mil Títeres", "Polilla de Vacío", "Junroca Fisión"]);
    expect(r.imported.every((e) => !e.doubtful && e.setId !== "")).toBe(true);
    expect(r.imported[1]).toMatchObject({
      cost: 3,
      level: 25,
      equippedBy: "Lucy",
      primaryMainStat: { stat: "ELEMENTAL_DMG", element: "SPECTRO", value: 0.3 },
      secondaryMainStat: { stat: "ATK", value: 100 },
    });
    expect(r.stopEcho?.level).toBe(5);
    expect(r.message).toMatch(/no está a \+25.*3 echoes leídos/);
    expect(driver.closed).toBe(true);
  }, 60_000);

  it("con includeLowLevel importa también el +5 (y por defecto no)", async () => {
    const frames = ["echo_cost4_pabellon_25.png", "echo_cost4_pabellon_05.png", "echo_cost4_suhsin_00.png"].map(load);
    const r = await importEchoesFromGame({ driver: new ReplayDriver(frames), includeLowLevel: true });
    expect(r.stopReason).toBe("end-of-list");
    expect(r.imported.map((e) => e.level)).toEqual([25, 5, 0]);
    const r2 = await importEchoesFromGame({ driver: new ReplayDriver(frames) });
    expect(r2.stopReason).toBe("not-max-level");
    expect(r2.imported).toHaveLength(1);
  }, 60_000);

  it("avisa si el juego no está abierto", async () => {
    const driver = new ReplayDriver([load("echo_cost4_pabellon_25.png")]);
    driver.findGame = async () => null as never;
    const r = await importEchoesFromGame({ driver });
    expect(r.stopReason).toBe("error");
    expect(r.message).toMatch(/No se encuentra/);
  }, 60_000);

  it("no hace clic si lo que se ve no es la pantalla de Echoes, y guarda la captura", async () => {
    const sheet = decodePng(readFileSync(new URL("../../samples/damage/hiyuki_sheet.png", import.meta.url)));
    const driver = new ReplayDriver([sheet]);
    const captures: string[] = [];
    const log: string[] = [];
    const r = await importEchoesFromGame({ driver, onCapture: (l) => captures.push(l), log: (t) => log.push(t) });
    expect(r.stopReason).toBe("error");
    expect(r.message).toMatch(/pantalla de Echoes/);
    expect(driver.clicks).toBe(0);
    expect(captures).toEqual(["pantalla-no-reconocida"]);
    expect(log.some((l) => l.includes("zona de coste"))).toBe(true);
  }, 60_000);

  it("espera a que el juego esté delante y si no llega, avisa sin hacer clic", async () => {
    const driver = Object.assign(new ReplayDriver([load("echo_cost4_pabellon_25.png")]), {
      gameInForeground: async () => ({ ok: false, other: "Discord | General" }),
    });
    const r = await importEchoesFromGame({ driver, focusTimeoutSec: 0.3 });
    expect(r.stopReason).toBe("error");
    expect(r.message).toMatch(/primer plano.*Discord/);
    expect(driver.clicks).toBe(0);
  }, 60_000);

  it("si el juego es administrador y la app no, avisa antes de hacer clic", async () => {
    const driver = Object.assign(new ReplayDriver([load("echo_cost4_pabellon_25.png")]), {
      elevation: async () => ({ self: "no", game: "si" }),
    });
    const r = await importEchoesFromGame({ driver });
    expect(r.needsAdmin).toBe(true);
    expect(r.message).toMatch(/como administrador/);
    expect(driver.clicks).toBe(0);
  }, 60_000);

  it("si los clics no llegan, propone abrir la app como administrador", async () => {
    // El juego no reacciona: siempre la misma captura.
    const driver = Object.assign(new ReplayDriver([load("echo_cost4_pabellon_25.png")]), {
      elevation: async () => ({ self: "no", game: "desconocido" }),
    });
    const r = await importEchoesFromGame({ driver });
    expect(r.stopReason).toBe("error");
    expect(r.needsAdmin).toBe(true);
    expect(r.message).toMatch(/como administrador/);
  }, 60_000);
});

