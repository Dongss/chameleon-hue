#!/usr/bin/env python3
"""Cut LXGW WenKai down to the characters the interface uses.

Writes the two woff2 files in fonts/. Run it again after changing any string in
index.html or i18n.js; characters outside the subset fall back to a system font.

    npm install --no-save @fontsource/lxgw-wenkai
    pip install fonttools brotli
    python3 tools/subset_font.py
"""
import pathlib
import string
import sys

from fontTools import subset
from fontTools.ttLib import TTFont

ROOT = pathlib.Path(__file__).resolve().parent.parent
SOURCE_DIR = ROOT / "node_modules" / "@fontsource" / "lxgw-wenkai" / "files"
SOURCES = {
    "wenkai-regular.woff2": "lxgw-wenkai-latin-500-normal.woff2",
    "wenkai-bold.woff2": "lxgw-wenkai-latin-700-normal.woff2",
}
TEXT_FILES = ["index.html", "i18n.js"]
# Characters the page can show that may not appear in the files above.
EXTRA = string.printable + "0123456789"


def collect_chars():
    chars = set(EXTRA)
    for name in TEXT_FILES:
        chars.update((ROOT / name).read_text(encoding="utf-8"))
    return {c for c in chars if c.isprintable() or c == " "}


def main():
    source_dir = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else SOURCE_DIR
    chars = collect_chars()
    out_dir = ROOT / "fonts"
    out_dir.mkdir(exist_ok=True)

    for out_name, src_name in SOURCES.items():
        src = source_dir / src_name
        if not src.exists():
            sys.exit(f"Source font not found: {src}\nRun: npm install --no-save @fontsource/lxgw-wenkai")
        font = TTFont(src)
        missing = sorted(c for c in chars if ord(c) not in font.getBestCmap() and ord(c) > 0x20)

        options = subset.Options()
        options.flavor = "woff2"
        options.hinting = False
        options.desubroutinize = True
        options.name_IDs = [0, 1, 2, 3, 4, 5, 6, 13, 14]  # keep copyright and license
        options.notdef_outline = True
        subsetter = subset.Subsetter(options)
        subsetter.populate(unicodes=[ord(c) for c in chars])
        subsetter.subset(font)
        font.flavor = "woff2"
        out = out_dir / out_name
        font.save(out)
        print(f"{out_name}: {len(chars)} characters, {out.stat().st_size / 1024:.1f} KB"
              + (f", not in the source font: {''.join(missing)}" if missing else ""))


if __name__ == "__main__":
    main()
