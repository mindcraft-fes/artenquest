"""Erzeugt die Vorschau test/index.html aus einer index.html.
Aufruf: python3 tools/make_test.py [quelle.html]  (Standard: index.html)
Die Vorschau nutzt die Bilder und Schriften aus dem Hauptordner (<base href="../">)
und zeigt oben ein gelbes Band "VORSCHAU"."""
import sys, re, pathlib
root = pathlib.Path(__file__).resolve().parent.parent
src = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else root / "index.html"
h = src.read_text(encoding="utf-8")
badge = ('<div id="aqPreview" style="position:fixed;top:0;left:50%;transform:translateX(-50%);'
         'z-index:2147483647;background:#ffd23f;color:#222;font:700 11px/1 system-ui,sans-serif;'
         'padding:3px 10px;border-radius:0 0 8px 8px;pointer-events:none;letter-spacing:.08em">VORSCHAU</div>')
h = re.sub(r"<head>", '<head><base href="../"><meta name="robots" content="noindex">', h, count=1)
h = re.sub(r"<body([^>]*)>", lambda m: m.group(0) + badge, h, count=1)
# Versionspruefung der Vorschau gegen die Vorschau selbst (sonst meldet sie die Live-Version als "neu")
h = h.replace("fetch('index.html?v=", "fetch('test/index.html?v=")
# Die Vorschau laedt eigene Quest-Dateien; die Live-Dateien werden erst bei der Freigabe ersetzt
h = h.replace("quest.bundle.js", "quest-test.bundle.js").replace("quest.css", "quest-test.css")
(root / "test").mkdir(exist_ok=True)
(root / "test" / "index.html").write_text(h, encoding="utf-8")
print("test/index.html erstellt aus", src)
