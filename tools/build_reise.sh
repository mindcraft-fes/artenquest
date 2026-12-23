#!/bin/sh
# Baut reise.bundle.js (three.js eingebaut, ohne importmap -> laeuft auch auf aelteren iPhones)
# Einmalig: npm i esbuild@0.24.0 (z. B. in /tmp/esb)
ESB=${ESB:-/tmp/esb/node_modules/.bin/esbuild}
cd "$(dirname "$0")/.." && $ESB reise.js --bundle --format=esm --minify --target=es2019,safari13 \
  --alias:three=./lib/three/three.module.js --alias:three/addons=./lib/three/addons --outfile=quest-test.bundle.js
