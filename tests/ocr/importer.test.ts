// End to end with real pixels: a driver that "replays" the captures in samples/ocr, one
// per click, going through the scan, Tesseract, set icons, validation and conversion to
// the export model.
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

describe("importEchoesFromGame with real captures", () => {
  it("imports the +25 ones, stops at the +5 without importing it and sets the set ids", async () => {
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
    expect(r.message).toMatch(/not \+25.*3 echoes read/);
    expect(driver.closed).toBe(true);
  }, 60_000);

  it("with includeLowLevel it imports the +5 too (and not by default)", async () => {
    const frames = ["echo_cost4_pabellon_25.png", "echo_cost4_pabellon_05.png", "echo_cost4_suhsin_00.png"].map(load);
    const r = await importEchoesFromGame({ driver: new ReplayDriver(frames), includeLowLevel: true });
    expect(r.stopReason).toBe("end-of-list");
    expect(r.imported.map((e) => e.level)).toEqual([25, 5, 0]);
    const r2 = await importEchoesFromGame({ driver: new ReplayDriver(frames) });
    expect(r2.stopReason).toBe("not-max-level");
    expect(r2.imported).toHaveLength(1);
  }, 60_000);

  it("warns when the game is not open", async () => {
    const driver = new ReplayDriver([load("echo_cost4_pabellon_25.png")]);
    driver.findGame = async () => null as never;
    const r = await importEchoesFromGame({ driver });
    expect(r.stopReason).toBe("error");
    const sheet = decodePng(readFileSync(new URL("../../samples/ocr/not_echo_screen.png", import.meta.url)));
  }, 60_000);

  it("does not click when the screen is not Echoes, and keeps the capture", async () => {
    const sheet = decodePng(readFileSync(new URL("../../samples/ocr/not_echo_screen.png", import.meta.url)));
    const driver = new ReplayDriver([sheet]);
    const captures: string[] = [];
    const log: string[] = [];
    const r = await importEchoesFromGame({ driver, onCapture: (l) => captures.push(l), log: (t) => log.push(t) });
    expect(r.stopReason).toBe("error");
    expect(r.message).toMatch(/Echoes screen/);
    expect(driver.clicks).toBe(0);
    expect(captures).toEqual(["screen-not-recognized"]);
    expect(log.some((l) => l.includes("cost area"))).toBe(true);
  }, 60_000);

  it("waits for the game to be in front and, if it never is, warns without clicking", async () => {
    const driver = Object.assign(new ReplayDriver([load("echo_cost4_pabellon_25.png")]), {
      gameInForeground: async () => ({ ok: false, other: "Discord | General" }),
    });
    const r = await importEchoesFromGame({ driver, focusTimeoutSec: 0.3 });
    expect(r.stopReason).toBe("error");
    expect(r.message).toMatch(/foreground.*Discord/);
    expect(driver.clicks).toBe(0);
  }, 60_000);

  it("if the game runs as administrator and the program does not, warns before clicking", async () => {
    const driver = Object.assign(new ReplayDriver([load("echo_cost4_pabellon_25.png")]), {
      elevation: async () => ({ self: "no", game: "yes" }),
    });
    const r = await importEchoesFromGame({ driver });
    expect(r.needsAdmin).toBe(true);
    expect(r.message).toMatch(/as administrator/);
    expect(driver.clicks).toBe(0);
  }, 60_000);

  it("if clicks do not arrive, suggests running as administrator", async () => {
    // The game does not react: always the same capture.
    const driver = Object.assign(new ReplayDriver([load("echo_cost4_pabellon_25.png")]), {
      elevation: async () => ({ self: "no", game: "unknown" }),
    });
    const r = await importEchoesFromGame({ driver });
    expect(r.stopReason).toBe("error");
    expect(r.needsAdmin).toBe(true);
    expect(r.message).toMatch(/as administrator/);
  }, 60_000);
});

