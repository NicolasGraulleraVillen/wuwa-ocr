// A1, A3, A6: recorrido automático contra una simulación de la pantalla.
import { describe, expect, it } from "vitest";
import { scanEchoes } from "../../src/ocr/scanner.ts";
import { FakeGame } from "./fakeGame.ts";

const run = (game: FakeGame, extra: Partial<Parameters<typeof scanEchoes>[1]> = {}) =>
  scanEchoes(game, { recognize: async (img) => game.recognizeSelected(img), ...extra });

describe("scanEchoes", () => {
  it("recorre todos los +25 en orden, bajando la lista, y para en el primero que no es +25 (A1, A3)", async () => {
    const levels = [...Array(40).fill(25), 20, 25, 0];
    const game = new FakeGame({ levels, startOffset: 300 });
    const r = await run(game);
    expect(r.stopReason).toBe("not-max-level");
    expect(r.echoes.map((e) => e.name)).toEqual(levels.slice(0, 40).map((_, i) => `echo ${i}`));
    expect(r.stopEcho?.name).toBe("echo 40");
    expect(r.stopEcho?.level).toBe(20);
    // Cada clic cae en la celda siguiente, sin saltos ni repeticiones. Hay uno de más:
    // el echo que no está a +25 se lee mientras ya se pulsa el siguiente.
    expect(game.clickedCells).toEqual(levels.slice(0, 42).map((_, i) => i));
  });

  it("lee cada echo mientras ya hace clic en el siguiente", async () => {
    const game = new FakeGame({ levels: [25, 25, 25, 25, 5] });
    const clicksWhenRead: number[] = [];
    const r = await run(game, {
      recognize: async (img) => {
        const echo = game.recognizeSelected(img);
        await new Promise((done) => setTimeout(done, 5));
        clicksWhenRead.push(game.clicks.length);
        return echo;
      },
    });
    expect(clicksWhenRead.slice(1, 4)).toEqual([3, 4, 5]);
    expect(r.echoes.map((e) => e.name)).toEqual(["echo 0", "echo 1", "echo 2", "echo 3"]);
    expect(r.stopEcho?.name).toBe("echo 4");
  });

  it("con includeLowLevel no para en el primer no +25: recorre toda la lista (O3)", async () => {
    const levels = [...Array(10).fill(25), 20, 15, 10, 5, 0, ...Array(8).fill(0)];
    const game = new FakeGame({ levels });
    const r = await run(game, { includeLowLevel: true });
    expect(r.stopReason).toBe("end-of-list");
    expect(r.echoes.map((e) => e.level)).toEqual(levels);
    expect(r.stopEcho).toBeUndefined();
  });

  it("sin la opción sigue parando en el primer no +25 (requisito A3)", async () => {
    const game = new FakeGame({ levels: [25, 25, 20, 25, 25] });
    const r = await run(game);
    expect(r.stopReason).toBe("not-max-level");
    expect(r.echoes).toHaveLength(2);
  });

  it("funciona con otro paso de rueda", async () => {
    const game = new FakeGame({ levels: [...Array(30).fill(25), 5], pxPerNotch: 160 });
    const r = await run(game);
    expect(r.echoes).toHaveLength(30);
    expect(r.stopReason).toBe("not-max-level");
  });

  it("para al final de la lista si todos son +25", async () => {
    const game = new FakeGame({ levels: Array(27).fill(25) });
    const r = await run(game);
    expect(r.echoes).toHaveLength(27);
    expect(r.stopReason).toBe("end-of-list");
  });

  it("se puede cancelar en cualquier momento (A6)", async () => {
    const ctrl = new AbortController();
    let clicks = 0;
    const game = new FakeGame({
      levels: Array(60).fill(25),
      onAction: (g) => {
        if (g.clicks.length !== clicks && (clicks = g.clicks.length) === 8) ctrl.abort();
      },
    });
    const r = await run(game, { signal: ctrl.signal });
    expect(r.stopReason).toBe("cancelled");
    expect(r.echoes.length).toBeLessThanOrEqual(8);
    expect(game.clicks).toHaveLength(8); // no hace nada más tras cancelar
  });

  it("si se activa, cancela cuando el usuario mueve el ratón (A6)", async () => {
    const game = new FakeGame({
      levels: Array(60).fill(25),
      onAction: (g) => {
        if (g.clicks.length === 5) g.cursorPos = { x: 10, y: 10 };
      },
    });
    const r = await run(game, { cursorTolerance: 40 });
    expect(r.stopReason).toBe("user-input");
    expect(game.clicks).toHaveLength(5);
  });
});

describe("tecla de cancelar", () => {
  it("Esc/F8 cancela (A6)", async () => {
    const game = new FakeGame({ levels: Array(60).fill(25) });
    let calls = 0;
    const driver = Object.assign(Object.create(game), {
      cancelRequested: async () => ++calls > 1 && game.clicks.length >= 3,
    });
    const r = await scanEchoes(driver, { recognize: async (img) => game.recognizeSelected(img) });
    expect(r.stopReason).toBe("cancelled");
    expect(game.clicks).toHaveLength(3);
  });
});

describe("primer plano", () => {
  it("no mueve el ratón ni hace clic si el juego no está delante", async () => {
    const game = new FakeGame({ levels: Array(10).fill(25) });
    const driver = Object.assign(Object.create(game), {
      gameInForeground: async () => ({ ok: false, other: "chrome | Google" }),
    });
    const r = await scanEchoes(driver, { recognize: async (img) => game.recognizeSelected(img) });
    expect(r.stopReason).toBe("focus-lost");
    expect(r.message).toMatch(/chrome/);
    expect(game.clicks).toHaveLength(0);
  });

  it("para en cuanto el juego deja de estar delante", async () => {
    const game = new FakeGame({ levels: Array(30).fill(25) });
    const driver = Object.assign(Object.create(game), {
      gameInForeground: async () => ({ ok: game.clicks.length < 4 }),
    });
    const r = await scanEchoes(driver, { recognize: async (img) => game.recognizeSelected(img) });
    expect(r.stopReason).toBe("focus-lost");
    expect(game.clicks).toHaveLength(4);
  });

  it("no ignora el ratón por defecto: el juego puede recolocar el cursor", async () => {
    const game = new FakeGame({
      levels: [...Array(8).fill(25), 0],
      onAction: (g) => {
        g.cursorPos = { x: 960, y: 540 };
      },
    });
    const r = await run(game);
    expect(r.stopReason).toBe("not-max-level");
    expect(r.echoes).toHaveLength(8);
  });
});

describe("clics que no llegan al juego", () => {
  it("no se queda leyendo el mismo echo: reintenta una vez y para con un aviso", async () => {
    const game = new FakeGame({ levels: Array(30).fill(25) });
    game.selected = 0; // el juego abre Echoes con el primero seleccionado
    const driver = Object.assign(Object.create(game), {
      click: async (x: number, y: number) => {
        game.clicks.push({ x, y }); // el juego no se entera del clic
      },
    });
    const r = await scanEchoes(driver, { recognize: async (img) => game.recognizeSelected(img) });
    expect(r.stopReason).toBe("error");
    expect(r.message).toMatch(/Clicks are not reaching/);
    expect(r.echoes).toHaveLength(1);
    expect(game.clicks.length).toBeLessThanOrEqual(3);
  });
});
