const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { test } = require('node:test');

test('pack preserves the existing archive when zip fails', () => {
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'bso-pack-'));
  try {
    fs.mkdirSync(path.join(project, 'scripts'), { recursive: true });
    fs.mkdirSync(path.join(project, 'dist'), { recursive: true });
    fs.copyFileSync('scripts/pack.mjs', path.join(project, 'scripts/pack.mjs'));
    const manifest = fs.readFileSync('dist/manifest.json', 'utf8');
    fs.writeFileSync(path.join(project, 'dist/manifest.json'), manifest);
    const { version } = JSON.parse(manifest);
    const archive = path.join(project, `badminton-vision-extension-v${version}.zip`);
    fs.writeFileSync(archive, 'known-good-release');

    // Windows execFile ignores shebangs. Node is a native executable on both
    // platforms and rejects zip's flags, even when Info-ZIP is installed.
    const bin = path.join(project, 'bin');
    fs.mkdirSync(bin);
    const failingZip = path.join(bin, process.platform === 'win32' ? 'zip.exe' : 'zip');
    fs.copyFileSync(process.execPath, failingZip, fs.constants.COPYFILE_FICLONE);
    const result = spawnSync(process.execPath, [path.join(project, 'scripts/pack.mjs')], {
      cwd: project,
      env: { PATH: bin },
      encoding: 'utf8'
    });
    assert.ifError(result.error);
    assert.ok(result.status > 0, `expected pack to fail, got ${result.status}: ${result.stderr}`);
    assert.match(result.stderr, /zip(?:\.exe)?: bad option:/);
    assert.equal(fs.readFileSync(archive, 'utf8'), 'known-good-release');
  } finally {
    fs.rmSync(project, { recursive: true, force: true });
  }
});
