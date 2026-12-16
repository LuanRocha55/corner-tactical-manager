"""Gera os temas das competições a partir de build_tools/competition_themes.json.

Saídas (rode na raiz do projeto: python build_tools/gen_competition_themes.py):
  assets/competitions/<id>.webp   fundo da faixa, desenho original no espírito de cada competição
  css/competitionThemes.css       cores (--comp-1/--comp-2) e imagem de cada tema
  script/ui/competitionThemeMap.js  nome exibido -> id do tema

Imagens desenhadas aqui (sem logotipo, troféu, fonte ou arte oficial): funcionam offline.
Sorteio só de desenho, com semente fixa por id (Python, fora do jogo).
"""
import json
import math
import os
import random

from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
W, H = 1920, 128
S = 2  # supersample
WS, HS = W * S, H * S


def rgb(h):
    h = h.lstrip("#")
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def mix(a, b, t):
    return tuple(round(a[i] * (1 - t) + b[i] * t) for i in range(3))


def base_gradient(c1):
    """Tom da competição: mais claro à esquerda, mais escuro à direita, com brilho suave."""
    img = Image.new("RGB", (WS, HS))
    px = img.load()
    light, dark = mix(c1, (255, 255, 255), 0.12), mix(c1, (0, 0, 0), 0.45)
    for x in range(WS):
        col = mix(light, dark, x / WS)
        for y in range(HS):
            px[x, y] = col
    glow = Image.new("L", (WS, HS), 0)
    ImageDraw.Draw(glow).ellipse((-WS * 0.1, -HS * 1.2, WS * 0.45, HS * 1.6), fill=90)
    glow = glow.filter(ImageFilter.GaussianBlur(HS * 0.6))
    return Image.composite(Image.new("RGB", (WS, HS), mix(c1, (255, 255, 255), 0.35)), img, glow)


def ink(c2, a):
    # O véu escuro tira ~70% do contraste da imagem: o desenho sai forte para continuar visível.
    return c2 + (min(255, round(a * 2.4)),)


def m_stars(d, r, c1, c2):
    # Céu de estrelas: muitas pequenas, poucas maiores com brilho.
    for _ in range(420):
        x, y = r.uniform(0, WS), r.uniform(0, HS)
        s = r.choice([3, 4, 4, 5, 6, 7])
        d.ellipse((x - s, y - s, x + s, y + s), fill=ink(c2, r.randint(60, 200)))
    for _ in range(55):
        x, y, s = r.uniform(0, WS), r.uniform(0, HS), r.uniform(16, 30)
        pts = []
        for k in range(10):
            ang = -math.pi / 2 + k * math.pi / 5
            rad = s if k % 2 == 0 else s * 0.42
            pts.append((x + rad * math.cos(ang), y + rad * math.sin(ang)))
        d.polygon(pts, fill=ink(c2, r.randint(120, 230)))


def m_stripes(d, r, c1, c2):
    for x in range(-HS, WS + HS, 26):
        d.line((x, HS, x + HS, 0), fill=ink(c2, 70), width=5)


def m_vlines(d, r, c1, c2):
    for x in range(0, WS, 22):
        d.line((x, 0, x, HS), fill=ink(c2, 55 + (x // 22 % 3) * 25), width=3)


def m_arcs(d, r, c1, c2):
    cx, cy = WS * 0.92, HS * 1.1
    for rad in range(30, int(WS * 0.9), 34):
        d.ellipse((cx - rad, cy - rad, cx + rad, cy + rad), outline=ink(c2, 75), width=4)


def m_dots(d, r, c1, c2):
    for x in range(12, WS, 26):
        for y in range(12, HS, 26):
            d.ellipse((x - 4, y - 4, x + 4, y + 4), fill=ink(c2, 90))


def m_diamonds(d, r, c1, c2):
    s = 22
    for x in range(0, WS + s, s * 2):
        for y in range(0, HS + s, s * 2):
            ox = x + (s if (y // (s * 2)) % 2 else 0)
            d.polygon([(ox, y - s * 0.7), (ox + s * 0.7, y), (ox, y + s * 0.7), (ox - s * 0.7, y)], outline=ink(c2, 95), width=3)


def m_waves(d, r, c1, c2):
    for y0 in range(10, HS, 30):
        pts = [(x, y0 + 9 * math.sin(x / 40 + y0)) for x in range(0, WS + 10, 10)]
        d.line(pts, fill=ink(c2, 85), width=4)


def m_bracket(d, r, c1, c2):
    # Chaveamento: pares que se juntam em rodadas.
    for ox in range(0, WS, 230):
        for row in range(3):
            y1, y2 = 20 + row * 80, 56 + row * 80
            d.line([(ox + 10, y1), (ox + 70, y1), (ox + 70, y2), (ox + 10, y2)], fill=ink(c2, 95), width=4)
            d.line([(ox + 70, (y1 + y2) / 2), (ox + 130, (y1 + y2) / 2)], fill=ink(c2, 95), width=4)


def m_hexagons(d, r, c1, c2):
    s = 26
    hstep, vstep = s * 1.5, s * math.sqrt(3)
    col = 0
    x = 0.0
    while x < WS + s:
        y = 0.0 if col % 2 == 0 else vstep / 2
        while y < HS + s:
            pts = [(x + s * math.cos(math.pi / 3 * k), y + s * math.sin(math.pi / 3 * k)) for k in range(6)]
            d.polygon(pts, outline=ink(c2, 90), width=3)
            y += vstep
        x += hstep
        col += 1


def m_chevrons(d, r, c1, c2):
    for x in range(-60, WS, 48):
        d.line([(x, 10), (x + 40, HS / 2), (x, HS - 10)], fill=ink(c2, 80), width=6)


def m_rays(d, r, c1, c2):
    cx, cy = WS * 0.88, HS * 0.5
    for k in range(64):
        ang = k * math.pi * 2 / 64
        d.polygon([(cx, cy), (cx + 3000 * math.cos(ang), cy + 3000 * math.sin(ang)),
                   (cx + 3000 * math.cos(ang + 0.03), cy + 3000 * math.sin(ang + 0.03))], fill=ink(c2, 55))
    d.ellipse((cx - 50, cy - 50, cx + 50, cy + 50), fill=ink(c2, 120))


def m_grid(d, r, c1, c2):
    for x in range(0, WS, 40):
        d.line((x, 0, x, HS), fill=ink(c2, 50), width=2)
    for y in range(0, HS, 40):
        d.line((0, y, WS, y), fill=ink(c2, 50), width=2)
    for _ in range(40):
        x, y = r.randrange(0, WS, 40), r.randrange(0, HS, 40)
        d.rectangle((x, y, x + 40, y + 40), fill=ink(c2, 45))


def m_triangles(d, r, c1, c2):
    s = 48
    for x in range(-s, WS + s, s):
        for y in range(0, HS + s, s):
            up = (x // s + y // s) % 2 == 0
            pts = [(x, y + s), (x + s / 2, y), (x + s, y + s)] if up else [(x, y), (x + s / 2, y + s), (x + s, y)]
            d.polygon(pts, outline=ink(c2, 80), width=3, fill=ink(c2, 25 if r.random() < 0.2 else 0))


def m_tiles(d, r, c1, c2):
    # Azulejo: quadrados com flor de quatro pétalas.
    s = 128
    for x in range(0, WS, s):
        for y in range(0, HS, s):
            d.rectangle((x + 3, y + 3, x + s - 3, y + s - 3), outline=ink(c2, 70), width=4)
            cx, cy = x + s / 2, y + s / 2
            for dx, dy in ((0, -1), (1, 0), (0, 1), (-1, 0)):
                ex, ey = cx + dx * 28, cy + dy * 28
                d.ellipse((ex - 18, ey - 18, ex + 18, ey + 18), outline=ink(c2, 100), width=5)
            d.ellipse((cx - 8, cy - 8, cx + 8, cy + 8), fill=ink(c2, 120))


def m_crosshatch(d, r, c1, c2):
    # Xadrez escocês: faixas largas cruzadas e linhas finas.
    for x in range(0, WS, 90):
        d.rectangle((x, 0, x + 30, HS), fill=ink(c2, 35))
        d.line((x + 60, 0, x + 60, HS), fill=ink(c2, 90), width=3)
    for y in range(0, HS, 90):
        d.rectangle((0, y, WS, y + 30), fill=ink(c2, 35))
        d.line((0, y + 60, WS, y + 60), fill=ink(c2, 90), width=3)


def m_aurora(d, r, c1, c2):
    for k in range(5):
        y0 = HS * (0.2 + 0.15 * k)
        pts = [(x, y0 + 24 * math.sin(x / (180 + 40 * k) + k)) for x in range(0, WS + 20, 20)]
        d.line(pts, fill=ink(c2, 70 - k * 8), width=22 - k * 3)


def m_mountains(d, r, c1, c2):
    for layer, alpha in ((0, 50), (1, 85)):
        pts = [(0, HS)]
        x = 0
        while x < WS:
            pts.append((x, HS * (0.35 + 0.25 * layer) + r.uniform(-40, 30)))
            x += r.uniform(90, 200)
        pts += [(WS, HS * 0.6), (WS, HS)]
        d.polygon(pts, fill=ink(c2, alpha))


def m_circles(d, r, c1, c2):
    for _ in range(60):
        x, y, s = r.uniform(0, WS), r.uniform(0, HS), r.uniform(14, 60)
        d.ellipse((x - s, y - s, x + s, y + s), outline=ink(c2, r.randint(60, 120)), width=4)


def m_bands(d, r, c1, c2):
    # Faixas horizontais largas e finas, como bandeirolas.
    y = 0
    k = 0
    while y < HS:
        h = 34 if k % 2 == 0 else 10
        d.rectangle((0, y, WS, y + h), fill=ink(c2, 40 if k % 2 == 0 else 95))
        y += h + 14
        k += 1


def m_zigzag(d, r, c1, c2):
    for y0 in range(14, HS, 34):
        pts = [(x, y0 + (12 if (x // 24) % 2 else -12)) for x in range(0, WS + 24, 24)]
        d.line(pts, fill=ink(c2, 85), width=4)


def m_checks(d, r, c1, c2):
    s = 32
    for x in range(0, WS, s):
        for y in range(0, HS, s):
            if (x // s + y // s) % 2 == 0:
                d.rectangle((x, y, x + s, y + s), fill=ink(c2, 55))


MOTIFS = {k[2:]: v for k, v in globals().items() if k.startswith("m_")}


def render(theme):
    c1, c2 = rgb(theme["c1"]), rgb(theme["c2"])
    base = base_gradient(c1).convert("RGBA")
    layer = Image.new("RGBA", (WS, HS), (0, 0, 0, 0))
    MOTIFS[theme["motif"]](ImageDraw.Draw(layer), random.Random(theme["id"]), c1, c2)
    out = Image.alpha_composite(base, layer).convert("RGB")
    return out.resize((W, H), Image.LANCZOS)


def main():
    data = json.load(open(os.path.join(ROOT, "build_tools", "competition_themes.json"), encoding="utf-8"))
    themes = data["themes"]
    out_dir = os.path.join(ROOT, "assets", "competitions")
    os.makedirs(out_dir, exist_ok=True)
    css = [
        "/* Gerado por build_tools/gen_competition_themes.py a partir de competition_themes.json. Não edite à mão. */",
        "/* Tema de cada competição: --comp-1 (tom), --comp-2 (texto claro) e a imagem da faixa. */",
    ]
    names = {}
    total = 0
    for t in themes:
        assert t["motif"] in MOTIFS, t
        path = os.path.join(out_dir, f"{t['id']}.webp")
        img = render(t)
        # WebP otimizado: baixa a qualidade só até caber em 48 KB.
        for q in (72, 64, 56, 48, 40):
            img.save(path, "WEBP", quality=q, method=6)
            if os.path.getsize(path) <= 48 * 1024:
                break
        total += os.path.getsize(path)
        css.append(
            f'[data-comp-theme="{t["id"]}"] {{ --comp-1: {t["c1"]}; --comp-2: {t["c2"]}; '
            f'--comp-img: url("../assets/competitions/{t["id"]}.webp"); }}'
        )
        for n in t["names"]:
            assert n not in names, f"nome repetido: {n}"
            names[n] = t["id"]
    open(os.path.join(ROOT, "css", "competitionThemes.css"), "w", encoding="utf-8", newline="\n").write("\n".join(css) + "\n")
    js = (
        "// Gerado por build_tools/gen_competition_themes.py a partir de competition_themes.json. Não edite à mão.\n"
        "export const COMPETITION_THEME_BY_NAME = Object.freeze(" + json.dumps(names, ensure_ascii=False, indent=2) + ");\n"
    )
    open(os.path.join(ROOT, "script", "ui", "competitionThemeMap.js"), "w", encoding="utf-8", newline="\n").write(js)
    print(f"{len(themes)} temas, {len(names)} nomes, imagens {total // 1024} KB")


if __name__ == "__main__":
    main()
