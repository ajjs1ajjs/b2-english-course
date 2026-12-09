import os
import pymupdf
from PIL import Image, ImageDraw

doc = pymupdf.open("dist/b2-course.pdf")
out = "tmp/sheets"
os.makedirs(out, exist_ok=True)
per = 9
cols = 3
dpi = 80

for start in range(0, doc.page_count, per):
    imgs = []
    for i in range(start, min(start + per, doc.page_count)):
        pix = doc[i].get_pixmap(dpi=dpi)
        imgs.append((i + 1, Image.frombytes("RGB", [pix.width, pix.height], pix.samples)))
    w, h = imgs[0][1].size
    rows = (len(imgs) + cols - 1) // cols
    sheet = Image.new("RGB", (cols * w, rows * h), "white")
    d = ImageDraw.Draw(sheet)
    for k, (num, im) in enumerate(imgs):
        x = (k % cols) * w
        y = (k // cols) * h
        sheet.paste(im, (x, y))
        d.rectangle([x, y, x + w - 1, y + h - 1], outline=(180, 180, 180))
        d.text((x + 6, y + 6), str(num), fill=(200, 0, 0))
    sheet.save(f"{out}/sheet-{start // per + 1:02d}.png", optimize=True)

print("sheets:", (doc.page_count + per - 1) // per)
