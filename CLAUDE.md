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

## 3D-Figuren (seit 6.29)
- `fig3d.js` (ES-Modul, per `import()` nachgeladen) + three.js lokal unter `lib/three/` (importmap im `<head>`, keine CDN).
- Modelle in `3d/` (z. B. `3d/wanderer.glb`, aus Tripo: gerigged, Mixamo-Knochennamen, Animationen swagger/laugh_02/angry_02/afraid).
- In index.html: `F3D_CHARS` (welche Figuren 3D haben), `hero3dSync()` (Profil, Stufe 1-4), `end3dSync()` (Sieger-Bildschirm). Ohne WebGL bleibt das Bild.
- 3D-Tier-Clips fuer die Begegnung: `vid/tier/*.mp4`, Zuordnung `TIER3D` (Credits in der Art-Detailansicht).
- Lebensraum-Bilder: `img/hab/<album-id>.webp` (Poly Haven HDRI + Kuwahara-Filter in Blender).

## Forscherreise (seit 6.33)
- Quelle `reise.js` (+ `reise-daten.js`, `reise.css`), die App laedt aber `quest.bundle.js` (bis 6.33: reise.bundle.js) (three.js eingebaut, keine importmap noetig). Nach jeder Aenderung an reise.js: `sh tools/build_reise.sh` und die Versionsnummer im import (`reise.bundle.js?N`) erhoehen.
- Start in index.html: `reiseOpen()` (Knopf im Duell-Bereich, oder `#reise` in der Adresse). Kaempfe laufen ueber `duelPick(...,{bot,foe,hurt})`; das Ergebnis kommt per `window._reiseCb` aus `duelClose()` zurueck.
- Musik der Reise: `music/e-reise.mp3` (48 s Loop, erzeugt mit `python3 tools/reisemusik.py music/e-reise.mp3`), Stimmung `reise` in MTRACK.
- Worker: `/aq/duel/bot` mit `foe` (Liste wissenschaftlicher Namen) + `foeName` = feste Gegner. Spielstand der Reise: localStorage `aq.reise2`.

## Quest statt Radar (seit 6.34)
- Die Forscherreise heisst in der App "Quest" und ist der Startbildschirm (nach dem Splash `reiseOpen()`). Radar-Ansicht und Navigationseintrag sind entfernt, `showView('radar')` leitet auf den ArtenDex um.
- Kein GPS mehr: `startLocation()` setzt `me` fest auf den Schulort (`CFG.FALLBACK`). Funde werden mit dem Schulort gespeichert, nicht mit dem Standort des Kindes.
- Eigene Forschernamen: `nameProblem()` in index.html und `nameOK()` im Worker (gleiche Wortliste `BADW`, 3-16 Zeichen). Der Worker lehnt doppelte Namen pro Schule ab und stellt beim Umbenennen Funde, Duell-Ergebnisse und Herzen um.
- Quest-Start: Figur (Wanderer, Forscherin, Bachforscherin, Jonas) und Name einmalig (`G.setup` in `aq.reise2`), Wahl auch in `S.qchar`. Spielt man Jonas, heisst der Rivale Kai (blau eingefaerbt).
- Forscher-Kamera in der Quest ruft `obsChoose()` der App auf; Quests pruefen alle 3 s die echten Funde.

## Quest-Dateien: Vorschau und Live getrennt (seit 6.34)
- Quelle: `reise.js` (+ `reise-daten.js`, `retarget.js`) und `quest-test.css`. `sh tools/build_reise.sh` baut `quest-test.bundle.js`.
- `make_test.py` laesst die Vorschau `quest-test.bundle.js` / `quest-test.css` laden. Live (`index.html`) laedt `quest.bundle.js` / `quest.css`.
- Bei Freigabe ("go"): `cp quest-test.bundle.js quest.bundle.js; cp quest-test.css quest.css`, Versionsnummern `?N` in index.html erhoehen, dann index.html pushen.
