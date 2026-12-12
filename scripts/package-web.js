// Packs the built website into iso20022-lens-web-<version>.zip for copying to a server.
//   npm run package:web        (runs build:web first)
// The zip has two folders, dist-web/ (the site) and dist-web-deploy/ (server config and DEPLOY.md), with
// forward-slash paths so that it unzips correctly on Linux. (Windows PowerShell's Compress-Archive writes
// backslashes, which Linux unzip turns into file names with a backslash in them.)
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const esbuild = require('esbuild');

const root = path.join(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
execFileSync(process.execPath, [path.join(root, 'scripts', 'build-web.js')], { stdio: 'inherit' });

// Reuse the website's zip writer (TypeScript) by bundling it to a temporary CommonJS file.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'iso20022-zip-'));
try {
  esbuild.buildSync({ entryPoints: [path.join(root, 'web', 'src', 'zip.ts')], bundle: true, format: 'cjs', platform: 'node', outfile: path.join(tmp, 'zip.js'), logLevel: 'warning' });
  const { makeZip } = require(path.join(tmp, 'zip.js'));

  const entries = [];
  for (const dir of ['dist-web', 'dist-web-deploy']) {
    for (const f of fs.readdirSync(path.join(root, dir)).sort()) {
      const p = path.join(root, dir, f);
      if (fs.statSync(p).isFile()) entries.push({ name: `${dir}/${f}`, content: fs.readFileSync(p, 'utf8') });
    }
  }
  const out = path.join(root, `iso20022-lens-web-${pkg.version}.zip`);
  fs.writeFileSync(out, makeZip(entries));
  console.log(`Wrote ${path.basename(out)} (${(fs.statSync(out).size / 1024).toFixed(0)} KB, ${entries.length} files)`);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
