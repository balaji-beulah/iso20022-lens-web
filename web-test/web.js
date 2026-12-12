// Website tests: node test/web.js   (after npm run build:web; or just: npm run test:web)
// Serves dist-web/ with the production security headers and drives it in headless Edge/Chrome.
// Checks: static build output, every scenario plays under the strict CSP, shared links, form handling,
// the XML viewer, the response builder, downloads, themes, keyboard use, phone width and a sub-path deploy.
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const dist = path.join(root, 'dist-web');
const deployDir = path.join(root, 'dist-web-deploy');
const { create } = require(path.join(root, 'scripts', 'serve-web.js'));
const { openPage, findBrowser } = require('./lib/browser');
const { makeZipCheck } = require('./lib/zipcheck');

let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; if (!ok || process.env.VERBOSE) console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ' -> ' + extra : '')); };
const scenarios = JSON.parse(fs.readFileSync(path.join(root, 'web', 'vendor', 'data', 'scenarios.json'), 'utf8')).scenarios;
const messages = JSON.parse(fs.readFileSync(path.join(root, 'web', 'vendor', 'data', 'messages.json'), 'utf8')).flatMap(f => f.messages);
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const elementsJson = JSON.parse(fs.readFileSync(path.join(root, 'web', 'vendor', 'data', 'elements.json'), 'utf8'));

function listen(server) {
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
}

(async () => {
  // ---------- static build ----------
  check('dist-web exists (run npm run build:web first)', fs.existsSync(path.join(dist, 'index.html')));
  for (const f of ['index.html', 'app.js', 'app.css', 'flow-player.js', 'favicon.svg', 'robots.txt'])
    check('site has ' + f, fs.existsSync(path.join(dist, f)));
  for (const f of ['DEPLOY.md', 'nginx.conf', 'apache.conf', 'Dockerfile', 'nginx.container.conf', 'headers.json'])
    check('deploy folder has ' + f, fs.existsSync(path.join(deployDir, f)));
  const html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
  const js = fs.readFileSync(path.join(dist, 'app.js'), 'utf8');
  const css = fs.readFileSync(path.join(dist, 'app.css'), 'utf8');
  const htmlNoNoscript = html.replace(/<noscript>[\s\S]*?<\/noscript>/, '');
  check('page has no inline script or style', [...htmlNoNoscript.matchAll(/<script\b([^>]*)>/g)].every(m => /\bsrc=/.test(m[1])) && !/<style/.test(htmlNoNoscript) && !/\sstyle="/.test(htmlNoNoscript));
  check('assets are versioned', html.includes(`app.js?v=${pkg.version}`) && html.includes(`app.css?v=${pkg.version}`) && html.includes(`flow-player.js?v=${pkg.version}`));
  check('asset paths are relative (works under a sub-path)', !/(src|href)="\//.test(html) && !/content="\//.test(html));
  check('page declares language, viewport and a description', /<html lang="en">/.test(html) && /name="viewport"/.test(html) && /name="description"/.test(html));
  check('no external resources in page or css', !/https?:\/\//.test(html.replace(/xmlns="[^"]*"/g, '')) && !/url\(\s*['"]?https?:/.test(css) && !/@import/.test(css));
  check('bundle has no source map or eval', !/sourceMappingURL/.test(js) && !/\beval\(/.test(js) && !/new Function\(/.test(js));
  check('bundle is small (< 250 KB)', js.length < 250_000, `${(js.length / 1024).toFixed(0)} KB`);
  check('bundle does not include the official XSDs', !/XMLSchema/.test(js) && !fs.existsSync(path.join(dist, 'reference')));
  check('the site folder has only the site files and _headers (no config, no source)', fs.readdirSync(dist).sort().join() === ['_headers', 'app.css', 'app.js', 'favicon.svg', 'flow-player.js', 'index.html', 'robots.txt'].join(), fs.readdirSync(dist).sort().join());
  const headers = JSON.parse(fs.readFileSync(path.join(deployDir, 'headers.json'), 'utf8'));
  const csp = headers['Content-Security-Policy'];
  check('CSP forbids everything but same-origin script/style', /default-src 'none'/.test(csp) && /script-src 'self'(;|$)/.test(csp) && /style-src 'self'(;|$)/.test(csp) && !/unsafe-/.test(csp) && /frame-ancestors 'none'/.test(csp) && /connect-src 'self'/.test(csp));
  // _headers (Cloudflare / Netlify format): one rule for every path, with exactly the same headers as nginx.
  const hdr = fs.readFileSync(path.join(dist, '_headers'), 'utf8').split('\n').filter(l => l && !l.startsWith('#'));
  const hdrRules = hdr.slice(1).map(l => l.match(/^  ([A-Za-z-]+): (.+)$/));
  check('_headers has one /* rule with every security header', hdr[0] === '/*' && hdrRules.every(Boolean) && hdrRules.length === Object.keys(headers).length && hdrRules.every(m => headers[m[1]] === m[2]), hdr.join(' | '));
  const nginx = fs.readFileSync(path.join(deployDir, 'nginx.conf'), 'utf8');
  check('nginx config carries every security header and hides the version', Object.keys(headers).every(k => nginx.includes(k)) && nginx.includes('server_tokens off'));
  const container = fs.readFileSync(path.join(deployDir, 'nginx.container.conf'), 'utf8');
  check('container config listens on 8080 and serves /usr/share/nginx/html', /listen 8080;/.test(container) && /listen \[::\]:8080;/.test(container) && /root \/usr\/share\/nginx\/html;/.test(container) && !/listen 80;/.test(container));
  const dockerfile = fs.readFileSync(path.join(deployDir, 'Dockerfile'), 'utf8');
  check('Dockerfile uses an unprivileged nginx image and copies the site folder', /nginx-unprivileged/.test(dockerfile) && /COPY site\/ \/usr\/share\/nginx\/html\//.test(dockerfile));
  check('nginx add_header repeated in every location that sets one', (nginx.match(/Content-Security-Policy/g) || []).length === 3, String((nginx.match(/Content-Security-Policy/g) || []).length));
  check('sample list matches data/messages.json', messages.length === 11 && messages.every(m => fs.existsSync(path.join(root, 'web', 'vendor', 'samples', m.sample))) && messages.every(m => js.includes(m.id)));

  if (!findBrowser()) { console.log('SKIP browser tests: no Edge/Chrome found (set BROWSER_PATH)'); console.log(`\n${pass} passed, ${fail} failed (browser tests skipped)`); process.exit(fail ? 1 : 0); }

  const server = create();
  const port = await listen(server);
  const base = `http://127.0.0.1:${port}`;

  // ---------- server rules ----------
  for (const [p, code] of [['/', 200], ['/app.js', 200], ['/flow-player.js', 200], ['/headers.json', 404], ['/.env', 404], ['/nope.html', 404]]) {
    const r = await fetch(base + p);
    check(`GET ${p} -> ${code}`, r.status === code, String(r.status));
    if (code === 200) check(`GET ${p} sends nosniff and CSP`, r.headers.get('x-content-type-options') === 'nosniff' && !!r.headers.get('content-security-policy'));
  }
  const trav = await fetch(base + '/%2e%2e/package.json');
  check('path traversal is refused', trav.status === 404);

  // ---------- home + navigation ----------
  let page = await openPage(base + '/', { width: 1200, height: 900, dark: true });
  await page.waitFor("document.querySelector('h1')");
  check('home renders', /Learn ISO 20022/.test(await page.eval("document.querySelector('h1').textContent")));
  check('title set', /ISO 20022 Lens/.test(await page.eval('document.title')));
  check('nav has 4 links and marks the current page', (await page.eval("document.querySelectorAll('#nav a').length")) === 4 && (await page.eval("document.querySelector('#nav a[aria-current=page]').textContent")) === 'Home');
  check('skip link and landmarks exist', await page.eval("!!document.querySelector('a.skip[href=\"#main\"]') && !!document.querySelector('header') && !!document.querySelector('main') && !!document.querySelector('footer') && !!document.querySelector('nav[aria-label]')"));
  check('exactly one h1 on home', (await page.eval("document.querySelectorAll('h1').length")) === 1);
  await page.eval("location.hash = '#/samples'"); await page.waitFor("document.title.startsWith('Sample messages')");
  check('hash route changes the page and the title', /Sample messages/.test(await page.eval("document.querySelector('h1').textContent")));
  check('focus moves to the new heading after navigation', await page.eval("document.activeElement === document.querySelector('h1')"));
  await page.eval("location.hash = '#/does-not-exist'"); await page.waitFor("document.querySelector('h1')");
  check('unknown route falls back to home', /Learn ISO 20022/.test(await page.eval("document.querySelector('h1').textContent")));
  check('no console errors on home and navigation', page.logs.length === 0, JSON.stringify(page.logs));
  await page.close();

  // ---------- every scenario plays to the end under the strict CSP ----------
  page = await openPage(base + '/', { width: 1200, height: 900, dark: true });
  const variants = [];
  for (const s of scenarios) {
    if (s.outcome) for (const o of s.outcome.options) variants.push({ s, q: `s=${s.id}&outcome=${o.id}`, label: `${s.id}/${o.id}` });
    else variants.push({ s, q: `s=${s.id}`, label: s.id });
  }
  for (const v of variants) {
    await page.goto(`${base}/#/simulator?${v.q}`);
    await page.reload(300);
    try {
      await page.waitFor("document.querySelectorAll('.flow .msg').length > 0", 8000, 'flow rendered');
      const total = await page.eval("document.querySelectorAll('.flow .msg').length");
      check(`${v.label}: flow rendered with the right number of arrows`, total === v.s.steps.filter(st => !st.when || (st.when.outcome === v.q.split('outcome=')[1])).length, String(total));
      await page.waitFor("document.querySelector('#play') && document.querySelector('#play').textContent.includes('Pause')", 6000, 'autoplay started');
      await page.click('#play'); // pause the autoplay so the test controls the steps
      await page.click('#restart');
      for (let i = 1; i <= total; i++) {
        await page.click('#next');
        const st = await page.eval("document.querySelector('.flow .msg.active')?.getAttribute('data-step')");
        if (st !== String(i)) { check(`${v.label}: step ${i} active`, false, String(st)); break; }
      }
      check(`${v.label}: Next reaches step ${total}; Next is then disabled`, (await page.eval("document.getElementById('next').disabled")) === true);
      check(`${v.label}: caption shows the last step`, new RegExp(`Step ${total} of ${total}`).test(await page.eval("document.getElementById('cap-step').textContent")));
      check(`${v.label}: a status pill is current`, (await page.eval("document.querySelectorAll('.flow .stage.current').length")) === 1);
    } catch (e) { check(`${v.label}: plays`, false, String(e.message).split('\n')[0]); }
  }
  check('no console errors, exceptions or CSP violations while playing all scenarios', page.logs.length === 0, JSON.stringify(page.logs.slice(0, 3)));
  // Only http(s) counts: the browser's own edge:// / chrome:// resources are not requests made by the page.
  const external = page.requests.filter(u => /^https?:/i.test(u) && !u.startsWith(base));
  check('no request left the origin', external.length === 0, external.join(', '));
  await page.close();

  // ---------- simulator form ----------
  page = await openPage(base + '/#/simulator', { width: 1200, height: 900, dark: false });
  await page.waitFor("document.querySelector('.cards')");
  check('simulator does not run until asked', (await page.eval("document.querySelectorAll('.flow').length")) === 0);
  check('5 scenario cards, first one selected or none checked yet', (await page.eval("document.querySelectorAll('.cards input[type=radio]').length")) === 5);
  check('scenario inputs have labels', await page.eval("[...document.querySelectorAll('.cards input')].every(i => document.querySelector('label[for=\"'+i.id+'\"]'))"));
  await page.eval("document.querySelector('.cards input[value=rejected]').click()");
  await page.waitFor("document.querySelector('.options select')");
  check('reason list is offered for the rejected scenario', (await page.eval("document.querySelector('.options select').options.length")) === 10);
  check('reason help text is shown', (await page.eval("document.querySelector('.options .field-help').textContent.length")) > 10);
  await page.eval("document.querySelector('.cards input[value=cancellation]').click()");
  await page.waitFor("document.querySelectorAll('.options input[type=radio]').length === 2");
  await page.eval("document.querySelectorAll('.options input[type=radio]')[1].click()");
  await page.waitFor("document.querySelectorAll('.options select').length >= 2");
  check('rejecting a cancellation asks for the rejection reason as well (3 lists: reason, rejection reason, currency)', (await page.eval("document.querySelectorAll('.options select').length")) === 3, String(await page.eval("document.querySelectorAll('.options select').length")));
  // bad amounts
  for (const bad of ['abc', '-5', '0', '12.345', '1e5']) {
    await page.eval(`(() => { const a = document.querySelector('.options input[type=text]'); a.value = ${JSON.stringify(bad)}; a.dispatchEvent(new Event('input')); })()`);
    await page.click('button[type=submit]'); await page.wait(150);
    check(`amount "${bad}" is refused with a message`, /greater than 0/.test(await page.eval("document.querySelector('.field-error').textContent")) && (await page.eval("document.querySelector('.options input[type=text]').getAttribute('aria-invalid')")) === 'true' && (await page.eval("document.querySelectorAll('.flow').length")) === 0);
  }
  await page.eval("(() => { const a = document.querySelector('.options input[type=text]'); a.value = '99.5'; a.dispatchEvent(new Event('input')); })()");
  check('editing the amount clears the error', (await page.eval("document.querySelector('.field-error').textContent")) === '');
  await page.eval("document.querySelector('.cards input[value=happy-path]').click()");
  await page.waitFor("document.querySelector('.options input[type=text]')");
  await page.eval("(() => { const a = document.querySelector('.options input[type=text]'); a.value = '99.5'; a.dispatchEvent(new Event('input')); const c = document.querySelectorAll('.options select')[0]; c.value = 'GBP'; c.dispatchEvent(new Event('change')); })()");
  await page.click('button[type=submit]');
  await page.waitFor("document.querySelectorAll('.flow .msg').length === 5", 8000, 'flow after submit');
  check('submitting runs the scenario, with the chosen amount and currency', /99\.50 GBP/.test(await page.eval("document.querySelector('.flow .meta').textContent")));
  await page.waitFor("document.activeElement && document.activeElement.classList.contains('result-title')", 4000, 'focus on the result heading');
  check('focus moves to the result heading once the flow is ready', true);
  check('the URL records the choices (shareable)', /#\/simulator\?.*s=happy-path.*amt=99\.5.*ccy=GBP/.test(await page.eval('location.hash')), await page.eval('location.hash'));
  await page.waitFor("document.getElementById('live').textContent.length > 5", 3000, 'live announcement');
  check('the result is announced to screen readers', /is ready\. 5 messages/.test(await page.eval("document.getElementById('live').textContent")), await page.eval("document.getElementById('live').textContent"));

  // open XML, copy, download
  await page.click('#pause, #play'); await page.wait(100);
  if (/Pause/.test(await page.eval("document.getElementById('play').textContent"))) await page.click('#play');
  await page.click('.flow button.open[data-step="2"]');
  await page.waitFor("document.querySelector('.xv-pre code')", 4000, 'xml viewer');
  const xml2 = await page.eval("document.querySelector('.xv-pre').textContent");
  check('Open XML shows the pacs.008 text', xml2.includes('<FIToFICstmrCdtTrf>') && xml2.includes('Ccy="GBP"') && xml2.includes('Simulated by ISO 20022 Lens'));
  check('XML is coloured (tags, comments, strings)', (await page.eval("document.querySelectorAll('.xv-pre .x-tag').length")) > 20 && (await page.eval("document.querySelectorAll('.xv-pre .x-comment').length")) > 3 && (await page.eval("document.querySelectorAll('.xv-pre .x-str').length")) > 0);
  check('the viewer has a heading and it holds the focus', await page.eval("document.activeElement === document.querySelector('.xv-heading')"));
  check('code region is keyboard focusable and named', await page.eval("document.querySelector('.xv-pre').tabIndex === 0 && !!document.querySelector('.xv-pre').getAttribute('aria-label')"));
  await page.eval("[...document.querySelectorAll('.xv-pre .x-tag')].find(t => t.dataset.name === 'UETR').click()");
  const info = await page.eval("document.querySelector('.xv-info').textContent");
  check('clicking a tag explains it and shows its path', /Unique End-to-end Transaction Reference/i.test(info) && /FIToFICstmrCdtTrf › CdtTrfTxInf › PmtId › UETR/.test(info), info.slice(0, 160));
  await page.eval("(() => { const s = document.querySelector('.xv-explain select'); s.value = 'Dbtr'; s.dispatchEvent(new Event('change')); })()");
  check('the tag list also explains a tag', /Debtor/.test(await page.eval("document.querySelector('.xv-info').textContent")));
  check('the tag list only lists tags that have a description', await page.eval("[...document.querySelectorAll('.xv-explain option')].slice(1).every(o => o.textContent.includes(' — '))"));
  await page.eval("[...document.querySelectorAll('.xv-pre .x-tag')].find(t => t.dataset.name === 'Ustrd').click()");
  check('a tag from the hover set is explained', /Unstructured/i.test(await page.eval("document.querySelector('.xv-info').textContent")));
  await page.eval("window.__copied = null; document.execCommand = (c) => { window.__copied = document.activeElement && document.activeElement.value; return true; };");
  await page.eval("document.querySelector('.xv-actions button').click()"); await page.wait(250);
  check('Copy XML confirms the copy', /Copied/.test(await page.eval("document.querySelector('.xv-actions button').textContent")));

  // download all
  await page.eval(`(() => { window.__dl = []; const o = URL.createObjectURL; URL.createObjectURL = (b) => { window.__blob = b; window.__dl.push(b.type + ':' + b.size); return o.call(URL, b); }; HTMLAnchorElement.prototype.click = function () { window.__dlname = this.download; }; })()`);
  await page.click('#openAll'); await page.wait(300);
  check('Download all builds a zip named after the scenario', (await page.eval('window.__dlname')) === 'happy-path-messages.zip', await page.eval('window.__dlname'));
  const zipBytes = await page.eval("(async () => { const b = new Uint8Array(await window.__blob.arrayBuffer()); return Array.from(b); })()");
  const zc = makeZipCheck(Buffer.from(zipBytes));
  check('the zip is valid with 5 well-formed XML files and correct CRCs', zc.ok && zc.names.length === 5 && zc.names[0] === 'happy-path-01-pain.001.xml', zc.error || zc.names.join(','));
  check('zip contents match what the viewer showed', zc.files['happy-path-02-pacs.008.xml'] !== undefined && zc.files['happy-path-02-pacs.008.xml'].includes('Ccy="GBP"'));

  // run again
  const meta1 = await page.eval("document.querySelector('.flow .meta').textContent");
  await page.click('#rerun'); await page.wait(900);
  await page.waitFor("document.querySelectorAll('.flow .msg').length === 5");
  const meta2 = await page.eval("document.querySelector('.flow .meta').textContent");
  check('Run again makes new identifiers, keeps amount and scenario', meta1 !== meta2 && /99\.50 GBP/.test(meta2));
  check('Run again leaves exactly one flow on the page', (await page.eval("document.querySelectorAll('.flow').length")) === 1 && (await page.eval("document.querySelectorAll('#flow-data').length")) === 1);
  check('no console errors in the simulator', page.logs.length === 0, JSON.stringify(page.logs.slice(0, 3)));
  await page.close();

  // ---------- shared links: hostile or broken parameters never break the page ----------
  page = await openPage(base + '/', { width: 1000, height: 800 });
  for (const q of ['s=<img src=x onerror=alert(1)>', 's=cancellation&outcome=%00&reason=%27%22', 's=returned&reason=ZZZZ', 's=rejected&reason=AM04&amt=1e999&ccy=XXX', 's=cover&amt=99999999999999999', 's=' + 'a'.repeat(5000), 's=happy-path&s=cover']) {
    await page.goto(`${base}/#/simulator?${q}`); await page.reload(400);
    let ok = true, why = '';
    try { await page.waitFor("document.querySelector('h1')", 3000); } catch { ok = false; why = 'no h1'; }
    const injected = await page.eval("!!document.querySelector('img[src=x]') || !!window.__xss");
    check(`link "${q.slice(0, 40)}": page still works, nothing injected`, ok && !injected, why);
  }
  await page.goto(`${base}/#/simulator?s=returned&reason=ZZZZ`); await page.reload(400);
  await page.waitFor("document.querySelectorAll('.flow .msg').length === 3");
  check('an unknown reason code falls back to the default (AC04)', /reason AC04/.test(await page.eval("document.querySelector('.flow .meta').textContent")));
  await page.goto(`${base}/#/simulator?s=nope`); await page.reload(400);
  await page.waitFor("document.querySelector('.cards input:checked')");
  check('an unknown scenario id shows the first scenario instead of crashing', (await page.eval("document.querySelector('.cards input:checked').value")) === 'happy-path' && (await page.eval("document.querySelectorAll('.flow .msg').length")) === 5);
  check('no uncaught exceptions from hostile links', page.logs.filter(l => l.startsWith('EXCEPTION')).length === 0, JSON.stringify(page.logs.slice(0, 3)));
  await page.close();

  // ---------- samples ----------
  page = await openPage(base + '/#/samples', { width: 1200, height: 900, dark: true });
  await page.waitFor("document.querySelector('.xv-pre code')");
  check('11 samples listed in 3 families', (await page.eval("document.querySelectorAll('.sample-nav .list-btn').length")) === 11 && (await page.eval("document.querySelectorAll('.sample-nav h2').length")) === 3);
  for (const m of messages) {
    await page.eval(`[...document.querySelectorAll('.list-btn')].find(b => b.querySelector('strong').textContent === ${JSON.stringify(m.id)}).click()`);
    const txt = await page.eval("document.querySelector('.xv-pre').textContent");
    const want = fs.readFileSync(path.join(root, 'web', 'vendor', 'samples', m.sample), 'utf8').replace(/\r\n/g, '\n');
    check(`sample ${m.id} is shown exactly as in samples/`, txt === want);
    const tagsInSample = [...new Set([...want.replace(/<!--[\s\S]*?-->/g, '').matchAll(/<([A-Za-z][A-Za-z0-9]*)[\s>/]/g)].map(x => x[1]))].filter(t => Object.prototype.hasOwnProperty.call(elementsJson, t)).sort().join();
    const tagsListed = (await page.eval("[...document.querySelectorAll('.xv-explain option')].slice(1).map(o => o.value).sort().join()"));
    check(`sample ${m.id}: the explainer lists exactly the described tags it uses`, tagsInSample === tagsListed, `${tagsInSample.split(',').length} vs ${tagsListed.split(',').length}`);
    check(`sample ${m.id} is marked current and URL updated`, (await page.eval("document.querySelector('.list-btn[aria-current=true] strong').textContent")) === m.id && (await page.eval('location.hash')).includes(encodeURIComponent(m.id)));
  }
  await page.goto(`${base}/#/samples?m=camt.053`); await page.reload(400);
  await page.waitFor("document.querySelector('.list-btn[aria-current=true]')");
  check('a shared sample link opens that sample', (await page.eval("document.querySelector('.list-btn[aria-current=true] strong').textContent")) === 'camt.053');
  check('no console errors in samples', page.logs.length === 0, JSON.stringify(page.logs.slice(0, 3)));
  await page.close();

  // ---------- respond ----------
  page = await openPage(base + '/#/respond', { width: 1200, height: 900, dark: true });
  await page.waitFor("document.querySelector('textarea')");
  check('textarea has a label and the privacy statement is visible', await page.eval("!!document.querySelector('label[for=\"'+document.querySelector('textarea').id+'\"]')") && /never leaves|leaves your browser|Nothing you paste/i.test(await page.eval("document.querySelector('.lead').textContent")));
  const setText = t => page.eval(`(() => { const a = document.querySelector('textarea'); a.value = ${JSON.stringify(t)}; a.dispatchEvent(new Event('input')); })()`);
  await setText('hello'); await page.wait(600);
  const helloMsg = await page.eval("document.querySelector('.choice-host').textContent");
  check('plain text is refused with a friendly message', /not complete XML/.test(helloMsg) && /Paste the whole message/.test(helloMsg) && !/Not well-formed XML:/.test(helloMsg) && (await page.eval("document.querySelector('.choice-host [role=alert]') !== null")), helloMsg);
  await setText('<a><b></a>'); await page.wait(600);
  check('broken XML is refused', /not complete XML/.test(await page.eval("document.querySelector('.choice-host').textContent")));
  await setText('<a/>'); await page.wait(600);
  check('valid XML that is not an ISO 20022 message is refused', /does not look like an ISO 20022 message/.test(await page.eval("document.querySelector('.choice-host').textContent")));
  await setText(fs.readFileSync(path.join(root, 'web', 'vendor', 'samples', 'camt.053.xml'), 'utf8')); await page.wait(600);
  check('a message with no replies says so', /not available for camt.053/.test(await page.eval("document.querySelector('.choice-host').textContent")));
  await setText('x'.repeat(250000)); await page.wait(600);
  check('an oversized paste is refused without freezing', /too long/.test(await page.eval("document.querySelector('.choice-host').textContent")));
  await setText(''); await page.wait(600);
  check('clearing the text clears the choices', (await page.eval("document.querySelector('.choice-host').children.length")) === 0);

  for (const type of ['pacs.008', 'pain.001', 'camt.056']) {
    await page.eval(`[...document.querySelectorAll('button')].find(b => b.textContent === 'Load ${type} sample').click()`);
    await page.waitFor("document.querySelector('.choice-host fieldset')");
    const options = await page.eval("[...document.querySelectorAll('.choice-host input[type=radio]')].map(r => r.value).join(',')");
    check(`${type}: reply options listed`, options.length > 3, options);
    const ids = options.split(',');
    for (const opt of ids) {
      await page.eval(`document.querySelector('.choice-host input[value="${opt}"]').click()`);
      await page.click('.choice-host .btn:not(.btn-secondary)');
      await page.waitFor("document.querySelector('.result-host .xv-pre code')", 4000, 'reply');
      const out = await page.eval("document.querySelector('.result-host .xv-pre').textContent");
      const callout = await page.eval("document.querySelector('.result-host .callout').textContent");
      check(`${type} -> ${opt}: reply built, well-formed, linked to the pasted message`, out.startsWith('<?xml') && /<Document xmlns="urn:iso:std:iso:20022:tech:xsd:/.test(out) && /Linked to the open|Built from the open/.test(callout), callout.slice(0, 100));
      if (type === 'pacs.008' && ['accept', 'reject', 'return', 'recall'].includes(opt)) check(`${type} -> ${opt}: carries the sample's MsgId and UETR`, out.includes('MSG-2026-0001') && out.includes('eb6305c9-1f7f-49de-aed0-16487c27b42d'));
    }
  }
  // file upload
  await page.eval("document.querySelector('textarea').value = ''; document.querySelector('textarea').dispatchEvent(new Event('input'))");
  await page.setFile('input[type=file]', path.join(root, 'web', 'vendor', 'samples', 'pacs.008.xml')); await page.wait(700);
  check('opening an .xml file fills the box and finds replies', (await page.eval("document.querySelector('textarea').value.length")) > 500 && (await page.eval("document.querySelectorAll('.choice-host input[type=radio]').length")) > 3);
  // pasted text is escaped, never run
  const evil = fs.readFileSync(path.join(root, 'web', 'vendor', 'samples', 'pacs.008.xml'), 'utf8').replace('Acme GmbH', '<img src=x onerror=window.__xss=1>').replace('Invoice 7788 January services', '&lt;script&gt;window.__xss=2&lt;/script&gt;');
  await setText(evil); await page.waitFor("document.querySelector('.choice-host input[value=reject]')", 3000).catch(() => {});
  await page.eval("(document.querySelector('.choice-host input[value=accept]') || {click(){}}).click()"); await page.eval("(document.querySelector('.choice-host .btn:not(.btn-secondary)') || {click(){}}).click()"); await page.wait(400);
  check('markup inside a pasted message is shown as text and never runs', !(await page.eval('!!window.__xss')) && !(await page.eval("!!document.querySelector('img[src=x]')")));
  check('pasting made no network request to any other server', page.requests.filter(u => /^https?:/i.test(u) && !u.startsWith(base)).length === 0);
  check('no console errors in respond', page.logs.length === 0, JSON.stringify(page.logs.slice(0, 3)));
  await page.close();

  // ---------- themes, motion, keyboard ----------
  for (const dark of [true, false]) {
    page = await openPage(base + '/#/simulator?s=happy-path', { width: 1200, height: 900, dark });
    await page.waitFor("document.querySelectorAll('.flow .msg').length === 5");
    const bg = await page.eval("getComputedStyle(document.body).backgroundColor");
    check(`${dark ? 'dark' : 'light'} system theme is followed`, dark ? bg === 'rgb(30, 30, 30)' : bg === 'rgb(255, 255, 255)', bg);
    check(`${dark ? 'dark' : 'light'}: flow view uses the page palette (text is readable)`, await page.eval("(() => { const c = getComputedStyle(document.querySelector('.flow .caption')).color; return c !== getComputedStyle(document.body).backgroundColor; })()"));
    const label = await page.eval("document.getElementById('theme').textContent");
    check(`theme button offers the other theme (${label})`, label === (dark ? 'Light theme' : 'Dark theme'));
    await page.click('#theme'); await page.wait(150);
    const bg2 = await page.eval("getComputedStyle(document.body).backgroundColor");
    check('the toggle overrides the system setting and is remembered', bg2 !== bg && (await page.eval("localStorage.getItem('iso20022-theme')")) === (dark ? 'light' : 'dark'));
    await page.reload(700);
    check('the choice survives a reload', (await page.eval("getComputedStyle(document.body).backgroundColor")) === bg2);
    await page.close();
  }
  page = await openPage(base + '/#/simulator?s=happy-path', { width: 1200, height: 900, dark: true, reduce: true });
  await page.waitFor("document.querySelectorAll('.flow .msg').length === 5");
  await page.wait(1500);
  check('reduced motion: nothing plays by itself', (await page.eval("document.querySelectorAll('.flow .msg.on').length")) === 0 && /Play|Ready/.test(await page.eval("document.getElementById('cap-title').textContent + document.getElementById('play').textContent")));
  await page.click('#next');
  check('reduced motion: Next still steps', (await page.eval("document.querySelector('.flow .msg.active')?.getAttribute('data-step')")) === '1');
  check('reduced motion: no envelope animation running', (await page.eval("document.getAnimations().filter(a => a.effect && a.effect.target && a.effect.target.id === 'env').length")) === 0);
  await page.close();

  // Pressing Play at once and then Restart must not let the delayed autoplay start the flow again.
  page = await openPage(base + '/#/simulator?s=happy-path', { width: 1200, height: 900, dark: true });
  await page.waitFor("document.querySelectorAll('.flow .msg').length === 5");
  await page.click('#play'); await page.click('#restart');
  await page.wait(2500);
  check('Play then Restart straight away: nothing starts by itself afterwards', (await page.eval("document.querySelector('.flow .msg.active')?.getAttribute('data-step') || 'none'")) === 'none' && /Play/.test(await page.eval("document.getElementById('play').textContent")));
  await page.eval("document.activeElement.blur()");
  await page.key('ArrowRight', 'ArrowRight', 39); await page.wait(150);
  check('right arrow key steps forward', (await page.eval("document.querySelector('.flow .msg.active')?.getAttribute('data-step')")) === '1');
  await page.key('ArrowRight', 'ArrowRight', 39); await page.wait(150);
  await page.key('ArrowLeft', 'ArrowLeft', 37); await page.wait(150);
  check('left arrow key steps back', (await page.eval("document.querySelector('.flow .msg.active')?.getAttribute('data-step')")) === '1');
  await page.eval("document.querySelector('#theme').focus()");
  await page.key('ArrowRight', 'ArrowRight', 39); await page.wait(150);
  check('arrow keys do not steal the keys from controls outside the flow', (await page.eval("document.querySelector('.flow .msg.active')?.getAttribute('data-step')")) === '1');
  await page.close();
  page = await openPage(base + '/#/simulator', { width: 1200, height: 900 });
  await page.waitFor("document.querySelector('.cards')");
  await page.eval("document.activeElement.blur()");
  await page.key('Tab', 'Tab', 9);
  check('the first Tab stop is the skip link', await page.eval("document.activeElement && document.activeElement.classList.contains('skip')"));
  check('every button and field has an accessible name', await page.eval("[...document.querySelectorAll('button, input, select, textarea')].every(e => (e.getAttribute('aria-label') || e.textContent.trim() || (e.labels && e.labels.length) || e.title || e.type === 'radio'))"));
  check('no duplicate ids on the page', await page.eval("(() => { const ids = [...document.querySelectorAll('[id]')].map(e => e.id); return ids.length === new Set(ids).size; })()"));
  await page.close();

  // ---------- phone width ----------
  page = await openPage(base + '/#/simulator?s=cover', { width: 360, height: 800, dark: false, scale: 2 });
  await page.waitFor("document.querySelectorAll('.flow .msg').length === 5");
  await page.wait(500);
  const over = await page.eval("document.documentElement.scrollWidth - document.documentElement.clientWidth");
  check('phone width: the page does not scroll sideways', over <= 0, `${over}px`);
  await page.click('#play'); await page.click('#restart');
  await page.click('#next'); await page.click('#next'); await page.click('#next'); await page.wait(900);
  const view = await page.eval("(() => { const d = document.querySelector('.flow .diagram'); const a = document.querySelector('.flow .msg.active .arrow').getBoundingClientRect(); const b = d.getBoundingClientRect(); return { scrolled: d.scrollLeft, visible: a.right > b.left && a.left < b.right, pageMoved: document.documentElement.scrollLeft }; })()");
  check('phone width: stepping scrolls the diagram so the current arrow is visible (and not the page)', view.visible && view.pageMoved === 0, JSON.stringify(view));
  check('phone width: the diagram scrolls inside its own box and is reachable by keyboard', await page.eval("(() => { const d = document.querySelector('.flow .diagram'); return d.tabIndex === 0 && d.scrollWidth >= d.clientWidth; })()"));
  const smallTargets = await page.eval("[...document.querySelectorAll('.flow button, #theme, .nav-link')].filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.height < 32); }).map(e => e.textContent.trim()).join('|')");
  check('phone width: buttons are at least 32px tall', smallTargets === '', smallTargets);
  await page.goto(`${base}/#/samples`); await page.reload(500);
  await page.waitFor("document.querySelector('.xv-pre')");
  check('phone width: samples page does not scroll sideways', (await page.eval("document.documentElement.scrollWidth - document.documentElement.clientWidth")) <= 0);
  await page.goto(`${base}/#/respond`); await page.reload(500);
  check('phone width: respond page does not scroll sideways', (await page.eval("document.documentElement.scrollWidth - document.documentElement.clientWidth")) <= 0);
  await page.close();

  // ---------- served from a sub-path (reverse proxy / CloudFront path) ----------
  const sub = create('/iso');
  const subPort = await listen(sub);
  page = await openPage(`http://127.0.0.1:${subPort}/iso/#/simulator?s=happy-path`, { width: 1200, height: 900 });
  try {
    await page.waitFor("document.querySelectorAll('.flow .msg').length === 5", 8000, 'flow under /iso');
    check('works when served under a sub-path (/iso/)', page.logs.length === 0, JSON.stringify(page.logs));
  } catch (e) { check('works when served under a sub-path (/iso/)', false, e.message); }
  await page.close();
  sub.close();

  // ---------- plain http (no clipboard API) ----------
  // 127.0.0.1 is treated as secure, so make the clipboard unavailable the way a plain-http EC2 host would.
  page = await openPage(base + '/#/samples', { width: 1000, height: 800, permissions: false });
  await page.waitFor("document.querySelector('.xv-actions button')");
  await page.eval("Object.defineProperty(window, 'isSecureContext', { value: false }); window.__legacy = 0; document.execCommand = () => { window.__legacy++; return true; };");
  await page.eval("document.querySelector('.xv-actions button').click()"); await page.wait(300);
  check('Copy XML falls back to the legacy copy on a non-secure page', (await page.eval('window.__legacy')) === 1 && /Copied/.test(await page.eval("document.querySelector('.xv-actions button').textContent")));
  await page.close();

  server.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('ERROR', e); process.exit(2); });
