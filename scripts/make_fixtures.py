#!/usr/bin/env python3
"""Regenerates the deterministic receipt fixtures used by unit and browser tests.

Outputs (all committed, so contributors do not need Pillow to run the tests):
  e2e/fixtures/sample-receipt.png   rendered receipt image (OCR test)
  e2e/fixtures/sample-receipt.txt   same receipt as plain text
  e2e/fixtures/sample-items.csv     CSV with description/qty/amount columns
  e2e/fixtures/sample-receipt.pdf   PDF with a real text layer
  e2e/fixtures/scanned-receipt.pdf  PDF containing only the rendered image (needs OCR)
  public/samples/sample-receipt.png copy used by the "Try the sample receipt" button

Requires Pillow (pip install pillow) and a monospace font; macOS Menlo/Courier or DejaVu Sans Mono.
"""
import os
import zlib
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

LINES = [
    ("GREENFIELD MARKET", "c"),
    ("128 Orchard Lane", "c"),
    ("Tel: 555-0142", "c"),
    ("", ""),
    ("Date: 14/03/2026  10:42", "l"),
    ("Receipt #00481", "l"),
    ("--------------------------------", "l"),
    ("Organic Bananas             3.20", "l"),
    ("2 x Oat Milk 1L             6.40", "l"),
    ("Free Range Eggs             4.80", "l"),
    ("Cheddar Cheese              7.25", "l"),
    ("Sparkling Water             2.10", "l"),
    ("--------------------------------", "l"),
    ("SUBTOTAL                   23.75", "l"),
    ("GST 9%                      2.14", "l"),
    ("TOTAL                      25.89", "l"),
    ("--------------------------------", "l"),
    ("VISA ****1234              25.89", "l"),
    ("", ""),
    ("Thank you for shopping!", "c"),
]


def find_font(size):
    candidates = [
        ("/System/Library/Fonts/Menlo.ttc", 0),
        ("/System/Library/Fonts/Courier.ttc", 0),
        ("/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf", 0),
    ]
    for path, index in candidates:
        if os.path.exists(path):
            return ImageFont.truetype(path, size, index=index)
    return ImageFont.load_default()


def render_png(path):
    font = find_font(30)
    width, pad, line_h = 720, 40, 46
    height = pad * 2 + line_h * len(LINES)
    img = Image.new("RGB", (width, height), (255, 255, 255))
    draw = ImageDraw.Draw(img)
    for i, (text, align) in enumerate(LINES):
        if not text:
            continue
        w = draw.textlength(text, font=font)
        x = (width - w) / 2 if align == "c" else pad
        draw.text((x, pad + i * line_h), text, fill=(20, 20, 20), font=font)
    img.save(path, optimize=False)
    return img


def write_txt(path):
    with open(path, "w") as f:
        f.write("\n".join(t for t, _ in LINES) + "\n")


def write_csv(path):
    rows = [
        "merchant,date,description,qty,amount",
        "Greenfield Market,2026-03-14,Organic Bananas,1,3.20",
        "Greenfield Market,2026-03-14,Oat Milk 1L,2,6.40",
        "Greenfield Market,2026-03-14,Free Range Eggs,1,4.80",
        "Greenfield Market,2026-03-14,Cheddar Cheese,1,7.25",
        "Greenfield Market,2026-03-14,Sparkling Water,1,2.10",
    ]
    with open(path, "w") as f:
        f.write("\n".join(rows) + "\n")


def pdf_escape(s):
    return s.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def write_text_pdf(path):
    """Hand-written single-page PDF with Courier text so the text layer is deterministic."""
    cmds = ["BT", "/F1 11 Tf", "14 TL", "56 780 Td"]
    for text, _ in LINES:
        cmds.append(f"({pdf_escape(text)}) Tj T*")
    cmds.append("ET")
    stream = "\n".join(cmds).encode("latin-1")
    objs = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 420 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>",
        b"<< /Length " + str(len(stream)).encode() + b" >>\nstream\n" + stream + b"\nendstream",
    ]
    out = bytearray(b"%PDF-1.4\n")
    offsets = []
    for i, body in enumerate(objs, start=1):
        offsets.append(len(out))
        out += f"{i} 0 obj\n".encode() + body + b"\nendobj\n"
    xref = len(out)
    out += f"xref\n0 {len(objs) + 1}\n".encode() + b"0000000000 65535 f \n"
    for off in offsets:
        out += f"{off:010d} 00000 n \n".encode()
    out += f"trailer\n<< /Size {len(objs) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode()
    with open(path, "wb") as f:
        f.write(out)


def write_scanned_pdf(path, img):
    """PDF holding only a Flate-compressed RGB image: no text layer, so it exercises the OCR fallback."""
    w, h = img.size
    raw = zlib.compress(img.tobytes(), 9)
    pw, ph = 420.0, 420.0 * h / w
    content = f"q {pw} 0 0 {ph} 0 0 cm /Im0 Do Q".encode()
    objs = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {pw} {ph}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>".encode(),
        f"<< /Type /XObject /Subtype /Image /Width {w} /Height {h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /Length {len(raw)} >>\nstream\n".encode() + raw + b"\nendstream",
        f"<< /Length {len(content)} >>\nstream\n".encode() + content + b"\nendstream",
    ]
    out = bytearray(b"%PDF-1.4\n")
    offsets = []
    for i, body in enumerate(objs, start=1):
        offsets.append(len(out))
        out += f"{i} 0 obj\n".encode() + body + b"\nendobj\n"
    xref = len(out)
    out += f"xref\n0 {len(objs) + 1}\n".encode() + b"0000000000 65535 f \n"
    for off in offsets:
        out += f"{off:010d} 00000 n \n".encode()
    out += f"trailer\n<< /Size {len(objs) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode()
    with open(path, "wb") as f:
        f.write(out)


def main():
    fx = os.path.join(ROOT, "e2e", "fixtures")
    os.makedirs(fx, exist_ok=True)
    os.makedirs(os.path.join(ROOT, "public", "samples"), exist_ok=True)
    img = render_png(os.path.join(fx, "sample-receipt.png"))
    img.save(os.path.join(ROOT, "public", "samples", "sample-receipt.png"))
    write_txt(os.path.join(fx, "sample-receipt.txt"))
    write_csv(os.path.join(fx, "sample-items.csv"))
    write_text_pdf(os.path.join(fx, "sample-receipt.pdf"))
    write_scanned_pdf(os.path.join(fx, "scanned-receipt.pdf"), img)
    print("fixtures written")


if __name__ == "__main__":
    main()
