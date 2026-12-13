// Starts the release binary with --measure-startup several times and reports
// the median start time against the budget: 300 ms, or 500 ms on macOS, where
// the system webview alone takes about 390 ms.
//   in-process: from the first line of main() to the editor taking input
//   launch:     from just before the process is spawned to the same moment
// The first run is a cold start and is reported but not counted.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const BUDGET = process.platform === 'darwin' ? 500 : 300;
const RUNS = Number(process.argv[2] ?? 10);
const exe = process.platform === 'win32' ? 'textio.exe' : 'textio';
const binary = resolve(import.meta.dirname, '../src-tauri/target/release', exe);
if (!existsSync(binary)) {
  console.error(`No release binary at ${binary}. Run "pnpm tauri build --no-bundle" first.`);
  process.exit(1);
}

// Start with an empty config folder. Warm runs can restore geometry saved
// during the cold run, and all runs stay separate from the user's settings.
const config = mkdtempSync(join(tmpdir(), 'textio-measure-'));
const env = { ...process.env, TEXTIO_CONFIG_DIR: config };

function run(attempt = 1) {
  const spawned = Date.now();
  const out = spawnSync(binary, ['--measure-startup'], { env, encoding: 'utf8', timeout: 20000 });
  const match = out.stdout?.match(/startup_ms=(\d+) ready_epoch_ms=(\d+)/);
  // A window that never gets on screen (a locked display, another app in full
  // screen) never paints, so it never reports. Try once more before giving up.
  if (!match && attempt < 2) return run(attempt + 1);
  if (!match) throw new Error(`no measurement in the output: ${out.stdout}${out.stderr}`);
  return { inProcess: Number(match[1]), launch: Number(match[2]) - spawned };
}

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

try {
  const cold = run();
  console.log(`cold start: in-process ${cold.inProcess} ms, launch ${cold.launch} ms (not counted)`);
  const runs = Array.from({ length: RUNS }, run);
  runs.forEach((r, i) => console.log(`run ${String(i + 1).padStart(2)}: in-process ${r.inProcess} ms, launch ${r.launch} ms`));
  const launch = median(runs.map((r) => r.launch));
  console.log(`median of ${RUNS}: in-process ${median(runs.map((r) => r.inProcess))} ms, launch ${launch} ms (budget ${BUDGET} ms)`);
  process.exitCode = launch <= BUDGET ? 0 : 1;
} finally {
  rmSync(config, { recursive: true, force: true });
}
