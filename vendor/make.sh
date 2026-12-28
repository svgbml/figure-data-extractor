#!/bin/sh
# Makes vendor/pdf.js: pdf.js (Mozilla, Apache License 2.0) as one plain script, so that the program stays one file.
# sh vendor/make.sh    (needs npm; only when pdf.js has to be renewed)
set -e
here=$(cd "$(dirname "$0")" && pwd); tmp=$(mktemp -d); cd "$tmp"
npm init -y >/dev/null
npm i --silent pdfjs-dist@6.5.438 esbuild@0
cat > entry.mjs <<'X'
import * as worker from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs';
globalThis.pdfjsWorker = worker; // pdf.js then runs in the page itself and needs no second file
export * from 'pdfjs-dist/legacy/build/pdf.min.mjs';
X
npx esbuild entry.mjs --bundle --minify --format=iife --global-name=pdfjsLib --platform=browser --external:canvas \
  --define:import.meta.url='"file:///"' --charset=ascii --legal-comments=none \
  --banner:js='/* pdf.js 6.5.438, Copyright Mozilla Foundation, Apache License 2.0, https://github.com/mozilla/pdf.js. Bundled by vendor/make.sh. */' --outfile="$here/pdf.js"
cp node_modules/pdfjs-dist/LICENSE "$here/LICENSE-pdf.js.txt"
rm -rf "$tmp"
