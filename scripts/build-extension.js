const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const dist = path.join(root, 'dist');
const target = process.argv[2] || 'all';
const packageVersion = require(path.join(root, 'package.json')).version;
const requestedVersion = process.env.BUILD_VERSION || packageVersion;
const version = requestedVersion.replace(/^v/, '');

if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(version)) {
  throw new Error(`Invalid build version: ${requestedVersion}`);
}

const zipFilename = browser => `catan-counter-${browser}-v${version}.zip`;

if (!['all', 'chrome', 'firefox'].includes(target)) {
  console.error('Usage: node scripts/build-extension.js [chrome|firefox|all]');
  process.exit(1);
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: root,
    stdio: 'inherit',
    ...options,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

function copyDirectory(source, destination) {
  fs.cpSync(source, destination, { recursive: true });
}

function createZip(browser, packageDirectory) {
  const zipPath = path.join(dist, zipFilename(browser));
  fs.rmSync(zipPath, { force: true });

  if (process.platform === 'win32') {
    run('powershell.exe', [
      '-NoProfile',
      '-Command',
      `Compress-Archive -Path '${packageDirectory}${path.sep}*' -DestinationPath '${zipPath}' -Force`,
    ]);
  } else {
    run('zip', ['-qr', zipPath, '.'], { cwd: packageDirectory });
  }
}

function assemble(browser) {
  const packageDirectory = path.join(dist, browser);
  fs.rmSync(packageDirectory, { recursive: true, force: true });
  fs.mkdirSync(packageDirectory, { recursive: true });

  fs.copyFileSync(
    path.join(dist, 'content.js'),
    path.join(packageDirectory, 'content.js')
  );
  fs.copyFileSync(
    path.join(root, `manifest.${browser}.json`),
    path.join(packageDirectory, 'manifest.json')
  );
  copyDirectory(path.join(root, 'assets'), path.join(packageDirectory, 'assets'));

  if (fs.existsSync(path.join(root, 'overlay.css'))) {
    fs.copyFileSync(
      path.join(root, 'overlay.css'),
      path.join(packageDirectory, 'overlay.css')
    );
  }

  createZip(browser, packageDirectory);
  console.log(`Built ${browser}: ${packageDirectory}`);
  console.log(`Package: ${path.join(dist, zipFilename(browser))}`);
}

fs.rmSync(dist, { recursive: true, force: true });
run(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['rollup', '-c']);

if (target === 'all' || target === 'chrome') assemble('chrome');
if (target === 'all' || target === 'firefox') assemble('firefox');
