"""Gera as imagens de site/src/arte a partir das HQs da estante.

Uso: python3 site/arte-fonte/gerar.py <pasta das capas> <pasta das páginas de Planeta Hulk nº 1> <pasta das telas do app>
Precisa do Pillow. As HQs não ficam no repositório.
"""
import json
import sys
from pathlib import Path
from PIL import Image, ImageChops, ImageDraw, ImageFilter

capas, paginas, telas = map(Path, sys.argv[1:4])
fonte = Path(__file__).resolve().parent.parent / 'src'
destino = fonte / 'arte'
destino.mkdir(exist_ok=True)


def abrir(arq):
    return Image.open(arq).convert('RGB')


def encaixar(im, w, h):
    """Corta no centro até a proporção pedida e redimensiona."""
    r = w / h
    if im.width / im.height > r:
        n = round(im.height * r); x = (im.width - n) // 2
        im = im.crop((x, 0, x + n, im.height))
    else:
        n = round(im.width / r); y = (im.height - n) // 2
        im = im.crop((0, y, im.width, y + n))
    return im.resize((w, h), Image.LANCZOS)


def salvar(im, nome, q=80):
    im.save(destino / f'{nome}.webp', quality=q, method=6)


# Gibi 3D: capa, miolo e última página de Planeta Hulk nº 1
for nome, n in {'capa': 0, 'p1': 5, 'p2': 6, 'p3': 19, 'p4': 20, 'p5': 25}.items():
    salvar(encaixar(abrir(paginas / f'{n:02}.jpeg'), 900, 1384), nome, 78)

# Balão a balão: a página e cada balão recortado no contorno, com o dobro do tamanho
pag = abrir(paginas / '10.jpeg')
salvar(pag.resize((1200, 1845), Image.LANCZOS), 'pagina', 80)
baloes = []
sementes = [(1152, 184), (1284, 311), (1290, 668), (1261, 933), (1181, 1618)]
falas = ['O clã Wolverine foi derrotado!', 'Que aqueles que morrem, morram bem!', 'Saúdem os novos campeões...',
         '...O capitão e o demônio!', 'Toda glória ao deus Destino!']
claro = pag.convert('L').point(lambda v: 255 if v > 205 else 0)
for i, ((sx, sy), fala) in enumerate(zip(sementes, falas)):
    x, y = min(((x, y) for x in range(sx - 60, sx + 60) for y in range(sy - 40, sy + 40) if claro.getpixel((x, y)) == 255),
               key=lambda p: abs(p[0] - sx) + abs(p[1] - sy))
    m = claro.copy()
    ImageDraw.floodfill(m, (x, y), 128)
    m = m.point(lambda v: 255 if v == 128 else 0)
    x0, y0, x1, y1 = m.getbbox()
    caixa = (max(0, x0 - 12), max(0, y0 - 12), min(pag.width, x1 + 12), min(pag.height, y1 + 12))
    m = ImageChops.invert(m.crop(caixa))
    fora = Image.new('L', (m.width + 2, m.height + 2), 255)
    fora.paste(m, (1, 1))
    ImageDraw.floodfill(fora, (0, 0), 128)           # o que o lado de fora alcança não é balão; as letras são
    m = fora.point(lambda v: 0 if v == 128 else 255).crop((1, 1, m.width + 1, m.height + 1))
    m = m.filter(ImageFilter.MaxFilter(7))           # leva junto o traço preto
    dobro = (m.width * 2, m.height * 2)
    b = pag.crop(caixa).resize(dobro, Image.LANCZOS)
    b.putalpha(m.resize(dobro, Image.BICUBIC).filter(ImageFilter.GaussianBlur(1.2)))
    salvar(b, f'balao{i + 1}', 86)
    baloes.append({'x': caixa[0], 'y': caixa[1], 'w': m.width, 'h': m.height, 'fala': fala})
(fonte / 'baloes.json').write_text(json.dumps({'w': pag.width, 'h': pag.height, 'baloes': baloes}, ensure_ascii=False, indent=1) + '\n')

# Caixa de HQs
for h in json.loads((fonte / 'hqs.json').read_text()):
    salvar(encaixar(abrir(capas / f"{h['capa']}.jpg"), 520, 780), f"hq-{h['id']}", 80)

# Mural de capas atrás da abertura
nomes = '''sp3 040_X_Men av0 043_Anos 031_Universo Capitulo_02
Surfista_Prateado_014 069_Thors av6 029_V xm0 109_Capit
046_Guerras sp1 034_Guerras Cataclismo_Capitulo_02 032_Inum av2
014_Magneto 035_O_Velho 045_Gig 099_Guerras 021_Seda 097_Guerras'''.split()
l, a, v = 220, 334, 16
mural = Image.new('RGB', (6 * (l + v) - v, 4 * (a + v) - v), '#140e28')
for i, n in enumerate(nomes):
    mural.paste(encaixar(abrir(capas / f'{n}.jpg'), l, a), (i % 6 * (l + v), i // 6 * (a + v)))
salvar(mural, 'mural', 72)

# Telas do app
for nome, w in {'cel': 640, 'saga': 640, 'pc': 1800}.items():
    im = abrir(telas / f'{nome}.png')
    salvar(im.resize((w, round(im.height * w / im.width)), Image.LANCZOS), f'app-{nome}', 82)
