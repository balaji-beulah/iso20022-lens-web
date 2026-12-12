// HTML for the flow view: an animated sequence diagram of one simulation run.
//  - Play mode steps through the messages one at a time (envelope travels along the arrow),
//    with a plain-English caption and a payment status bar.
//  - Link curves show which earlier message an identifier refers back to.
//  - "Show all" displays the whole diagram at once.
// Pure function, no vscode imports. The CSP allows only nonce-tagged styles and scripts,
// so there are no style="" attributes in the markup.

import { SimRun } from './engine';
import { FLOW_CSS, FLOW_PLAYER_JS } from './flowAssets';

const esc = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const FAMILY_CLASS: Record<string, string> = { pain: 'fam-pain', pacs: 'fam-pacs', camt: 'fam-camt' };
const famOf = (type: string): string => FAMILY_CLASS[type.slice(0, 4)] ?? '';

/** Values that appear in more than one message are the links worth highlighting. */
function sharedValues(run: SimRun): Set<string> {
  const seen = new Map<string, number>();
  for (const m of run.messages) {
    for (const v of new Set(m.keys.map(k => k.value))) {
      seen.set(v, (seen.get(v) ?? 0) + 1);
    }
  }
  // Skip short status codes (ACSC, CRDT) and amounts; keep ids and UETRs.
  const isAmount = (v: string): boolean => /^\d+(\.\d+)?( [A-Z]{3})?$/.test(v);
  return new Set([...seen].filter(([v, n]) => n > 1 && v.length > 4 && !isAmount(v)).map(([v]) => v));
}

/** The pieces of the flow view page, so the VS Code webview and the website can assemble it their own way. */
export interface FlowParts {
  title: string;
  /** Everything inside <body> except the scripts: heading, controls, diagram, details. */
  bodyHtml: string;
  /** JSON for <script type="application/json" id="flow-data">; "<" is already escaped. */
  dataJson: string;
}

export function renderFlowParts(run: SimRun): FlowParts {
  const laneW = Math.max(170, Math.floor(640 / run.lanes.length));
  const left = 30;
  const top = 64;
  const rowH = 72;
  const lanesWidth = left * 2 + laneW * run.lanes.length;
  const linkPad = run.messages.some(m => m.links.length) ? 230 : 0;
  const width = lanesWidth + linkPad;
  const height = top + rowH * run.messages.length + 30;
  const laneX = (id: string): number => left + laneW * run.lanes.indexOf(id) + laneW / 2;
  const rowY = (i: number): number => top + rowH * i + 36;
  const ctx = run.context;
  const sub: Record<string, string> = {
    debtor: ctx.debtor.name,
    creditor: ctx.creditor.name,
    debtorAgent: ctx.debtorAgent.bic,
    creditorAgent: ctx.creditorAgent.bic,
    correspondent: ctx.correspondent.bic
  };
  const actorLabel = (id: string): string => run.actors[id]?.label ?? id;

  const lanes = run.lanes
    .map(id => {
      const x = laneX(id);
      const a = run.actors[id];
      return `<g class="lane ${a?.kind === 'bank' ? 'bank' : 'customer'}" data-lane="${esc(id)}">
  <rect x="${x - 72}" y="8" width="144" height="40" rx="6" />
  <text x="${x}" y="25" class="lane-title">${esc(a?.label ?? id)}</text>
  <text x="${x}" y="40" class="lane-sub">${esc(sub[id] ?? '')}</text>
  <line x1="${x}" y1="48" x2="${x}" y2="${height - 10}" class="lifeline" />
</g>`;
    })
    .join('\n');

  const arrows = run.messages
    .map((m, i) => {
      const y = rowY(i);
      const x1 = laneX(m.from);
      const x2 = laneX(m.to);
      const dir = x2 >= x1 ? 1 : -1;
      const head = `${x2},${y} ${x2 - dir * 9},${y - 5} ${x2 - dir * 9},${y + 5}`;
      return `<g class="msg ${famOf(m.type)} on" data-step="${m.step}" tabindex="0" role="button" aria-label="Step ${m.step}: ${esc(m.type)}">
  <rect class="hit" x="${Math.min(x1, x2)}" y="${y - 30}" width="${Math.abs(x2 - x1)}" height="44" />
  <path class="arrow" d="M ${x1} ${y} L ${x2 - dir * 8} ${y}" pathLength="1" />
  <polygon points="${head}" class="arrow-head" />
  <text x="${(x1 + x2) / 2}" y="${y - 9}" class="msg-label">${m.step}. ${esc(m.type)}${m.status ? ` · ${esc(m.status)}` : ''}</text>
</g>`;
    })
    .join('\n');

  // Stage pills: only the stages this run goes through, in order of first appearance.
  const stageOrder: string[] = [];
  for (const m of run.messages) {
    if (m.stage && !stageOrder.includes(m.stage)) stageOrder.push(m.stage);
  }
  const stageDefs = stageOrder.map(id => run.stages.find(s => s.id === id) ?? { id, label: id, tone: 'progress' as const });
  const stagePills = stageDefs
    .map((s, i) => `${i ? '<li class="stage-sep" aria-hidden="true">→</li>' : ''}<li class="stage tone-${s.tone} future" data-stage="${esc(s.id)}">${esc(s.label)}</li>`)
    .join('');

  const shared = sharedValues(run);
  const details = run.messages
    .map(m => {
      const keys = m.keys
        .map(k => {
          const link = shared.has(k.value);
          return `<tr${link ? ' class="linked"' : ''}><th>${esc(k.label)}</th><td><code>${esc(k.value)}</code>${link ? ' <span class="chip" title="Same value appears in another message of this flow">link</span>' : ''}</td></tr>`;
        })
        .join('');
      return `<section class="detail" id="step-${m.step}" data-step="${m.step}">
  <header>
    <span class="badge ${famOf(m.type)}">${esc(m.type)}</span>
    <h3>${m.step}. ${esc(m.title)}</h3>
    <button class="open" data-step="${m.step}">Open XML</button>
  </header>
  <p class="who">${esc(actorLabel(m.from))} → ${esc(actorLabel(m.to))}</p>
  <p>${esc(m.note)}</p>
  <table>${keys}</table>
</section>`;
    })
    .join('\n');

  const choice = [
    run.choices.reason ? `reason ${run.choices.reason}` : '',
    run.choices.outcome ? `outcome ${run.choices.outcome}` : '',
    run.choices.outcomeReason && run.choices.outcome === 'rejected' ? `(${run.choices.outcomeReason})` : ''
  ]
    .filter(Boolean)
    .join(' ');

  const data = {
    width,
    lanesWidth,
    height,
    stages: stageDefs,
    msgs: run.messages.map((m, i) => ({
      step: m.step,
      type: m.type,
      fam: famOf(m.type),
      title: m.title,
      x1: laneX(m.from),
      x2: laneX(m.to),
      y: rowY(i),
      from: actorLabel(m.from),
      to: actorLabel(m.to),
      fromId: m.from,
      toId: m.to,
      note: m.note,
      caption: m.caption ?? '',
      stage: m.stage ?? '',
      status: m.status ?? '',
      links: m.links,
      carries: m.carries
    }))
  };
  // "<" is escaped so the JSON can never end the script block.
  const dataJson = JSON.stringify(data).replace(/</g, '\\u003c');

  const bodyHtml = `  <h2>${esc(run.scenario.title)}</h2>
  <p class="summary">${esc(run.scenario.summary)}</p>
  <p class="meta">${esc(ctx.amount)} ${esc(ctx.currency)} · EndToEndId <code>${esc(ctx.endToEndId)}</code>${ctx.uetr ? ` · UETR <code>${esc(ctx.uetr)}</code>` : ''}${choice ? ` · ${esc(choice)}` : ''}</p>

  <div class="controls" role="group" aria-label="Playback">
    <button id="back" class="secondary" aria-label="Previous step">◀ Back</button>
    <button id="play" aria-label="Play">▶ Play</button>
    <button id="next" class="secondary" aria-label="Next step">Next ▶</button>
    <button id="restart" class="secondary" aria-label="Restart">↺ Restart</button>
    <label for="speed">Speed</label>
    <select id="speed" aria-label="Playback speed">
      <option value="0.5">0.5×</option>
      <option value="1" selected>1×</option>
      <option value="2">2×</option>
    </select>
    <button id="all" class="secondary toggle" aria-pressed="false" title="Show every message at once">Show all</button>
  </div>

  <ol class="stages" aria-label="Payment status">${stagePills}</ol>

  <section id="caption" class="caption" aria-live="polite">
    <div class="cap-head"><span id="cap-badge" class="badge"></span><strong id="cap-title"></strong><span id="cap-step" class="cap-step"></span></div>
    <p id="cap-route" class="cap-route"></p>
    <p id="cap-note"></p>
    <p id="cap-status" class="cap-status"></p>
    <ul id="cap-links" class="cap-links"></ul>
    <p id="cap-carry" class="cap-carry"></p>
  </section>

  <div class="diagram">
    <svg id="svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="group" aria-label="Message flow">
${lanes}
${arrows}
      <g id="links"></g>
      <g id="env" class="env"><rect x="-10" y="-7" width="20" height="14" rx="2" /><path d="M -10 -7 L 0 1 L 10 -7" /></g>
    </svg>
  </div>
  <div class="legend"><span><i class="l-pain"></i>pain: customer ↔ bank</span><span><i class="l-pacs"></i>pacs: bank ↔ bank</span><span><i class="l-camt"></i>camt: reports and investigations</span><span><i class="l-ref"></i>refers back to an earlier message</span></div>
  <p class="hint">Use Play, or Next and Back (also the arrow keys). Click an arrow to jump to it; double-click it, or use Open XML, to open the message. Values marked <span class="chip">link</span> appear in more than one message; click a value to highlight it everywhere.</p>

  <div class="toolbar">
    <button id="openAll" class="secondary">Open all messages</button>
    <button id="rerun" class="secondary" title="Generate new identifiers for the same scenario. Tabs that are already open are updated, no new tabs are opened.">Run again</button>
    <button id="other" class="secondary">Another scenario…</button>
  </div>

  <div class="details">
${details}
  </div>
  <p class="disclaimer">Simulated for learning with fictional data. Not for real payment submission.</p>
`;
  return { title: run.scenario.title, bodyHtml, dataJson };
}

export function renderFlowHtml(run: SimRun, nonce: string, cspSource: string): string {
  const { title, bodyHtml, dataJson } = renderFlowParts(run);
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${cspSource} 'nonce-${nonce}'; script-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(title)}</title>
<style nonce="${nonce}">
${FLOW_CSS}
</style>
</head>
<body>
${bodyHtml}
<script type="application/json" id="flow-data" nonce="${nonce}">${dataJson}</script>
<script nonce="${nonce}">
${FLOW_PLAYER_JS}
</script>
</body>
</html>`;
}
