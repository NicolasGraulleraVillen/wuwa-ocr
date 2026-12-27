# OCR accuracy

Generated with `npm run accuracy` on 2026-12-27 from 5 captures in `samples/ocr/` (Spanish client).

**Correct fields: 51/51 (100.0%).** Echoes read without any mistake: 5/5.

| Field | Correct | Accuracy |
| ----- | ------- | -------- |
| name | 5/5 | 100.0% |
| level | 5/5 | 100.0% |
| cost | 5/5 | 100.0% |
| set | 5/5 | 100.0% |
| main | 5/5 | 100.0% |
| secondary | 5/5 | 100.0% |
| substats | 16/16 | 100.0% |
| equipped | 5/5 | 100.0% |

| Capture | Fields | Doubtful | Time |
| ------- | ------ | -------- | ---- |
| echo_cost4_pabellon_25.png | 12/12 | no | 339 ms |
| echo_cost3_polilla_25.png | 12/12 | no | 264 ms |
| echo_cost1_junroca_25.png | 12/12 | no | 296 ms |
| echo_cost4_pabellon_05.png | 8/8 | no | 174 ms |
| echo_cost4_suhsin_00.png | 7/7 | no | 141 ms |

Mistakes:

- None.

Echo and character names are corrected against the game's name list (`src/ocr/data/known-names.json`). Set icon templates come from the game's sonata filter, not from these captures, so sets are measured on unseen data. With this few captures the figures are only indicative: more samples are welcome (see `CONTRIBUTING.md`).

Name/set consistency rules and tolerance to misreads are covered by tests (`tests/ocr/reconcile.test.ts`, `names.test.ts`, `regressions.test.ts`), not by this table.
