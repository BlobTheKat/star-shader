#!/usr/bin/env python3
"""Builds the MTSDF atlases the UI's text and icons are drawn from, for Gamma's Font().chlumsky().

    python3 raw/make-fonts.py

fonts/ubuntu/ is the atlas of Ubuntu-Regular.ttf there, and fonts/mono/, for code, of AnkaCoder-r.ttf. fonts/icons/ is the SVGs in raw/icons (a 24x24 viewBox, any
shapes and strokes): picosvg flattens each into filled paths, skia-pathops merges those into one outline
(as overlaps can leave seams), and they become the characters of a font from U+E000, in file name order,
with Ubuntu's metrics, centered on its capitals, so they can go in a line of its text. names.json has each
icon's character by its file name.

Needs fontTools and picosvg (which brings skia-pathops), and msdf-atlas-gen on the PATH, or at
$MSDF_ATLAS_GEN.
"""

import json, os, subprocess, tempfile
from pathlib import Path
import pathops
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.t2CharStringPen import T2CharStringPen
from fontTools.pens.transformPen import TransformPen
from fontTools.svgLib.path import parse_path
from fontTools.ttLib import TTFont
from picosvg.svg import SVG

ROOT = Path(__file__).resolve().parent.parent
TEXT = ROOT / "fonts/ubuntu/Ubuntu-Regular.ttf"
MONO = ROOT / "fonts/mono/AnkaCoder-r.ttf"
TOOL = os.environ.get("MSDF_ATLAS_GEN", "msdf-atlas-gen")

# ASCII and Latin-1, then Œ œ, curly quotes, a bullet, an ellipsis, ‹ › and a minus, and en and em dashes,
# which Anka/Coder doesn't have
CHARS = "[0x20, 0x7e], [0xa0, 0xff], 0x152, 0x153, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2026, 0x2039, 0x203a, 0x2212"
DASHES = ", 0x2013, 0x2014"
FIRST = 0xE000
ICON = 1.1 # an icon's height, in ems
SLIVER = .05 # in an icon's own units, squared

def atlas(font, name, chars, *more):
	out = ROOT / "fonts" / name
	out.mkdir(parents=True, exist_ok=True)
	# The distance reaches 12 pixels of 64 (.1875 ems) either side of edges. Ubuntu Bold's are .03 ems further
	# out than Regular's, and Light's .015 further in, so one atlas does for any weight, with room for glows
	subprocess.run([TOOL, "-font", str(font), "-type", "mtsdf", "-size", "64", "-pxrange", "24", "-yorigin", "bottom",
		"-chars", chars, *more, "-json", str(out / "index.json"), "-imageout", str(out / "atlas.png")], check=True)

# Ubuntu's license asks for a changed version, as an atlas is, to be named so, and Anka/Coder's for one not to
# have its name
atlas(TEXT, "ubuntu", CHARS + DASHES, "-fontname", "Ubuntu derivative Star Editor")
atlas(MONO, "mono", CHARS, "-fontname", "Star Editor Mono")

text = TTFont(TEXT)
UPM, ASCENT, DESCENT = text["head"].unitsPerEm, text["hhea"].ascent, text["hhea"].descent
CAPITALS = text["glyf"][text.getBestCmap()[ord("H")]].yMax
SIZE = round(ICON * UPM)
BOTTOM = CAPITALS / 2 - SIZE / 2

svgs = sorted((ROOT / "raw/icons").glob("*.svg"))
names = [svg.stem for svg in svgs]
charstrings, advances = {".notdef": T2CharStringPen(SIZE, None).getCharString()}, {".notdef": (SIZE, 0)}
for svg, name in zip(svgs, names):
	pico = SVG.parse(svg).topicosvg()
	x, y, w, h = pico.view_box()
	scale = SIZE / h
	paths = []
	for shape in pico.shapes():
		path = pathops.Path()
		parse_path(shape.d, path.getPen())
		paths.append(path)
	pen = T2CharStringPen(SIZE, None)
	outline = pathops.Path()
	pathops.union(paths, outline.getPen())
	# Merging can leave slivers with next to no area, which would show as lines
	whole = pathops.Path()
	for contour in outline.contours:
		if abs(contour.area) > SLIVER: contour.draw(whole.getPen())
	# SVG's y points down
	whole.draw(TransformPen(pen, (scale, 0, 0, -scale, -x * scale, BOTTOM + (y + h) * scale)))
	charstrings[name] = pen.getCharString()
	advances[name] = (SIZE, 0)

fb = FontBuilder(UPM, isTTF=False)
fb.setupGlyphOrder([".notdef"] + names)
fb.setupCharacterMap({FIRST + i: name for i, name in enumerate(names)})
fb.setupCFF("StarEditorIcons", {"FullName": "Star Editor Icons"}, charstrings, {})
fb.setupHorizontalMetrics(advances)
fb.setupHorizontalHeader(ascent=ASCENT, descent=DESCENT)
fb.setupNameTable({"familyName": "Star Editor Icons", "styleName": "Regular"})
fb.setupOS2(sTypoAscender=ASCENT, sTypoDescender=DESCENT, usWinAscent=ASCENT, usWinDescent=-DESCENT)
fb.setupPost()
with tempfile.TemporaryDirectory() as tmp:
	font = Path(tmp) / "icons.otf"
	fb.save(font)
	atlas(font, "icons", f"[{FIRST:#x}, {FIRST + len(names) - 1:#x}]")
# Escaped, as they show as nothing in an editor
(ROOT / "fonts/icons/names.json").write_text(json.dumps({name: chr(FIRST + i) for i, name in enumerate(names)}, indent="\t") + "\n")
print(f"{len(names)} icons: {', '.join(names)}")
