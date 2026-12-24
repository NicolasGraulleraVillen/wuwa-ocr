# WuWa OCR

Programa de Windows que lee tus echoes de Wuthering Waves de la pantalla del juego y los guarda en un fichero `.json`, para importarlos en WuWa Optimizer (**Echoes → Importar fichero**).

## Usarlo

1. Descarga `WuWa-OCR.zip` de [Releases](https://github.com/NicolasGraulleraVillen/wuwa-ocr/releases/latest) y descomprímelo. No se instala.
2. Abre el juego en español o inglés, en 16:9 (p. ej. 1920x1080), en la pantalla de **Echoes**, ordenada por **Nivel** de mayor a menor y con el primero seleccionado.
3. Ejecuta `WuWa-OCR.exe`, elige el idioma del juego (Intro = español) y pulsa Intro. Recorre los echoes solo y se para en el primero que no está a +25 (con `--todos` los lee todos).
4. Se guarda un `echoes-AAAA-MM-DD_HHMM.json` junto al programa.

**Esc** o **F8** cancelan en cualquier momento (o mover el ratón). Si el juego se abrió como administrador, el programa lo detecta y ofrece reiniciarse como administrador. Opciones: `--idioma es|en`, `--todos`, `--salida <carpeta>`, `--probar <captura.png>` y `--ayuda`.

El programa solo lee la pantalla y simula clics. No toca la memoria ni los ficheros del juego.

El inglés se ha probado solo con una captura generada (textos repintados), no con el juego real en inglés. Si algo se lee mal, los echoes salen marcados como dudosos.

## Desarrollo

Necesitas Node.js 24.

```bash
npm install
npm test          # tests con capturas de ejemplo (precisión en docs/ocr/ACCURACY.md)
npm run typecheck
npm run build     # genera dist-ocr/WuWa-OCR.zip
```
