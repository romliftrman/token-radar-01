// Token Radar v2 — entry program (Node 22, standard library only).
// Reads the sealed snapshot, fits the Huber size curve, runs the two
// held-out tests and the bootstrap, writes board.json, data.js, the
// dashboard, the screenshots and dossier.json.
//   MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json|directory>

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const TEXT_MAX_BYTES = 65_536;

function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const eq = process.argv.find((a) => a.startsWith(`--${name}=`));
  return eq === undefined ? fallback : eq.slice(name.length + 3);
}

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(`token radar v2: no snapshot at ${inputFile}\n`);
  process.exit(2);
}
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const { board, radar, validation } = buildRadar(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) {
  process.stderr.write(`token radar v2: board refused: ${issue}\n`);
  process.exit(1);
}

// Self-check: the numbers printed on the dashboard cover (index.html,
// data-check spans) must equal what this run computed. If the model or
// the snapshot ever changes, the build fails here instead of shipping a
// cover that disagrees with its own data.
const coverHtml = readFileSync(join(here, 'dashboard', 'index.html'), 'utf8');
const checks: [string, number, number][] = [
  ['auc-a', validation.test_random.auc, 0.005],
  ['auc-b', validation.test_cohort.auc, 0.005],
  ['r2-a', validation.test_random.r2, 0.005],
  ['r2-b', validation.test_cohort.r2, 0.005],
  ['peer-n', validation.peer_n, 0.5],
  ['ranked-n', board.length, 0.5],
  ['accounted-n', radar.ledger.total, 0.5],
];
for (const [key, value, tol] of checks) {
  const m = coverHtml.match(new RegExp(`data-check="${key}">([^<]+)<`));
  if (!m) { process.stderr.write(`token radar v2: cover is missing data-check="${key}"\n`); process.exit(1); }
  if (Math.abs(parseFloat(m[1]) - value) > tol) {
    process.stderr.write(`token radar v2: cover ${key} says ${m[1]} but this run computed ${value}\n`);
    process.exit(1);
  }
}
// The ledger must account for every protocol exactly once.
const led = radar.ledger;
if (led.ranked + led.pre_token_excluded + led.live_token !== led.total) {
  process.stderr.write(`token radar v2: ledger does not sum to ${led.total}\n`);
  process.exit(1);
}
if (led.watchlist_ranked !== snapshot.watchlist.length) {
  process.stderr.write(`token radar v2: watchlist coverage ${led.watchlist_ranked}/${snapshot.watchlist.length}\n`);
  process.exit(1);
}

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
writeFileSync(join(out, 'data.js'), dataScript(radar));

function copyFiles(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from)) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    if (!statSync(path).isFile()) continue;
    copyFileSync(path, join(to, name));
    copied.push(name);
  }
  return copied;
}

copyFiles(join(here, 'dashboard'), join(out, 'dashboard'));
const shots = copyFiles(join(here, 'screenshots'), join(out, 'screenshots'));
if (shots.length < 3) {
  process.stderr.write(`token radar v2: screenshots/ holds ${shots.length} images, need 3\n`);
  process.exit(1);
}
for (const name of shots) {
  if (!/^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/.test(name)) {
    process.stderr.write(`token radar v2: bad screenshot name ${name}\n`);
    process.exit(1);
  }
}

writeFileSync(join(out, 'dossier.json'), buildDossier(out, { text_max_bytes: TEXT_MAX_BYTES, screenshots: { max: 4, max_bytes: 524_288 }, dashboard: { max_files: 400, max_bytes: 4_194_304 } }));

const v = validation;
process.stdout.write(
  `token radar v2: ${snapshot.protocols.length} protocols, ${snapshot.watchlist.length} watchlist, ${board.length} rows ranked (${led.early_ranked} early)\n` +
  `token radar v2: ledger ${led.ranked} ranked + ${led.pre_token_excluded} pre-token excluded + ${led.live_token} live = ${led.total}\n` +
  `token radar v2: peers n=${v.peer_n}, median multiple=${v.median_multiple.toFixed(4)}, held-out AUC random=${v.test_random.auc.toFixed(3)} (R2 ${v.test_random.r2.toFixed(3)}), cohort=${v.test_cohort.auc.toFixed(3)} (R2 ${v.test_cohort.r2.toFixed(3)})\n` +
  `token radar v2: placebo shuffled-y mean AUC ${v.placebo_shuffled_y_random.toFixed(3)} / ${v.placebo_shuffled_y_cohort.toFixed(3)}, shuffled-size ${v.placebo_shuffled_size_random.toFixed(3)} / ${v.placebo_shuffled_size_cohort.toFixed(3)}\n` +
  `token radar v2: wrote ${join(out, 'board.json')}, ${join(out, 'data.js')}, dashboard, ${shots.length} screenshots, ${join(out, 'dossier.json')}\n`,
);
