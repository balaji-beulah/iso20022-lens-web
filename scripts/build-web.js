// Builds the website into dist-web/ (plain static files; no server code).
//   npm run build:web
// Output:
//   dist-web/         the site: copy its contents to the web server's root folder (6 files)
//   dist-web-deploy/  server configuration (nginx, Apache, Docker) and the security headers; not part of the site
const fs = require('fs');
const path = require('path');
const esbuild = require('esbuild');

const root = path.join(__dirname, '..');
const web = path.join(root, 'web');
const out = path.join(root, 'dist-web');
const deploy = path.join(root, 'dist-web-deploy');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

// The flow view's stylesheet and player script come from the vendored copy of the simulator (web/vendor/simulator).
// They are compiled to a temporary folder first.
const os = require('os');
const tmpOut = fs.mkdtempSync(path.join(os.tmpdir(), 'iso20022-flow-'));
require('child_process').execFileSync(process.execPath, [path.join(root, 'node_modules', 'typescript', 'bin', 'tsc'), path.join(web, 'vendor', 'simulator', 'flowAssets.ts'), '--outDir', tmpOut, '--module', 'commonjs', '--target', 'ES2020', '--moduleResolution', 'node', '--skipLibCheck', '--strict'], { stdio: 'inherit' });
const { FLOW_CSS, FLOW_PLAYER_JS } = require(path.join(tmpOut, 'flowAssets.js'));

fs.rmSync(out, { recursive: true, force: true });
fs.rmSync(deploy, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
fs.mkdirSync(deploy, { recursive: true });

// 1. The app bundle.
esbuild.buildSync({
  entryPoints: [path.join(web, 'src', 'main.ts')],
  bundle: true,
  minify: true,
  format: 'iife',
  target: ['es2020'],
  outfile: path.join(out, 'app.js'),
  loader: { '.xml': 'text' },
  define: { __VERSION__: JSON.stringify(pkg.version) },
  legalComments: 'none',
  logLevel: 'warning'
});

// 2. The player: a classic script, loaded on demand, so the page never needs inline script.
fs.writeFileSync(path.join(out, 'flow-player.js'), FLOW_PLAYER_JS + '\n');

// 3. One stylesheet: palette, flow view (scoped under .flow), flow tweaks, site styles.
// Scoping: every selector of the shared flow stylesheet gets the .flow prefix so it cannot restyle the page.
function scope(css) {
  return css
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|\})\s*([^{}@]+)\{/g, (m, close, sel) => {
      const scoped = sel
        .split(',')
        .map(s => s.trim())
        .filter(Boolean)
        .map(s => (s === ':root' ? '.flow' : s === 'body' ? '.flow' : s === 'html' ? '.flow' : `.flow ${s}`))
        .join(', ');
      return `${close}\n${scoped} {`;
    });
}
const read = f => fs.readFileSync(path.join(web, f), 'utf8');
// :root in the flow stylesheet defines the aliases (--pain, --bg ...). They would clash with the page palette, so rename them.
const flowCss = scope(FLOW_CSS)
  .replace(/--(pain|pacs|camt|bad|warn|ref|muted|line|bg)\b/g, '--f-$1')
  .replace(/var\(--vscode-/g, 'var(--vscode-');
const css = [read('theme.css'), read('flow-theme.css'), `/* flow view (shared with the VS Code extension) */\n${flowCss}`, read('flow-site.css'), read('src/site.css')].join('\n');
fs.writeFileSync(path.join(out, 'app.css'), css);

// 4. Page and static files. The player URL is versioned so a new release is picked up straight away.
let html = fs.readFileSync(path.join(web, 'index.html'), 'utf8');
const stamp = pkg.version;
html = html
  .replace('content="flow-player.js"', `content="flow-player.js?v=${stamp}"`)
  .replace('href="app.css"', `href="app.css?v=${stamp}"`)
  .replace('src="app.js"', `src="app.js?v=${stamp}"`);
fs.writeFileSync(path.join(out, 'index.html'), html);
fs.copyFileSync(path.join(web, 'favicon.svg'), path.join(out, 'favicon.svg'));
fs.writeFileSync(path.join(out, 'robots.txt'), 'User-agent: *\nAllow: /\n');

// 5. Server configuration.
const CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
  "object-src 'none'"
].join('; ');
const SECURITY = {
  'Content-Security-Policy': CSP,
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  'X-Frame-Options': 'DENY',
  'Cross-Origin-Opener-Policy': 'same-origin'
};
const nginxHeaders = Object.entries(SECURITY).map(([k, v]) => `add_header ${k} "${v}" always;`).join('\n');
fs.writeFileSync(
  path.join(deploy, 'nginx.conf'),
  `# ISO 20022 Lens: nginx server block for the static site.
# Put it in /etc/nginx/conf.d/iso20022-lens.conf (or sites-available), change server_name and root, then:
#   sudo nginx -t && sudo systemctl reload nginx
# HTTPS: use certbot (sudo certbot --nginx -d your.domain) or an AWS load balancer / CloudFront in front.
# This file serves plain HTTP on port 80 so that it works as is; the site also works over HTTPS.
# See DEPLOY.md in the same folder for the full EC2 steps.

server {
    listen 80;
    listen [::]:80;
    server_name _;                      # change to your domain
    root /var/www/iso20022-lens;        # the contents of the dist-web folder go here
    index index.html;

    server_tokens off;
    charset utf-8;

${nginxHeaders.replace(/^/gm, '    ')}

    # Compression for text files.
    gzip on;
    gzip_types text/css text/javascript application/javascript image/svg+xml text/plain;
    gzip_min_length 512;

    # Never let a browser cache the page itself, so a new version shows up straight away.
    location = /index.html {
        add_header Cache-Control "no-cache" always;
${nginxHeaders.replace(/^/gm, '        ')}
    }

    # The scripts and styles are requested with ?v=<version>, so they can be cached for a long time.
    location ~* \\.(js|css|svg)$ {
        add_header Cache-Control "public, max-age=31536000, immutable" always;
${nginxHeaders.replace(/^/gm, '        ')}
    }

    # The site has one page (routes live after # in the URL), so anything else is a 404.
    location / {
        try_files $uri $uri/ =404;
    }

    # Never serve dotfiles.
    location ~ /\\. { deny all; }
}
`
);
const apacheHeaders = Object.entries(SECURITY).map(([k, v]) => `Header always set ${k} "${v}"`).join('\n');
fs.writeFileSync(
  path.join(deploy, 'apache.conf'),
  `# ISO 20022 Lens: Apache snippet (needs mod_headers and mod_deflate; enable with: a2enmod headers deflate).
# Put it in the <VirtualHost> for the site, or in a .htaccess file inside the site folder.
${apacheHeaders}
<FilesMatch "\\.(js|css|svg)$">
    Header set Cache-Control "public, max-age=31536000, immutable"
</FilesMatch>
<Files "index.html">
    Header set Cache-Control "no-cache"
</Files>
<IfModule mod_deflate.c>
    AddOutputFilterByType DEFLATE text/css application/javascript image/svg+xml text/plain
</IfModule>
Options -Indexes
`
);
fs.writeFileSync(
  path.join(deploy, 'Dockerfile'),
  `# Optional: run the site in a container (nginx). Build from the dist-web folder:
# 1. Make a folder with: this Dockerfile, nginx.container.conf, and the site files (dist-web) in a subfolder called site.
# 2. From that folder:
#      docker build -t iso20022-lens .
#      docker run -d -p 80:8080 --restart unless-stopped iso20022-lens
FROM nginxinc/nginx-unprivileged:1.27-alpine
COPY nginx.container.conf /etc/nginx/conf.d/default.conf
COPY site/ /usr/share/nginx/html/
EXPOSE 8080
`
);
fs.writeFileSync(
  path.join(deploy, 'nginx.container.conf'),
  fs.readFileSync(path.join(deploy, 'nginx.conf'), 'utf8')
    .replace('root /var/www/iso20022-lens;        # the contents of the dist-web folder go here', 'root /usr/share/nginx/html;')
    .replace('listen 80;', 'listen 8080;')
    .replace('listen [::]:80;', 'listen [::]:8080;')
);
fs.writeFileSync(path.join(deploy, 'headers.json'), JSON.stringify(SECURITY, null, 2));

// Cloudflare Pages / Workers static assets and Netlify read a _headers file from the uploaded folder and
// apply it to every response. It is not served as a page on those hosts.
fs.writeFileSync(
  path.join(out, '_headers'),
  ['# Security headers for Cloudflare Pages, Cloudflare Workers static assets and Netlify.', '/*', ...Object.entries(SECURITY).map(([k, v]) => `  ${k}: ${v}`), ''].join('\n')
);
fs.copyFileSync(path.join(web, 'DEPLOY.md'), path.join(deploy, 'DEPLOY.md'));

const size = f => (fs.statSync(path.join(out, f)).size / 1024).toFixed(1) + ' KB';
console.log(`Built dist-web/ (the site) and dist-web-deploy/ (server config) for version ${pkg.version}`);
for (const f of ['index.html', 'app.js', 'app.css', 'flow-player.js']) console.log(`  ${f.padEnd(16)} ${size(f)}`);
