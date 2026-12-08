#!/usr/bin/env python3
"""Build VALOR42 as ONE self-contained HTML file that runs on any computer.

    python3 tools/build.py            # data + themes + VALOR42.html
    python3 tools/build.py --no-data  # keep the current demo data

Steps
  1. src/samples/*          demo dataset (tools/make_demo_data.py)
  2. themes/*.css           example theme files, extracted from src/js/theme.js
  3. VALOR42.html           src/index.html with every stylesheet and script inlined
                            (Plotly, demo data, Fixel fonts, brand marks, app code).
                            No other files, no install, no internet: double-click it
                            on Windows or Mac and it opens in the default browser.
  4. valor-programmes.csv   a copy of the demo CSV next to VALOR42.html
"""
import re
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "src"
OUT = ROOT / "VALOR42.html"


def build_themes():
    src = (SRC / "js" / "theme.js").read_text(encoding="utf-8")
    out = ROOT / "themes"
    out.mkdir(exist_ok=True)
    for const, name in (("VALOR", "valor"), ("VALOR_NIGHT", "valor-night"),
                        ("CORPORATE", "corporate"), ("ARCADE", "arcade")):
        m = re.search(r"const %s = `(.*?)`;" % const, src, re.S)
        (out / f"{name}.css").write_text(m.group(1), encoding="utf-8")


def script_safe(js):
    # A literal "</script" (or "<!--") inside inline code would end the element early.
    return js.replace("</script", "<\\/script").replace("<!--", "<\\!--")


def bundle():
    html = (SRC / "index.html").read_text(encoding="utf-8")

    def css(m):
        text = (SRC / m.group(1)).read_text(encoding="utf-8")
        return "<style>\n" + text.replace("</style", "<\\/style") + "\n</style>"

    def js(m):
        text = (SRC / m.group(1)).read_text(encoding="utf-8")
        return "<script>/* " + m.group(1) + " */\n" + script_safe(text) + "\n</script>"

    html, n_css = re.subn(r'<link rel="stylesheet" href="([^"]+)">', lambda m: css(m), html)
    html, n_js = re.subn(r'<script src="([^"]+)"></script>', lambda m: js(m), html)
    assert 'src="' not in re.sub(r"<script>.*?</script>", "", html, flags=re.S), "unresolved src= left"
    OUT.write_text(html, encoding="utf-8")
    print(f"{OUT.name}: {OUT.stat().st_size / 1e6:.1f} MB ({n_css} stylesheet, {n_js} scripts inlined)")


if __name__ == "__main__":
    if "--no-data" not in sys.argv:
        subprocess.run([sys.executable, str(ROOT / "tools" / "make_demo_data.py")], check=True)
    build_themes()
    bundle()
    shutil.copy2(SRC / "samples" / "valor-programmes.csv", ROOT / "valor-programmes.csv")
