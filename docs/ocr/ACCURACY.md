# Precisión del OCR

Generado con `npm run ocr:accuracy` el 2026-12-05 sobre 5 capturas de `samples/ocr/` (cliente en español, 1920x1080).

**Campos correctos: 51/51 (100.0%).** Echoes leídos sin ningún error: 5/5.

| Campo | Correctos | Precisión |
| ----- | --------- | --------- |
| nombre | 5/5 | 100.0% |
| nivel | 5/5 | 100.0% |
| coste | 5/5 | 100.0% |
| set | 5/5 | 100.0% |
| principal | 5/5 | 100.0% |
| secundaria | 5/5 | 100.0% |
| subestadísticas | 16/16 | 100.0% |
| equipado | 5/5 | 100.0% |

| Captura | Campos | Dudoso | Tiempo |
| ------- | ------ | ------ | ------ |
| echo_cost4_pabellon_25.png | 12/12 | no | 467 ms |
| echo_cost3_polilla_25.png | 12/12 | no | 396 ms |
| echo_cost1_junroca_25.png | 12/12 | no | 393 ms |
| echo_cost4_pabellon_05.png | 8/8 | no | 215 ms |
| echo_cost4_suhsin_00.png | 7/7 | no | 161 ms |

Fallos:

- Ninguno.

Notas: el nombre del echo y del personaje se corrigen con la lista de nombres del datamine (`src/ocr/data/known-names.json`); sin esa corrección el nombre sale bien en 3/5 (falla la tilde de "Títeres"). Las plantillas de los iconos de set salen de otras capturas (el filtro de sonatas), no de estas, así que el set se mide con datos no vistos. Con solo 5 capturas la cifra es orientativa; conviene añadir más muestras a `samples/ocr/` con su entrada en `expected.json`.

## Reglas de coherencia con el catálogo (O1–O4)

Las 5 capturas no ejercitan los fallos de la importación real del usuario (177 echoes, 6 con nombre o set imposibles, 11 dudosos), así que esas reglas se miden con tests, no con esta tabla:

- **O1 nombre por set** (`tests/ocr/reconcile.test.ts`): «Fantasma: Constructo Guardia» con Resolución helada pasa a «Constructo Guardia» y al revés; se avisa en `issues`.
- **O2 set por catálogo** (mismo fichero): icono imposible para el echo → único set posible, o el de menor distancia entre los posibles; sin icono y un solo set posible, se deduce. Siempre con aviso.
- **Nombres cortados** (`tests/ocr/names.test.ts`): «León Neblinoso», «Flotán» y «Saurio Viridblaze» de coste 1 salen del coste leído, y con el set se desempata entre partes.
- **O4 tolerancia** (`tests/ocr/regressions.test.ts`): título «Habilidad de Eco» con una letra mal leída, recorte de líneas sobrantes poco fiables y nombres con letras sueltas al principio o al final.
- Con las reglas activas la precisión en las capturas sigue en 51/51 (los tests de `samples.test.ts` exigen además cero avisos).
