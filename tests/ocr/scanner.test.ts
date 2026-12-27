// The automatic walk, against a simulated screen.
import { describe, expect, it } from "vitest";
import { scanEchoes } from "../../src/ocr/scanner.ts";
import { FakeGame } from "./fakeGame.ts";

const run = (game: FakeGame, extra: Partial<Parameters<typeof scanEchoes>[1]> = {}) =>
  scanEchoes(game, { recognize: async (img) => game.recognizeSelected(img), ...extra });

describe("scanEchoes", () => {
  it("walks all the +25 echoes in order, scrolling down, and stops at the first that is not +25", async () => {
    const levels = [...Array(40).fill(25), 20, 25, 0];
    const game = new FakeGame({ levels, startOffset: 300 });
    const r = await run(game);
    expect(r.stopReason).toBe("not-max-level");
    expect(r.echoes.map((e) => e.name)).toEqual(levels.slice(0, 40).map((_, i) => `echo ${i}`));
    expect(r.stopEcho?.name).toBe("echo 40");
    expect(r.stopEcho?.level).toBe(20);
    // Every click lands on the next cell, without skips or repeats. There is one extra:
    // the echo that is not +25 is read while the next one is already being clicked.
    expect(game.clickedCells).toEqual(levels.slice(0, 42).map((_, i) => i));
  });

  it("reads each echo while already clicking the next one", async () => {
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

  it("with includeLowLevel it does not stop at the first non +25: it walks the whole list", async () => {
    const levels = [...Array(10).fill(25), 20, 15, 10, 5, 0, ...Array(8).fill(0)];
    const game = new FakeGame({ levels });
    const r = await run(game, { includeLowLevel: true });
    expect(r.stopReason).toBe("end-of-list");
    expect(r.echoes.map((e) => e.level)).toEqual(levels);
    expect(r.stopEcho).toBeUndefined();
  });

  it("without the option it still stops at the first non +25", async () => {
    const game = new FakeGame({ levels: [25, 25, 20, 25, 25] });
    const r = await run(game);
    expect(r.stopReason).toBe("not-max-level");
    expect(r.echoes).toHaveLength(2);
  });

  it("works with a different wheel step", async () => {
    const game = new FakeGame({ levels: [...Array(30).fill(25), 5], pxPerNotch: 160 });
    const r = await run(game);
    expect(r.echoes).toHaveLength(30);
    expect(r.stopReason).toBe("not-max-level");
  });

  it("stops at the end of the list when all are +25", async () => {
    const game = new FakeGame({ levels: Array(27).fill(25) });
    const r = await run(game);
    expect(r.echoes).toHaveLength(27);
    expect(r.stopReason).toBe("end-of-list");
  });

  it("can be cancelled at any time", async () => {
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
    expect(game.clicks).toHaveLength(8); // nothing else is done after cancelling
  });

  it("when enabled, cancels if the user moves the mouse", async () => {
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

describe("cancel key", () => {
  it("Esc/F8 cancels", async () => {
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

describe("foreground", () => {
  it("does not move the mouse or click when the game is not in front", async () => {
    const game = new FakeGame({ levels: Array(10).fill(25) });
    const driver = Object.assign(Object.create(game), {
      gameInForeground: async () => ({ ok: false, other: "chrome | Google" }),
    });
    const r = await scanEchoes(driver, { recognize: async (img) => game.recognizeSelected(img) });
    expect(r.stopReason).toBe("focus-lost");
    expect(r.message).toMatch(/chrome/);
    expect(game.clicks).toHaveLength(0);
  });

  it("stops as soon as the game is no longer in front", async () => {
    const game = new FakeGame({ levels: Array(30).fill(25) });
    const driver = Object.assign(Object.create(game), {
      gameInForeground: async () => ({ ok: game.clicks.length < 4 }),
    });
    const r = await scanEchoes(driver, { recognize: async (img) => game.recognizeSelected(img) });
    expect(r.stopReason).toBe("focus-lost");
    expect(game.clicks).toHaveLength(4);
  });

  it("does not watch the mouse by default: the game may move the cursor", async () => {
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

describe("clicks that do not reach the game", () => {
  it("does not keep reading the same echo: retries once and stops with a warning", async () => {
    const game = new FakeGame({ levels: Array(30).fill(25) });
    game.selected = 0; // the game opens Echoes with the first one selected
    const driver = Object.assign(Object.create(game), {
      click: async (x: number, y: number) => {
        game.clicks.push({ x, y }); // the game does not notice the click
      },
    });
    const r = await scanEchoes(driver, { recognize: async (img) => game.recognizeSelected(img) });
    expect(r.stopReason).toBe("error");
    expect(r.message).toMatch(/Clicks are not reaching/);
    expect(r.echoes).toHaveLength(1);
    expect(game.clicks.length).toBeLessThanOrEqual(3);
  });
});
