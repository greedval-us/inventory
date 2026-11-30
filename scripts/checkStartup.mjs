import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import electron from 'electron';

const root = fileURLToPath(new URL('../', import.meta.url));
const fixture = join(root, 'tests', 'desktop', 'startup.mjs');
const screenshot = resolve(process.argv[2] ?? join(root, '.cache', 'startup-screen.png'));
const temporaryRoot = realpathSync.native(tmpdir());
const environment = { ...process.env, TEMP: temporaryRoot, TMP: temporaryRoot, TMPDIR: temporaryRoot };
delete environment.ELECTRON_RUN_AS_NODE;
delete environment.INVENTORY_DEV_SERVER_URL;

for (const file of ['build/renderer/index.html', 'build/main/preload.cjs']) {
  assert.ok(existsSync(join(root, file)), `Missing ${file}; run npm run build before this check.`);
}

function validateProfile(profile, mode) {
  assert.ok(isAbsolute(profile), 'The test profile must be an absolute path.');
  assert.equal(dirname(profile), temporaryRoot, 'Only a direct child of the temporary directory may be removed.');
  assert.ok(basename(profile).startsWith(`inventory-startup-${mode}-`));
  assert.ok(lstatSync(profile).isDirectory() && !lstatSync(profile).isSymbolicLink());
  assert.equal(realpathSync.native(profile), profile, 'The test profile must not resolve outside its temporary directory.');
}

for (const mode of ['success', 'error']) {
  const profile = mkdtempSync(join(temporaryRoot, `inventory-startup-${mode}-`));
  try {
    validateProfile(profile, mode);
    const args = [fixture, `--user-data-dir=${profile}`, `--startup-mode=${mode}`];
    if (mode === 'success') args.push(`--startup-screenshot=${screenshot}`);
    const result = spawnSync(electron, args, {
      cwd: root, env: environment, windowsHide: true, encoding: 'utf8', timeout: 30000,
    });
    const transcript = [`Electron startup: ${mode}`, result.stdout, result.stderr].join('\n');
    if (result.error) throw new Error(transcript, { cause: result.error });
    assert.equal(result.status, 0, transcript);
    assert.ok(result.stdout.includes(`STARTUP_OK ${mode}`), transcript);
  } finally {
    // Check the resolved absolute target immediately before recursive cleanup.
    validateProfile(profile, mode);
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

console.log('Electron startup passed: settings, registry, error recovery and navigation.');
console.log(`Startup screenshot: ${screenshot}`);
