# WuWa OCR

A small Windows console program that reads your Wuthering Waves echoes from the game screen and saves them to a `.json` file, which you then import into the AmyLab optimizer (**Echoes → Import file**).

## What you need

- **Windows 10 or 11** (64-bit).
- **Wuthering Waves** on PC, with the game text in **English or Spanish**.
- The game in a **16:9** resolution (1920x1080 is what has been tested), fullscreen or borderless.
- Nothing else to install: no Node, Python or OCR software. PowerShell, which the program uses to control the mouse, already comes with Windows.
- Administrator rights **only if your game runs as administrator** (many launchers open it that way).

## Download

Get `WuWa-OCR.zip` from the [latest release](https://github.com/NicolasGraulleraVillen/wuwa-ocr/releases/latest) and unzip it into any folder. There is no installer: the program is `WuWa-OCR.exe`.

The `.exe` is not code-signed, so Windows SmartScreen may warn you the first time. Choose **More info → Run anyway** if you trust this repository.

## How to use it

1. Open the game and go to the **Echoes** screen.
2. Sort the echoes by **Level**, highest first, and leave the first one selected.
3. Run `WuWa-OCR.exe` and press Enter.
4. Choose your game language (Enter = English, 2 = Spanish).
5. Don't touch the mouse or keyboard while it works. It clicks through your echoes one by one and stops at the first one that is not +25 (that one is not imported).
6. When it finishes, an `echoes-YYYY-MM-DD_HHMM.json` file is saved next to the program.
7. In AmyLab, open the **Echoes** tab, click **Import file** and pick that `.json`.

Press **Esc** or **F8** at any time to cancel. The echoes already read are still saved.

If the game runs as administrator and the program doesn't, it tells you and offers to restart itself as administrator (answer `y`). You can also right-click `WuWa-OCR.exe` → **Run as administrator**.

Echoes shown in yellow with ⚠ have a reading that doesn't match the game's data. Check them on the website after importing.

## Options

Run these from a terminal, in the program's folder:

| Option | What it does |
| --- | --- |
| `--all` | Also imports echoes that are not +25 (reads the whole list) |
| `--game-lang en` / `--game-lang es` | Sets the game language without asking |
| `--out <folder>` | Saves the `.json` somewhere else |
| `--test <screenshot.png>` | Reads one echo from a screenshot and prints it, to check it works |
| `--help` | Shows the help |

## Troubleshooting

| Message or problem | What to do |
| --- | --- |
| *Wuthering Waves window not found* | Open the game before pressing Enter. |
| *The game is at …; the OCR needs a 16:9 resolution* | Change the game's resolution to 16:9. |
| *The Echoes screen is not visible* | Open Echoes with one echo selected, fullscreen or borderless. |
| *Clicks are not reaching the game* | Run the program as administrator. |
| *The game did not come to the foreground* | Click on the game window when asked. |
| Many echoes marked ⚠ | Check the game language you chose. English has been tested with fewer screenshots than Spanish. |

## Privacy and safety

The program only captures the game window and simulates mouse clicks and scrolling. It does not read or change the game's memory or files, and it does not send anything over the internet.

This is a fan project, not affiliated with or endorsed by Kuro Games. Automating input may be restricted by the game's terms of use; use it at your own risk.

## Development

Want to report a bug or send a pull request? See [CONTRIBUTING.md](CONTRIBUTING.md).

You need Node.js 24.

```bash
npm install
npm test          # tests with sample screenshots (accuracy in docs/ACCURACY.md)
npm run typecheck
npm run build     # on Windows, creates dist-ocr/WuWa-OCR.zip
```

## License

The code is released under the [MIT License](LICENSE). Wuthering Waves, its names, game data and images belong to Kuro Games and are not covered by it.
