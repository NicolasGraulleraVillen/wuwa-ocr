# Roster por OCR: diseño (O6, sin implementar)

Objetivo: rellenar `RosterEntry` (`src/storage/userData.ts`: `level`, `sequence`, `weaponId`, `weaponLevel`, `weaponRank`) de cada personaje leyendo la pantalla, igual que ya se hace con los echoes, en vez de teclearlo a mano. **No se implementa**: faltan capturas de las pantallas del juego (solo hay las de Hiyuki en `samples/damage/`: ficha, dos de bonus y arma). Este documento fija qué capturar y qué leer para que el trabajo sea mecánico cuando lleguen.

## 1. Qué datos hacen falta y de dónde salen

| Campo | Pantalla | Zona | Lectura |
| ----- | -------- | ---- | ------- |
| Personaje | Cabecera de la ficha (Resonador) | Nombre grande arriba a la izquierda | Texto, corregido con la lista de personajes (`known-names.json`, `snapName`). El Errante puede llevar apodo: se deja lo leído |
| Nivel (1–90) | Ficha, junto al nombre («Nv. 90/90») | Línea bajo el nombre | Dígitos; el segundo número es el tope de ascensión (no se guarda, sirve de validación: nivel ≤ tope) |
| Secuencia (0–6) | Pantalla de Secuencia de resonancia | Nodos encendidos/apagados | **No es texto**: se cuentan nodos encendidos por brillo/color (6 posiciones fijas). Alternativa: leer «Secuencia N/6» si la pantalla lo muestra |
| Arma (nombre) | Ficha → pestaña Arma | Título del arma | Texto, corregido con la lista de armas (hay que generar `known-weapons` desde el datamine, igual que `extract-known-names.ts`) |
| Nivel del arma | Pestaña Arma | «Nv. 90/90» | Dígitos |
| Rango del arma (1–5) | Pestaña Arma | «Rango N» / estrellas de refinado | Dígito o conteo de segmentos encendidos |

Los datos que ya existen en `samples/damage/` (hoja de atributos y bonus) **no** hacen falta para el roster: sirven para validar la fórmula de daño. Lo único que se podría aprovechar es la hoja de atributos para una comprobación cruzada (ATQ/PS/DEF con el nivel leído), pero queda fuera de este diseño.

## 2. Pantallas a capturar (por personaje)

Resolución 16:9 a pantalla completa, como con los echoes. Por cada personaje, en este orden:

1. **Ficha / Atributos** (`roster_<personaje>_ficha.png`): nombre y nivel.
2. **Arma** (`roster_<personaje>_arma.png`): nombre, nivel y rango.
3. **Secuencia de resonancia** (`roster_<personaje>_secuencia.png`): nodos de secuencia.

Y una más, **una sola vez**, la **lista de personajes** (`roster_lista.png`): sirve para recorrer todos (cuadrícula de retratos) y para saber cuántos hay.

Para validar hacen falta como mínimo capturas de: 1 personaje de 5★ y 1 de 4★; un personaje a Secuencia 0, otro a una intermedia y otro a S6; armas de rango 1 y de rango 5; el Errante (nombre variable); un personaje sin arma equipada (si el juego lo permite). Con 8–10 personajes distintos ya se puede medir una precisión creíble. Cada captura lleva su entrada en `samples/ocr/roster-expected.json` (mismo esquema que `expected.json`: lo transcrito a mano).

## 3. Cómo se recorrería

Igual que los echoes (`scanner.ts`), reutilizando `ScanDriver` (captura, clic, rueda, cancelación, comprobación de primer plano):

1. Comprobar que se ve la lista de personajes (ancla de texto fija, como «COST» en echoes).
2. Para cada retrato de la cuadrícula: clic → abrir ficha → capturar (esperando a que la pantalla se estabilice con `settled`) → pestaña Arma → capturar → pestaña Secuencia → capturar → volver.
3. Parar al final de la lista (misma detección de «la lista ya no se mueve») o al cancelar (Esc/F8/botón).

Hay que fijar las coordenadas de las pestañas y del botón de volver (coordenadas relativas, como `layout.ts`) y si el juego conserva la última pestaña abierta (eso cambia el número de clics).

## 4. Piezas de código previstas (cuando haya capturas)

- `src/ocr/rosterLayout.ts`: zonas relativas de nombre, nivel, arma, nivel y rango del arma, nodos de secuencia.
- `src/ocr/readRoster.ts`: `readCharacterSheet`, `readWeaponTab`, `readSequenceTab` → `RawRosterReading` (con texto crudo y puntuaciones, como `RawEchoReading`).
- `src/ocr/recognizeRoster.ts`: corrección de nombres con listas conocidas, validación (nivel 1–90 y ≤ tope, secuencia 0–6, rango 1–5, nivel de arma coherente con el máximo de su rareza, el tipo de arma debe coincidir con el del personaje según el datamine) y `issues`/`doubtful` igual que `OcrEcho`.
- `scripts/ocr/extract-known-weapons.ts` (lista de armas del datamine) y `rosterImport` en `importer.ts`: devuelve `RosterEntry` por personaje con `doubtful`.
- Tests: `tests/ocr/roster.test.ts` con las capturas reales y `roster-expected.json`, y simulación de la lista con `FakeGame` ampliada.

## 5. Riesgos y decisiones abiertas

- **Secuencia no textual**: contar nodos por color es lo más frágil. Si el juego muestra un número («S3»), preferirlo; si no, validar el recuento con una segunda lectura (p. ej. nombre de la última secuencia desbloqueada).
- **Armas con nombre largo o cortado**: mismo problema que los echoes (título cortado); usar prefijo y el tipo de arma del personaje para desempatar, como el set desempata el nombre del echo.
- **Idioma**: solo cliente en español (como el resto del OCR).
- **Fusionar con lo que ya hay**: el roster leído es una propuesta; en la interfaz debe poder revisarse antes de sobrescribir lo que el usuario ya haya puesto a mano (misma filosofía que `doubtful` en los echoes).
- **Equipado de los echoes**: el campo «En uso: X» de cada echo ya da qué personaje lleva cada pieza; con el roster se podría validar que los nombres leídos existen y avisar de personajes con echoes pero sin entrada de roster.
