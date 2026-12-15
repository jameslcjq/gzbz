"""Frozen-compatible single-use OCR worker entry for packaged Electron resources."""
import hashlib
import io
import json
from pathlib import Path
import re
import sys
from PIL import Image

EXPECTED_CORE_SHA256 = "041cda8e4f2c40179aa47b48038473a0aca2d8a76a82afad7c5092ceb72fe083"

_ROSTER_KEYWORD_RE = re.compile(
    r"(专技|管理|工勤|技术工|普通工|见习|试用|本科|大专|硕士|博士|中专|高中|小计|合计|男|女|\d{1,2}级|\d{1,2}年)"
)
_YEAR_MONTH_RE = re.compile(r"(?:19|20)\d{2}[.\-/]\d{1,2}")
_HAN_NAME_RE = re.compile(r"^[\u4e00-\u9fa5]{2,4}$")


def _score_roster_rows(rows):
    if not rows:
        return 0
    score = 0
    for row in rows:
        row_has_name = False
        row_has_kw = False
        row_has_ym = False
        for idx, raw in enumerate(row):
            cell = str(raw or "").strip()
            if not cell:
                continue
            if idx <= 3 and _HAN_NAME_RE.match(cell) and not _ROSTER_KEYWORD_RE.search(cell):
                row_has_name = True
            if _ROSTER_KEYWORD_RE.search(cell):
                row_has_kw = True
            if _YEAR_MONTH_RE.search(cell):
                row_has_ym = True
        if row_has_name:
            score += 4
        if row_has_kw:
            score += 2
        if row_has_ym:
            score += 2
    return score


if getattr(sys, "frozen", False):
    base_dir = Path(sys.executable).resolve().parent
else:
    base_dir = Path(__file__).resolve().parent

core_path = base_dir / "core.py"
source = core_path.read_bytes()
digest = hashlib.sha256(source).hexdigest()
if digest != EXPECTED_CORE_SHA256:
    raise ValueError("M5 core.py SHA-256 mismatch")

sys.path.insert(0, str(base_dir))
import core
import grid_adapter

data = sys.stdin.buffer.read(12 * 1024 * 1024 + 1)
if len(data) > 12 * 1024 * 1024:
    raise ValueError("too large")
with Image.open(io.BytesIO(data)) as image:
    w, h = image.size
    if (
        image.format not in ("JPEG", "PNG")
        or getattr(image, "n_frames", 1) != 1
        or w * h > 24000000
        or min(w, h) < 64
        or max(w, h) > 5 * min(w, h)
    ):
        raise ValueError("unsupported")
    image.verify()

changes = grid_adapter.attach(core)
meta = {}
im, turn, xs, bands, rows, notes = core.parse(io.BytesIO(data), metadata=meta)
if id(xs) in changes:
    if not rows:
        im, turn, xs, bands, rows, notes = core.parse(io.BytesIO(data), turn=2, metadata=meta)
    if rows:
        notes = ["竖线重检，请复核列位 " + note for note in notes]
if xs and rows:
    base_score = _score_roster_rows(rows)
    if base_score < max(4, len(rows) * 2):
        meta_flip = {}
        im2, turn2, xs2, bands2, rows2, notes2 = core.parse(io.BytesIO(data), turn=2, metadata=meta_flip)
        if rows2 and _score_roster_rows(rows2) > base_score:
            im, turn, xs, bands, rows, notes, meta = im2, turn2, xs2, bands2, rows2, notes2, meta_flip
if not rows:
    raise ValueError("no text")

result = dict(
    v=1,
    job=sys.argv[1],
    sha=hashlib.sha256(data).hexdigest(),
    engine=digest,
    turn=int(turn),
    angle=float(meta.get("deskew", 0)),
    width=im.shape[1],
    height=im.shape[0],
    xs=list(map(int, xs)),
    bands=[[int(a), int(b)] for a, b in bands],
    headings=core.headers(len(xs) - 1, xs) if xs else ["文本待核"],
    rows=rows,
    warnings=[
        (note + " " + core.validate(row, xs)).strip() if xs else note
        for row, note in zip(rows, notes)
    ],
)
sys.stdout.buffer.write(json.dumps(result, ensure_ascii=False, allow_nan=False).encode("utf-8"))
