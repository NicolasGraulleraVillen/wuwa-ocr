# Contributing

Thanks for helping to improve WuWa OCR. Bug reports and pull requests are both welcome.

## Reporting a problem

Open an issue with what you did, what the program printed, your game language and resolution. A screenshot of the Echoes screen helps a lot. **Black out your UID (bottom right corner) and anything else personal before attaching it.**

## Setup

You need [Node.js](https://nodejs.org) 24 or newer and Git. Building the `.exe` requires Windows; tests and type checking work anywhere Node runs.

```bash
git clone https://github.com/NicolasGraulleraVillen/wuwa-ocr
cd wuwa-ocr
npm ci
```

## Commands

| Command | What it does |
| --- | --- |
| `npm test` | Runs the tests (they OCR the sample screenshots, no game needed) |
| `npm run typecheck` | Type checks the source and scripts |
| `npm start` | Runs the program from source (Windows, with the game open) |
| `npm start -- --test <screenshot.png>` | Reads one echo from a screenshot and prints it |
| `npm run accuracy` | Regenerates [docs/ACCURACY.md](docs/ACCURACY.md) |
| `npm run build` | Creates `dist-ocr/WuWa-OCR.exe` and, on Windows, `WuWa-OCR.zip` |

## Project layout

```
ocr-app/          Console program: entry point, export file format, .exe packaging
src/ocr/          The OCR itself
  importer.ts       entry point: finds the game and runs the whole import
  scanner.ts        clicks through the echo grid and scrolls it
  grid.ts           grid geometry and scroll measurement
  layout.ts         where each element is on the Echoes screen
  readEcho.ts       reads the text of the detail panel
  recognize.ts      turns that text into an echo
  setIcons.ts       recognises the sonata set from its icon
  rules.ts          checks the values against the game rules
  reconcile.ts      makes name, cost and set agree
  labels.ts         stat labels in Spanish and English
  language.ts       echo and character names in each game language
  engine.ts         text recognition (Tesseract)
  platform/         Windows screen capture and mouse control (PowerShell)
  data/             name lists and set icon templates
src/data/game/    Game data: echoes, sonata sets, stat values
src/domain/       Shared types
scripts/          Development scripts
tests/            Vitest tests
samples/          Screenshots used by the tests
docs/             Accuracy report
```

## Things to know

- Everything the user sees, and all code, comments and documentation, is in English.
- The Spanish strings in `labels.ts`, `readEcho.ts` and the data files are what the Spanish game shows. Don't translate them.
- The export file stores echo and character names in Spanish, whatever the game language, because that is what the website imports. Changing the format (`ocr-app/export.ts`) needs a matching change on the website.
- The program must only read the screen and send mouse input. Changes that read or modify the game's memory or files will not be accepted.

## Adding a sample screenshot

1. Take a 16:9 screenshot of the Echoes screen with one echo selected.
2. Black out your UID and anything else personal.
3. Save it in `samples/ocr/` (Spanish game) or `samples/ocr-en/` (English game).
4. For Spanish captures, add an entry to `samples/ocr/expected.json` with the values typed by hand. `tests/ocr/samples.test.ts` picks it up automatically.
5. If it reproduces a bug, add a test to `tests/ocr/regressions.test.ts`.

## Adding a new echo or sonata set

- Echoes and sets live in `src/data/game/`, with names in Spanish and English. Spanish names also go in `src/ocr/data/known-names.json`; new characters also go in `character-names-en.json`.
- A new set needs its icon: add a square cell at the end of the strip `src/ocr/data/set-icons.png` (same size as the others) and its Spanish name at the same position in `set-icons.json`.

## Pull requests

1. Fork the repository and create a branch from `main`.
2. Keep each pull request about one thing.
3. Run `npm test` and `npm run typecheck`.
4. Open the pull request and describe what changes and how you checked it. If you could not try it with the game open, say so.
