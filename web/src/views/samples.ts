// "Sample messages": the commented samples, with a tag explainer.

import { h } from '../dom';
import { families } from '../data';
import type { MessageInfo } from '../data';
import { SAMPLES } from '../samples';
import { createXmlViewer } from '../xmlViewer';
import type { ViewFn } from './types';

export const samplesView: ViewFn = (host, params) => {
  const all = families.flatMap(f => f.messages);
  const wanted = all.find(m => m.id === params.get('m')) ?? all[0];

  const title = h('h1', { tabindex: '-1' }, 'Sample messages');
  const lead = h(
    'p',
    { class: 'lead' },
    'Eleven commented ISO 20022 messages. Click any tag in the XML, or pick one from the list under it, to read what it means and where it sits in the message.'
  );

  const viewer = createXmlViewer('');
  const summary = h('p', { class: 'sample-summary' });
  const buttons = new Map<string, HTMLButtonElement>();

  function select(m: MessageInfo, move: boolean): void {
    for (const [id, b] of buttons) {
      if (id === m.id) b.setAttribute('aria-current', 'true');
      else b.removeAttribute('aria-current');
    }
    summary.textContent = m.summary;
    viewer.show(SAMPLES[m.sample] ?? '', m.sample, `${m.id}, ${m.title}`);
    history.replaceState(null, '', `#/samples?m=${encodeURIComponent(m.id)}`);
    if (move) viewer.heading.focus();
  }

  const nav = h('nav', { class: 'sample-nav', 'aria-label': 'Sample messages' });
  for (const f of families) {
    const list = h('ul', { class: 'plain-list' });
    for (const m of f.messages) {
      const b = h('button', { type: 'button', class: 'list-btn' }, h('strong', {}, m.id), h('span', {}, m.title));
      b.addEventListener('click', () => select(m, true));
      buttons.set(m.id, b);
      list.appendChild(h('li', {}, b));
    }
    nav.appendChild(h('section', {}, h('h2', { class: 'small-heading' }, f.family), h('p', { class: 'field-help' }, f.description), list));
  }

  host.append(title, lead, h('div', { class: 'two-col' }, nav, h('div', { class: 'two-col-main' }, summary, viewer.el)));
  select(wanted, false);
};
