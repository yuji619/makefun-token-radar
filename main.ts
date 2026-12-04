// Token Radar's entrypoint (Node 22, standard library only).
//
// Reads the sealed snapshot from /input/snapshot.json (or --input <file|dir>), scores every
// rankable pre-token protocol with the model in lib/model.ts, writes the ranked board to
// /output/board.json and the dashboard's data to /output/data.js, copies this repository's
// dashboard/ and screenshots/ to /output, and writes /output/dossier.json with the vendored
// make.fun library, so the scorer can rebuild it byte for byte.
//
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json
//
// The run is deterministic: the same snapshot always writes the same bytes.

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, boardStats, buildRadar, dataScript, modelSummary, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

/** The scorer's own caps: the text cap shapes the bytes, the rest refuse. */
const TEXT_MAX_BYTES = 65_536;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524_288 };
const DASHBOARD_CAPS = { max_files: 400, max_bytes: 4_194_304 };
const PLAIN_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

/** --name <value> out of the arguments, or the fallback; --name=value works too. */
function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const withEquals = process.argv.find((a) => a.startsWith(`--${name}=`));
  return withEquals === undefined ? fallback : withEquals.slice(name.length + 3);
}

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(`token radar: no snapshot at ${inputFile}: pass --input <snapshot.json|directory> or mount the sealed /input\n`);
  process.exit(2);
}
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) {
  process.stderr.write(`token radar: the model wrote a board the gate refuses: ${issue}\n`);
  process.exit(1);
}

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
writeFileSync(join(out, 'data.js'), dataScript(radar));

/** Copy one directory's regular files into `to`, skipping names that start with a dot. */
function copyFiles(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from).sort()) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    if (!statSync(path).isFile()) continue;
    copyFileSync(path, join(to, name));
    copied.push(name);
  }
  return copied;
}

const dashFiles = copyFiles(join(here, 'dashboard'), join(out, 'dashboard'));
if (!dashFiles.includes('index.html') || !dashFiles.some((f) => f.endsWith('.css')) || !dashFiles.some((f) => f.endsWith('.js'))) {
  process.stderr.write('token radar: dashboard/ needs index.html and at least one .css and one .js file\n');
  process.exit(1);
}

/** A byte count in human words, for the run's own log and its size errors. */
function formatBytes(n: number): string {
  if (n < 1024) return `${n} bytes`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KiB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MiB`;
}

/** The dashboard's and screenshots' bytes, so an oversize output fails here with a plain message. */
function outputBytes(outDir: string): { dashboard: number; screenshots: number } {
  let dashboard = 0;
  let screenshots = 0;
  for (const name of readdirSync(join(outDir, 'dashboard'))) {
    const p = join(outDir, 'dashboard', name);
    if (statSync(p).isFile()) dashboard += statSync(p).size;
  }
  for (const name of readdirSync(join(outDir, 'screenshots'))) {
    const p = join(outDir, 'screenshots', name);
    if (statSync(p).isFile()) screenshots += statSync(p).size;
  }
  return { dashboard, screenshots };
}

/**
 * Re-read the written board and confirm it is the board the model built, and that the
 * dashboard's page can load its data. A partial write, a truncated file, or a page that
 * never references its data would otherwise ship silently and fail only at the scorer.
 */
function verifyOutput(outDir: string, expectedRows: number): string | null {
  const boardPath = join(outDir, 'board.json');
  const dataPath = join(outDir, 'data.js');
  const dossierPath = join(outDir, 'dossier.json');
  const indexPath = join(outDir, 'dashboard', 'index.html');
  if (!existsSync(boardPath)) return 'board.json is missing after write';
  if (!existsSync(dataPath)) return 'data.js is missing after write';
  if (!existsSync(dossierPath)) return 'dossier.json is missing after write';
  if (!existsSync(indexPath)) return 'dashboard/index.html is missing after write';
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(boardPath, 'utf8'));
  } catch {
    return 'board.json is not JSON after write';
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return 'board.json is not an object after write';
  const rows = (parsed as Record<string, unknown>).rows;
  if (!Array.isArray(rows)) return 'board.json has no rows array after write';
  if (rows.length !== expectedRows) return `board.json holds ${rows.length} rows, expected ${expectedRows}`;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i] as Record<string, unknown>;
    if (r.rank !== i + 1) return `board.json row ${i} has rank ${String(r.rank)}, expected ${i + 1}`;
  }
  const dataText = readFileSync(dataPath, 'utf8');
  if (!dataText.startsWith('window.RADAR=')) return 'data.js does not start with window.RADAR= after write';
  const indexText = readFileSync(indexPath, 'utf8');
  if (!indexText.includes('data.js')) return 'dashboard/index.html never references data.js after write';
  const dossierBytes = statSync(dossierPath).size;
  if (dossierBytes <= 0) return 'dossier.json is empty after write';
  if (dossierBytes > 1_572_864) return `dossier.json is ${formatBytes(dossierBytes)}, past the 1.5 MiB cap`;
  return null;
}

const shots = copyFiles(join(here, 'screenshots'), join(out, 'screenshots'));
if (shots.length < 3) {
  process.stderr.write(`token radar: screenshots/ holds ${shots.length} image${shots.length === 1 ? '' : 's'}: hand in 3, the board, a detail view and a filtered view\n`);
  process.exit(1);
}
for (const name of shots) {
  if (!PLAIN_NAME.test(name)) {
    process.stderr.write(`token radar: screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters\n`);
    process.exit(1);
  }
}

// The dossier is written last: the scorer rebuilds it from this /output and compares bytes.
writeFileSync(join(out, 'dossier.json'), buildDossier(out, { text_max_bytes: TEXT_MAX_BYTES, screenshots: SCREENSHOT_CAPS, dashboard: DASHBOARD_CAPS }));

// Verify the written output before claiming the run worked, and refuse an oversize
// dashboard or screenshot set here instead of letting the scorer refuse the board.
const verifyIssue = verifyOutput(out, board.length);
if (verifyIssue !== null) {
  process.stderr.write(`token radar: the written output fails its own check: ${verifyIssue}\n`);
  process.exit(1);
}
const bytes = outputBytes(out);
if (bytes.dashboard > DASHBOARD_CAPS.max_bytes) {
  process.stderr.write(`token radar: dashboard/ is ${formatBytes(bytes.dashboard)}, past the ${formatBytes(DASHBOARD_CAPS.max_bytes)} cap\n`);
  process.exit(1);
}
if (bytes.screenshots > SCREENSHOT_CAPS.max_bytes * SCREENSHOT_CAPS.max) {
  process.stderr.write(`token radar: screenshots/ is ${formatBytes(bytes.screenshots)}, past the ${formatBytes(SCREENSHOT_CAPS.max_bytes * SCREENSHOT_CAPS.max)} cap\n`);
  process.exit(1);
}

const stats = boardStats(board);
process.stdout.write(
  `token radar: ${snapshot.protocols.length} protocols, ${snapshot.watchlist.length} on the watchlist, ${board.length} rows scored (${radar.early_size} early, ${radar.live_size} live set aside)\n` +
    `token radar: model ${modelSummary()}\n` +
    `token radar: board top $${stats.topValue.toLocaleString('en-US')}, median $${stats.medianValue.toLocaleString('en-US')}, bottom $${stats.bottomValue.toLocaleString('en-US')}; ${stats.watchlistRows} of ${stats.rows} rows on the watchlist\n` +
    `token radar: wrote ${join(out, 'board.json')}, ${join(out, 'data.js')}, ${join(out, 'dashboard')} (${dashFiles.length} files, ${formatBytes(bytes.dashboard)}), ${join(out, 'screenshots')} (${shots.length} images, ${formatBytes(bytes.screenshots)}) and ${join(out, 'dossier.json')}\n`,
);
