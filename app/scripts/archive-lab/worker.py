"""Single-use worker. No database, paths or image output in the protocol."""
import hashlib
import io
import json
from pathlib import Path
import sys
from PIL import Image

source = Path(__file__).with_name("core.py").read_bytes()
digest = hashlib.sha256(source).hexdigest()
if digest != "041cda8e4f2c40179aa47b48038473a0aca2d8a76a82afad7c5092ceb72fe083":
    raise ValueError("M5 version mismatch")

sys.path.insert(0, str(Path(__file__).parent))
import core
data = sys.stdin.buffer.read(12 * 1024 * 1024 + 1)
if len(data) > 12 * 1024 * 1024:
    raise ValueError("too large")
with Image.open(io.BytesIO(data)) as image:
    w, h = image.size
    if (image.format not in ("JPEG", "PNG") or getattr(image, "n_frames", 1) != 1
            or w*h > 24000000 or min(w, h) < 64 or max(w, h) > 5*min(w, h)):
        raise ValueError("unsupported")
    image.verify()

import grid_adapter
changes = grid_adapter.attach(core)
meta = {}
im, turn, xs, bands, rows, notes = core.parse(io.BytesIO(data), metadata=meta)
if id(xs) in changes:
    if not rows:
        im, turn, xs, bands, rows, notes = core.parse(io.BytesIO(data), turn=2, metadata=meta)
    if rows:
        notes = ["竖线重检，请复核列位 " + note for note in notes]
if not rows:
    raise ValueError("no text")
result = dict(v=1, job=sys.argv[1], sha=hashlib.sha256(data).hexdigest(),
              engine=digest, turn=int(turn), angle=float(meta.get("deskew", 0)),
              width=im.shape[1], height=im.shape[0], xs=list(map(int, xs)),
              bands=[[int(a), int(b)] for a, b in bands],
              headings=core.headers(len(xs)-1, xs) if xs else ["文本待核"],
              rows=rows, warnings=[(note + " " + core.validate(row, xs)).strip()
                                   if xs else note for row, note in zip(rows, notes)])
sys.stdout.buffer.write(json.dumps(result, ensure_ascii=False, allow_nan=False).encode())




