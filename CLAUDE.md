# ArtenQuest – Arbeitsregeln

- Antworten an Florin immer auf Deutsch.
- App: `index.html` (eine Datei), online unter https://mindcraft-fes.github.io/artenquest/
- Worker: `worker/worker.js`. NICHT automatisch veroeffentlicht (Git-Verbindung in Cloudflare getrennt, weil ein Auto-Deploy das Secret `SECRET` geloescht hat).
  Aenderungen gibt Claude Florin als Datei fuer den Cloudflare-Editor. Niemals `SECRET` neu setzen.
  `worker.js` muss reines ASCII bleiben (Umlaute als `\uXXXX`).

## Vorschau vor jeder Veroeffentlichung
1. Aenderung in `index.html` vornehmen, Version in `APPVER` und im Splash erhoehen.
2. `python3 tools/make_test.py` erzeugt `test/index.html` (gelbes Band "VORSCHAU").
3. Nur `test/index.html` pushen. Florin prueft https://mindcraft-fes.github.io/artenquest/test/
4. Erst nach seinem OK `index.html` (und ggf. `worker/`) pushen.
Worker-Aenderungen gehen sofort live, deshalb erst nach OK pushen und abwaertskompatibel halten.
