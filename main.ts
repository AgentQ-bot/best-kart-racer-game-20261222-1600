// Bramble Bay Kart GP — hand-in program for the make.fun kart racer bounty.
// Copies the static game and its screenshots into the output directory and
// writes the dossier the judge reads, using the kit's own dossier builder.
import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const repoRoot = dirname(fileURLToPath(import.meta.url));
const outputDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';

if (!existsSync(outputDir)) {
  mkdirSync(outputDir, { recursive: true });
}

for (const part of ['game', 'screenshots']) {
  cpSync(join(repoRoot, part), join(outputDir, part), { recursive: true });
}

// Only the text cap shapes the dossier bytes; the other caps would only make
// this program refuse work the scorer accepts, so they stay unset.
const dossier = buildDossier(outputDir, { text_max_bytes: 163840 });
writeFileSync(join(outputDir, 'dossier.json'), dossier);
console.log(`Bramble Bay Kart GP handed in to ${outputDir}: game, screenshots, dossier.json.`);
