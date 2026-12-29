# screenshots/<o'lcham>/<til>/ dagi rasmlarni ko'rib chiqish uchun varaqlarga yig'adi: python scripts/contact-sheet.py
import glob, os
from PIL import Image, ImageDraw

for folder in sorted(glob.glob("screenshots/[0-9]*/*/")):
    files = sorted(glob.glob(folder + "*.png"))
    if not files:
        continue
    size, lang = folder.replace("\\", "/").rstrip("/").split("/")[-2:]
    for old in glob.glob(f"screenshots/varaq-{size}-{lang}-*.png"):
        os.remove(old)
    tw = 300
    for n, start in enumerate(range(0, len(files), 10), 1):
        tiles = []
        for f in files[start:start + 10]:
            im = Image.open(f).convert("RGB")
            tiles.append((os.path.basename(f)[:-4], im.resize((tw, round(im.height * tw / im.width)), Image.LANCZOS)))
        th = max(t.height for _, t in tiles) + 26
        sheet = Image.new("RGB", (5 * (tw + 14) + 14, ((len(tiles) + 4) // 5) * (th + 14) + 14), (120, 120, 130))
        draw = ImageDraw.Draw(sheet)
        for i, (name, tile) in enumerate(tiles):
            x, y = 14 + (i % 5) * (tw + 14), 14 + (i // 5) * (th + 14)
            draw.rectangle([x, y, x + tw, y + 24], fill=(0, 0, 0))
            draw.text((x + 6, y + 6), name, fill=(255, 255, 255))
            sheet.paste(tile, (x, y + 26))
        sheet.save(f"screenshots/varaq-{size}-{lang}-{n}.png")
