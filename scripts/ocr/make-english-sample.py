# Genera una captura de prueba en inglés: la captura real en español con los textos del panel
# repintados en inglés (Segoe UI, no la fuente del juego). Sustituir por capturas reales al tenerlas.
import json
from PIL import Image, ImageDraw, ImageFont

src = "samples/ocr/echo_cost4_pabellon_25.png"
im = Image.open(src).convert("RGB")
d = ImageDraw.Draw(im)
name = next(e["name"]["en"] for e in json.load(open("src/data/game/echoes.json", encoding="utf-8"))["echoes"]
            if e["name"]["es"] == "Pabellón de los Mil Títeres")

def erase(x0, y0, x1, y1, sample_x):
    for y in range(y0, y1):
        d.line([(x0, y), (x1, y)], fill=im.getpixel((sample_x, y)))

def text(x, y, s, size=28, color=(255, 255, 255)):
    d.text((x, y), s, font=ImageFont.truetype("C:/Windows/Fonts/seguisb.ttf", size), fill=color, anchor="lm")

erase(1316, 112, 1878, 172, 1310)
text(1327, 142, name, 34, (250, 230, 150))
erase(1363, 455, 1730, 700, 1745)
erase(1363, 700, 1730, 855, 1745)
for y, label in [(472, "Crit. DMG"), (517, "ATK"), (562, "ATK"), (607, "Basic Attack DMG Bonus"),
                 (653, "Resonance Skill DMG"), (686, "Bonus"), (731, "DEF"), (776, "Crit. Rate"), (843, "Echo Skill")]:
    text(1367, y, label)
erase(1362, 868, 1600, 905, 1610)
text(1366, 887, "Equipped by Suisui", 27, (250, 230, 150))
im.save("samples/ocr-en/synthetic_pavilion_25.png")
print(name)
