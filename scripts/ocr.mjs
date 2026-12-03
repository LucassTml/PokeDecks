// Copia o leitor de imagens (tesseract.js) para public/ocr: o scanner funciona sem carregar nada de outro site.
import { copyFileSync, mkdirSync, readdirSync } from 'node:fs';
import path from 'node:path';

const raiz = path.join(import.meta.dirname, '..');
const destino = path.join(raiz, 'apps/web/public/ocr');
const modulo = nome => path.join(raiz, 'node_modules', nome);
mkdirSync(destino, { recursive: true });
copyFileSync(path.join(modulo('tesseract.js'), 'dist/worker.min.js'), path.join(destino, 'worker.min.js'));
for (const arquivo of readdirSync(modulo('tesseract.js-core')).filter(a => a.includes('lstm') && a.endsWith('.wasm.js'))) copyFileSync(path.join(modulo('tesseract.js-core'), arquivo), path.join(destino, arquivo));
copyFileSync(path.join(modulo('@tesseract.js-data/eng'), '4.0.0_best_int/eng.traineddata.gz'), path.join(destino, 'eng.traineddata.gz'));
