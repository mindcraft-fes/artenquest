# ArtenQuest – Arbeitsregeln

- Antworten an Florin immer auf Deutsch.
- App: `index.html` (eine Datei), online unter https://mindcraft-fes.github.io/artenquest/
- Worker: `worker/worker.js`. NICHT automatisch veroeffentlicht (Git-Verbindung in Cloudflare getrennt, weil ein Auto-Deploy das Secret `SECRET` geloescht hat).
  Aenderungen gibt Claude Florin als Datei fuer den Cloudflare-Editor. Niemals `SECRET` neu setzen.
  Am 19.12.2026 war der alte SECRET verloren und wurde neu angelegt; der Worker stellt alte Codes beim naechsten Speichern/Anmelden automatisch um (codeOK/findByCode). Diese Umstellung nicht entfernen.
  Vor Code-Deploy im Editor pruefen, dass unter Settings SECRET, SCHOOLS und Binding DB stehen.
  `worker.js` muss reines ASCII bleiben (Umlaute als `\uXXXX`).

## Vorschau vor jeder Veroeffentlichung
1. Aenderung in `index.html` vornehmen, Version in `APPVER` und im Splash erhoehen.
2. `python3 tools/make_test.py` erzeugt `test/index.html` (gelbes Band "VORSCHAU").
3. Nur `test/index.html` pushen. Florin prueft https://mindcraft-fes.github.io/artenquest/test/
4. Erst nach seinem OK `index.html` (und ggf. `worker/`) pushen.
Bei jeder Veroeffentlichung fuer Schueler sichtbarer Neuerungen: oben in `APPNEWS` (index.html) einen kindgerechten Satz ergaenzen, er erscheint dann in den News.
Worker-Aenderungen gehen sofort live, deshalb erst nach OK pushen und abwaertskompatibel halten.

## Blender-Videos (seit 6.21)
- `vid/artendex-buch2.mp4` (ArtenDex-Buch, bookOpen), `vid/duell-intro.mp4` (swordsOpen), `vid/fx/*.mp4` (Effekte auf Schwarz, in der App per `mix-blend-mode:screen` ueber `fxVid()`): `evo`, `fund`, `level`, `atk-<Gruppe>` (M,B,I,S,A,W,P,F wie FXC).
- Blender-Datei liegt bei Florin: ~/Movies/ArtenQuest/artendex_buch.blend (Szenen Scene=Buch, Duell, FX; Text-Datenbloecke fxlib/fxatk = Effekt-Baukasten).
- Texturen fuer Blender in `tools/blender/` (Blender laedt sie per raw.githubusercontent).
- Bei Video-Fehlern fallen bookOpenCss / swordsOpenCss als alte CSS-Animation ein.
