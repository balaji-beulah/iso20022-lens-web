// Shared by the VS Code flow view and the website: the flow view's stylesheet and its player script.
// Kept as plain strings so that the extension can inline them (with a nonce) and the website can
// write them out as static files. No imports, no vscode, no DOM.
//
// The CSS reads VS Code theme variables (--vscode-*) with dark fallbacks; the website defines the same
// variables in its theme.css. The player script expects acquireVsCodeApi() to exist (the website
// provides a stand-in) and a <script type="application/json" id="flow-data"> element with the run data.

export const FLOW_CSS = `  :root {
    --pain: var(--vscode-charts-purple, #a371f7);
    --pacs: var(--vscode-charts-blue, #3794ff);
    --camt: var(--vscode-charts-green, #89d185);
    --bad: var(--vscode-charts-red, #f14c4c);
    --warn: var(--vscode-charts-orange, #d18616);
    --ref: var(--vscode-charts-yellow, #cca700);
    --muted: var(--vscode-descriptionForeground, #888);
    --line: var(--vscode-panel-border, #555);
    --bg: var(--vscode-editor-background, #1e1e1e);
  }
  body { font-family: var(--vscode-font-family); font-size: var(--vscode-font-size); color: var(--vscode-foreground); background: var(--bg); padding: 12px 20px 40px; }
  h2 { margin: 0 0 4px; font-size: 1.3em; }
  .summary { color: var(--muted); margin: 0 0 4px; max-width: 900px; }
  .meta { color: var(--muted); font-size: .9em; margin: 4px 0 10px; }
  .meta code { font-family: var(--vscode-editor-font-family); }
  .controls, .toolbar { margin: 8px 0; display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
  button, select { font: inherit; }
  button { background: var(--vscode-button-background); color: var(--vscode-button-foreground); border: none; padding: 4px 10px; border-radius: 2px; cursor: pointer; }
  button:hover:not(:disabled) { background: var(--vscode-button-hoverBackground); }
  button:disabled { opacity: .45; cursor: default; }
  button.secondary { background: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground); }
  button.toggle[aria-pressed="true"] { outline: 1px solid var(--vscode-focusBorder); }
  button:focus-visible, select:focus-visible, .msg:focus-visible .hit { outline: 1px solid var(--vscode-focusBorder); outline-offset: 1px; }
  select { background: var(--vscode-dropdown-background); color: var(--vscode-dropdown-foreground); border: 1px solid var(--vscode-dropdown-border, var(--line)); padding: 3px 4px; }
  .controls label { color: var(--muted); font-size: .9em; }
  .stages { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; list-style: none; padding: 0; margin: 10px 0 6px; }
  .stage { padding: 3px 12px; border-radius: 12px; border: 1px solid var(--line); color: var(--muted); font-size: .9em; transition: background-color .3s, color .3s, border-color .3s; }
  .stage-sep { color: var(--muted); }
  .stage.done { color: var(--vscode-foreground); }
  .tone-progress.done, .tone-progress.current { border-color: var(--pacs); }
  .tone-good.done, .tone-good.current { border-color: var(--camt); }
  .tone-bad.done, .tone-bad.current { border-color: var(--bad); }
  .tone-warn.done, .tone-warn.current { border-color: var(--warn); }
  .stage.current { color: var(--bg); font-weight: 600; }
  .tone-progress.current { background: var(--pacs); } .tone-good.current { background: var(--camt); }
  .tone-bad.current { background: var(--bad); } .tone-warn.current { background: var(--warn); }
  .caption { border: 1px solid var(--line); border-left: 4px solid var(--pacs); border-radius: 4px; padding: 8px 12px; margin: 8px 0 12px; max-width: 980px; min-height: 5.5em; }
  .caption.fam-pain { border-left-color: var(--pain); } .caption.fam-pacs { border-left-color: var(--pacs); } .caption.fam-camt { border-left-color: var(--camt); }
  .cap-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .cap-step { color: var(--muted); font-size: .9em; }
  .caption p { margin: 4px 0; }
  .cap-route { color: var(--muted); font-size: .9em; }
  .cap-status { font-weight: 600; }
  .cap-links { margin: 4px 0 0; padding-left: 18px; font-size: .92em; }
  .cap-links li { margin: 2px 0; }
  .cap-links .ref { color: var(--ref); font-family: var(--vscode-editor-font-family); }
  .cap-carry { color: var(--muted); font-size: .9em; margin: 4px 0 0; }
  .diagram { overflow-x: auto; }
  svg { display: block; }
  .lane rect { fill: var(--vscode-sideBar-background, transparent); stroke: var(--line); transition: stroke .3s; }
  .lane.customer rect { stroke-dasharray: 4 3; }
  .lane.on rect { stroke: var(--vscode-focusBorder, var(--pacs)); stroke-width: 2; }
  .lane-title { text-anchor: middle; font-weight: 600; fill: var(--vscode-foreground); font-size: 12px; }
  .lane-sub { text-anchor: middle; fill: var(--muted); font-size: 10.5px; font-family: var(--vscode-editor-font-family); }
  .lifeline { stroke: var(--line); stroke-dasharray: 3 4; }
  .msg { cursor: pointer; outline: none; }
  .msg.off { display: none; }
  .msg .hit { fill: transparent; }
  .msg .arrow { stroke-width: 2; fill: none; stroke-dasharray: 1; }
  .msg-label { text-anchor: middle; font-size: 12px; fill: var(--vscode-foreground); font-family: var(--vscode-editor-font-family);
    paint-order: stroke; stroke: var(--bg); stroke-width: 5px; stroke-linejoin: round; }
  .fam-pain .arrow { stroke: var(--pain); } .fam-pain .arrow-head { fill: var(--pain); }
  .fam-pacs .arrow { stroke: var(--pacs); } .fam-pacs .arrow-head { fill: var(--pacs); }
  .fam-camt .arrow { stroke: var(--camt); } .fam-camt .arrow-head { fill: var(--camt); }
  .msg:hover .hit, .msg.active .hit { fill: var(--vscode-list-hoverBackground, rgba(128,128,128,.15)); }
  .msg.active .msg-label { font-weight: 700; }
  .msg.target .arrow { stroke-width: 4; }
  .env { opacity: 0; pointer-events: none; }
  .env rect { stroke: var(--bg); stroke-width: 1.5; }
  .env path { fill: none; stroke: var(--bg); stroke-width: 1.6; }
  .env.fam-pain rect { fill: var(--pain); } .env.fam-pacs rect { fill: var(--pacs); } .env.fam-camt rect { fill: var(--camt); }
  .ref-curve { fill: none; stroke: var(--ref); stroke-width: 2; stroke-dasharray: 6 4; }
  .ref-dot { fill: var(--ref); }
  .ref-label { text-anchor: start; font-size: 11px; fill: var(--ref); font-family: var(--vscode-editor-font-family);
    paint-order: stroke; stroke: var(--bg); stroke-width: 5px; stroke-linejoin: round; }
  .legend { display: flex; gap: 14px; flex-wrap: wrap; color: var(--muted); font-size: .85em; margin-top: 6px; }
  .legend i { display: inline-block; width: 14px; height: 3px; vertical-align: middle; margin-right: 4px; }
  .legend .l-pain { background: var(--pain); } .legend .l-pacs { background: var(--pacs); } .legend .l-camt { background: var(--camt); }
  .legend .l-ref { background: none; border-top: 2px dashed var(--ref); height: 0; }
  .details { display: grid; grid-template-columns: repeat(auto-fill, minmax(330px, 1fr)); gap: 12px; margin-top: 18px; }
  .detail { border: 1px solid var(--line); border-radius: 4px; padding: 10px 12px; }
  .detail.hidden { display: none; }
  .detail.active { border-color: var(--vscode-focusBorder); box-shadow: 0 0 0 1px var(--vscode-focusBorder); }
  .detail header { display: flex; align-items: center; gap: 8px; }
  .detail h3 { font-size: 1em; margin: 0; flex: 1; }
  .detail p { margin: 6px 0; }
  .who { color: var(--muted); font-size: .9em; }
  .badge { font-family: var(--vscode-editor-font-family); font-size: .85em; padding: 1px 6px; border-radius: 3px; color: var(--bg); }
  .badge.fam-pain { background: var(--pain); } .badge.fam-pacs { background: var(--pacs); } .badge.fam-camt { background: var(--camt); }
  table { border-collapse: collapse; width: 100%; font-size: .92em; }
  th { text-align: left; font-weight: normal; color: var(--muted); padding: 2px 8px 2px 0; white-space: nowrap; vertical-align: top; }
  td { padding: 2px 0; }
  code { font-family: var(--vscode-editor-font-family); }
  td code { overflow-wrap: anywhere; cursor: pointer; }
  tr.linked code { color: var(--vscode-textLink-foreground); }
  tr.hl td, tr.hl th { background: var(--vscode-editor-findMatchHighlightBackground, rgba(234,92,0,.33)); }
  .chip { white-space: nowrap; display: inline-block; font-size: .75em; border: 1px solid var(--line); border-radius: 8px; padding: 0 5px; color: var(--muted); cursor: help; }
  .hint { color: var(--muted); font-size: .9em; }
  .disclaimer { color: var(--muted); font-size: .85em; margin-top: 20px; }`;

export const FLOW_PLAYER_JS = `(function () {
  var vscode = acquireVsCodeApi();
  var D = JSON.parse(document.getElementById('flow-data').textContent);
  var N = D.msgs.length;
  var NS = 'http://www.w3.org/2000/svg';
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var step = 0, all = false, playing = false, timer = null, speed = 1;

  var $ = function (id) { return document.getElementById(id); };
  var all$ = function (sel) { return Array.prototype.slice.call(document.querySelectorAll(sel)); };
  var groups = all$('.msg'), details = all$('.detail'), lanes = all$('.lane'), pills = all$('.stage');
  var linksLayer = $('links'), env = $('env');

  var typeOf = function (s) { return D.msgs[s - 1].type; };

  function el(tag, attrs, text) {
    var e = document.createElementNS(NS, tag);
    for (var k in attrs) { e.setAttribute(k, attrs[k]); }
    if (text !== undefined) { e.textContent = text; }
    return e;
  }

  function setCaption() {
    var cap = $('caption');
    var badge = $('cap-badge');
    var m = step > 0 ? D.msgs[step - 1] : null;
    cap.className = 'caption ' + (m ? m.fam : '');
    $('cap-links').textContent = '';
    if (!m) {
      badge.textContent = '';
      badge.className = 'badge';
      $('cap-title').textContent = reduce ? 'Ready' : 'Starting...';
      $('cap-step').textContent = N + ' messages';
      $('cap-route').textContent = '';
      $('cap-note').textContent = reduce
        ? 'Use Next to step through this payment one message at a time, or choose Show all.'
        : 'Press Play to follow this payment one message at a time, or choose Show all.';
      $('cap-status').textContent = '';
      $('cap-carry').textContent = '';
      return;
    }
    badge.textContent = m.type;
    badge.className = 'badge ' + m.fam;
    $('cap-title').textContent = m.title;
    $('cap-step').textContent = 'Step ' + m.step + ' of ' + N;
    $('cap-route').textContent = m.from + ' \\u2192 ' + m.to;
    $('cap-note').textContent = m.note;
    var def = D.stages.filter(function (s) { return s.id === m.stage; })[0];
    $('cap-status').textContent = def ? 'Status: ' + def.label + (m.caption ? '. ' + m.caption : '') : (m.caption || '');
    m.links.forEach(function (l) {
      var li = document.createElement('li');
      var ref = document.createElement('span');
      ref.className = 'ref';
      ref.textContent = l.field + ' ' + l.value;
      li.appendChild(ref);
      li.appendChild(document.createTextNode(' points back to ' + l.toField + ' of step ' + l.toStep + ' (' + typeOf(l.toStep) + ')'));
      $('cap-links').appendChild(li);
    });
    $('cap-carry').textContent = m.carries.length
      ? m.carries.join(' and ') + (m.carries.length > 1 ? ' are' : ' is') + ' copied unchanged from the earlier messages.'
      : '';
  }

  function setStages() {
    var cur = null, visited = {};
    for (var i = 0; i < step; i++) { visited[D.msgs[i].stage] = true; }
    if (step > 0) { cur = D.msgs[step - 1].stage; }
    else if (all) { cur = D.msgs[N - 1].stage; }
    pills.forEach(function (p) {
      var id = p.getAttribute('data-stage');
      var state = id === cur ? 'current' : (visited[id] || (all && step === 0) ? 'done' : 'future');
      p.className = 'stage ' + p.className.split(' ')[1] + ' ' + state;
    });
  }

  // Curves from the current message to the earlier messages its identifiers refer to.
  // Each curve leaves the right end of its arrow and runs down the right edge of the lanes, in the
  // strip beyond them. Its label sits in that strip too, stacked from the current row, so no label
  // can land on a message arrow.
  function drawLinks(animate, delay) {
    linksLayer.textContent = '';
    if (step === 0) { return; }
    var m = D.msgs[step - 1];
    var byTarget = {}, order = [];
    m.links.forEach(function (l) {
      if (!byTarget[l.toStep]) { byTarget[l.toStep] = []; order.push(l.toStep); }
      byTarget[l.toStep].push(l);
    });
    var edge = D.lanesWidth + 12;
    var cursor = m.y - 12;
    order.forEach(function (to) {
      var t = D.msgs[to - 1];
      var xs = Math.max(m.x1, m.x2) + 8, xt = Math.max(t.x1, t.x2) + 8;
      // With both control points at cx, the curve peaks at x = edge (the midpoint of a cubic).
      var cx = (edge - 0.125 * (xs + xt)) / 0.75;
      var path = el('path', { 'class': 'ref-curve', d: 'M ' + xs + ' ' + m.y + ' C ' + cx + ' ' + m.y + ', ' + cx + ' ' + t.y + ', ' + xt + ' ' + t.y });
      var dot = el('circle', { 'class': 'ref-dot', cx: xt, cy: t.y, r: 4 });
      var lines = ['step ' + to + ' (' + t.type + ')'].concat(byTarget[to].map(function (l) { return l.field + ' → ' + l.toField; }));
      var label = el('text', { 'class': 'ref-label', x: D.lanesWidth + 26, y: cursor });
      lines.forEach(function (line, i) { label.appendChild(el('tspan', { x: D.lanesWidth + 26, dy: i === 0 ? 0 : 14 }, line)); });
      cursor += lines.length * 14 + 12;
      var group = el('g', {});
      group.appendChild(path); group.appendChild(dot); group.appendChild(label);
      linksLayer.appendChild(group);
      if (animate && group.animate) {
        group.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 400, delay: delay, fill: 'backwards' });
      }
    });
  }

  // When the diagram is wider than its box (a phone), scroll the box so the arrow that just played is in view.
  // Only the box scrolls; the page itself never moves.
  function keepInView(cur) {
    var box = document.querySelector('.diagram');
    if (!cur || !box || box.scrollWidth <= box.clientWidth + 1) { return; }
    var svg = $('svg'), scale = svg.getBoundingClientRect().width / D.width || 1;
    var from = Math.min(cur.x1, cur.x2) * scale, to = Math.max(cur.x1, cur.x2) * scale;
    var pad = 24, left = box.scrollLeft, right = left + box.clientWidth;
    var target = left;
    if (to + pad > right) { target = to + pad - box.clientWidth; }
    if (from - pad < target) { target = Math.max(0, from - pad); }
    if (Math.abs(target - left) > 1) { box.scrollTo ? box.scrollTo({ left: target, behavior: reduce ? 'auto' : 'smooth' }) : (box.scrollLeft = target); }
  }

  function render(animate, travel) {
    groups.forEach(function (g, i) {
      var s = i + 1;
      g.setAttribute('class', 'msg ' + D.msgs[i].fam + ((all || s <= step) ? ' on' : ' off') + (s === step ? ' active' : ''));
    });
    var targets = step > 0 ? D.msgs[step - 1].links.map(function (l) { return l.toStep; }) : [];
    groups.forEach(function (g, i) { if (targets.indexOf(i + 1) >= 0) { g.setAttribute('class', g.getAttribute('class') + ' target'); } });
    details.forEach(function (d, i) {
      var s = i + 1;
      d.className = 'detail' + ((all || s <= step) ? '' : ' hidden') + (s === step ? ' active' : '');
    });
    var cur = step > 0 ? D.msgs[step - 1] : null;
    lanes.forEach(function (l) {
      var id = l.getAttribute('data-lane');
      l.setAttribute('class', l.getAttribute('class').replace(' on', '') + (cur && (cur.fromId === id || cur.toId === id) ? ' on' : ''));
    });
    setStages();
    setCaption();
    drawLinks(animate && !reduce, travel);
    keepInView(cur);

    $('back').disabled = step === 0;
    $('next').disabled = step >= N;
    $('play').textContent = playing ? '\\u23f8 Pause' : '\\u25b6 Play';
    $('play').setAttribute('aria-label', playing ? 'Pause' : 'Play');
    $('all').setAttribute('aria-pressed', all ? 'true' : 'false');
  }

  // The envelope travels along the new arrow while the line is drawn behind it.
  function travelMs() { return 1100 / speed; }
  function animateArrow(s) {
    var m = D.msgs[s - 1], g = groups[s - 1], dur = travelMs();
    if (reduce || !g.querySelector('.arrow').animate) { return; }
    g.querySelector('.arrow').animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], { duration: dur, easing: 'ease-in-out', fill: 'backwards' });
    ['.arrow-head', '.msg-label'].forEach(function (sel) {
      g.querySelector(sel).animate([{ opacity: 0 }, { opacity: 1 }], { duration: dur * 0.25, delay: dur * 0.75, fill: 'backwards' });
    });
    env.setAttribute('class', 'env ' + m.fam);
    env.animate(
      [{ transform: 'translate(' + m.x1 + 'px,' + m.y + 'px)', opacity: 1 }, { transform: 'translate(' + m.x2 + 'px,' + m.y + 'px)', opacity: 1 }],
      { duration: dur, easing: 'ease-in-out' }
    );
  }

  function go(n, animate) {
    step = Math.max(0, Math.min(N, n));
    render(animate, travelMs());
    if (animate && step > 0) { animateArrow(step); }
  }

  function stop() { playing = false; if (timer) { clearTimeout(timer); timer = null; } }
  function tick() {
    if (!playing) { return; }
    if (step >= N) { stop(); render(false, 0); return; }
    go(step + 1, true);
    timer = setTimeout(tick, (reduce ? 2000 : 3800) / speed);
  }
  function play() {
    if (playing) { return; }
    // The delayed autoplay may still be pending when the user presses Play first; cancel it so it
    // cannot fire later (after a Pause or Restart) and start the flow again.
    if (timer) { clearTimeout(timer); timer = null; }
    if (all || step >= N) { all = false; step = 0; }
    playing = true;
    tick();
  }

  $('play').addEventListener('click', function () { if (playing) { stop(); render(false, 0); } else { play(); } });
  $('next').addEventListener('click', function () { stop(); go(step + 1, true); });
  $('back').addEventListener('click', function () { stop(); go(step - 1, false); });
  $('restart').addEventListener('click', function () { stop(); all = false; go(0, false); });
  $('all').addEventListener('click', function () { stop(); all = !all; render(false, 0); });
  $('speed').addEventListener('change', function (e) { speed = parseFloat(e.target.value) || 1; });
  // Arrow keys step through the flow, but never while typing in a form field, and only when the
  // focus is on the page itself or inside the flow (a website can have other controls around it).
  var flowRoot = document.querySelector('.flow') || document.body;
  function onKey(e) {
    var t = e.target;
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) { return; }
    if (t && (/^(SELECT|INPUT|TEXTAREA)$/.test(t.tagName) || t.isContentEditable)) { return; }
    if (t && t !== document.body && t !== document.documentElement && !flowRoot.contains(t)) { return; }
    if (e.key === 'ArrowRight') { e.preventDefault(); stop(); go(step + 1, true); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); stop(); go(step - 1, false); }
  }
  // A page that mounts the flow more than once (the website) must not stack timers or key handlers.
  if (window.__flowCleanup) { window.__flowCleanup(); }
  window.__flowCleanup = function () { stop(); document.removeEventListener('keydown', onKey); window.__flowCleanup = null; };
  document.addEventListener('keydown', onKey);

  groups.forEach(function (g) {
    var s = Number(g.getAttribute('data-step'));
    g.addEventListener('click', function () { stop(); go(s, false); });
    g.addEventListener('dblclick', function () { vscode.postMessage({ type: 'open', step: s }); });
    g.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); stop(); go(s, false); } });
  });
  all$('button.open').forEach(function (b) { b.addEventListener('click', function () { vscode.postMessage({ type: 'open', step: Number(b.getAttribute('data-step')) }); }); });
  $('openAll').addEventListener('click', function () { vscode.postMessage({ type: 'openAll' }); });
  $('rerun').addEventListener('click', function () { vscode.postMessage({ type: 'rerun' }); });
  $('other').addEventListener('click', function () { vscode.postMessage({ type: 'pick' }); });

  // Click a value to highlight every row with the same value; click it again to clear.
  var highlighted = null;
  all$('td code').forEach(function (c) {
    c.addEventListener('click', function () {
      highlighted = highlighted === c.textContent ? null : c.textContent;
      all$('tr').forEach(function (tr) {
        var code = tr.querySelector('td code');
        tr.classList.toggle('hl', highlighted !== null && !!code && code.textContent === highlighted);
      });
    });
  });

  // Start: with reduced motion the user steps manually; otherwise the payment plays once.
  render(false, 0);
  if (!reduce) { timer = setTimeout(play, 700); }
})();`;
