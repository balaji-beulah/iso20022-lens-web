// A read-only XML viewer with syntax colours, copy and download, and "what does this tag mean?" help.
// The text is turned into DOM nodes with createElement/textContent only, so XML can never run as markup.

import { announce, clear, h, nextId } from './dom';
import { copyText, downloadXml } from './download';
import { elementInfo } from './data';
import { getFieldPath } from '../vendor/fieldPath';

export interface XmlViewer {
  el: HTMLElement;
  heading: HTMLElement;
  show(xml: string, filename: string, heading?: string): void;
}

const TOKEN =
  /(<!--[\s\S]*?-->)|(<\?[\s\S]*?\?>)|<\/([A-Za-z_][\w.:-]*)(\s*)>|<([A-Za-z_][\w.:-]*)((?:[^<>"']|"[^"]*"|'[^']*')*?)(\/?)>/g;
const ATTR = /([\w.:-]+)(\s*=\s*)("[^"]*"|'[^']*')/g;

const span = (cls: string, text: string, extra: Record<string, string> = {}): HTMLElement => h('span', { class: cls, ...extra }, text);

/** Colours the XML. Tag names get data attributes so a click can find the element they belong to. */
export function highlight(xml: string): DocumentFragment {
  const frag = document.createDocumentFragment();
  let last = 0;
  TOKEN.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = TOKEN.exec(xml)) !== null) {
    if (m.index > last) frag.appendChild(document.createTextNode(xml.slice(last, m.index)));
    last = m.index + m[0].length;
    const [all, comment, pi, closeName, closeSpace, openName, attrs, selfClose] = m;
    if (comment !== undefined) {
      frag.appendChild(span('x-comment', all));
    } else if (pi !== undefined) {
      frag.appendChild(span('x-pi', all));
    } else if (closeName !== undefined) {
      frag.append(span('x-punct', '</'), span('x-tag', closeName, { 'data-name': closeName, 'data-off': String(m.index + 2) }), span('x-punct', closeSpace + '>'));
    } else {
      frag.append(span('x-punct', '<'), span('x-tag', openName, { 'data-name': openName, 'data-off': String(m.index + 1) }));
      let pos = 0;
      ATTR.lastIndex = 0;
      let a: RegExpExecArray | null;
      while ((a = ATTR.exec(attrs)) !== null) {
        if (a.index > pos) frag.appendChild(document.createTextNode(attrs.slice(pos, a.index)));
        frag.append(span('x-attr', a[1]), span('x-punct', a[2]), span('x-str', a[3]));
        pos = a.index + a[0].length;
      }
      if (pos < attrs.length) frag.appendChild(document.createTextNode(attrs.slice(pos)));
      frag.appendChild(span('x-punct', selfClose + '>'));
    }
  }
  if (last < xml.length) frag.appendChild(document.createTextNode(xml.slice(last)));
  return frag;
}

export function createXmlViewer(headingText: string): XmlViewer {
  const headingId = nextId('xv-h');
  let text = '';
  let filename = 'message.xml';
  let firstOffset = new Map<string, number>();

  const heading = h('h3', { id: headingId, tabindex: '-1', class: 'xv-heading' }, headingText);
  const copyBtn = h('button', { type: 'button', class: 'btn btn-secondary' }, 'Copy XML');
  const dlBtn = h('button', { type: 'button', class: 'btn btn-secondary' }, 'Download .xml');
  const code = h('code', {});
  const pre = h('pre', { class: 'xv-pre', tabindex: '0', role: 'region' }, code);
  const info = h('div', { class: 'xv-info', 'aria-live': 'polite' });
  const select = h('select', { class: 'field-input', id: nextId('xv-sel') });
  const selectLabel = h('label', { for: select.id, class: 'field-label' }, 'Explain a tag in this message');
  const hint = h('p', { class: 'xv-hint' }, 'Click any tag name in the XML, or pick one here, to see what it means and where it sits in the message.');

  function showInfo(name: string, offset: number): void {
    clear(info);
    const def = elementInfo(name);
    const path = getFieldPath(text, offset);
    const head = h('p', { class: 'xv-info-head' }, h('code', {}, name), def ? ` — ${def.name}` : '');
    info.appendChild(head);
    if (def) {
      info.appendChild(h('p', {}, def.description));
      info.appendChild(h('p', { class: 'xv-meta' }, `Type: ${def.type} · ${def.mandatory ? 'usually mandatory' : 'optional'}`));
    } else {
      info.appendChild(h('p', { class: 'xv-meta' }, 'No description for this tag in the learning set. See the official ISO 20022 message definitions.'));
    }
    if (path.length) {
      const pathText = path.join('/');
      const copyPath = h('button', { type: 'button', class: 'btn btn-link' }, 'Copy path');
      copyPath.addEventListener('click', async () => {
        const ok = await copyText(pathText);
        announce(ok ? 'Path copied' : 'Could not copy the path');
      });
      info.appendChild(h('p', { class: 'xv-path' }, h('span', { class: 'xv-meta' }, 'Path: '), path.join(' › '), ' ', copyPath));
    }
  }

  pre.addEventListener('click', ev => {
    const t = ev.target as HTMLElement;
    if (t.classList?.contains('x-tag')) showInfo(t.dataset.name ?? '', Number(t.dataset.off));
  });
  select.addEventListener('change', () => {
    const name = select.value;
    if (name) showInfo(name, firstOffset.get(name) ?? 0);
  });

  async function flash(btn: HTMLButtonElement, ok: boolean, done: string): Promise<void> {
    const old = btn.textContent;
    btn.textContent = ok ? done : 'Copy failed';
    announce(ok ? done : 'Copy failed');
    window.setTimeout(() => (btn.textContent = old), 1800);
  }
  copyBtn.addEventListener('click', async () => flash(copyBtn, await copyText(text), 'Copied'));
  dlBtn.addEventListener('click', () => downloadXml(filename, text));

  const el = h(
    'section',
    { class: 'xv', 'aria-labelledby': headingId },
    h('div', { class: 'xv-bar' }, heading, h('div', { class: 'xv-actions' }, copyBtn, dlBtn)),
    hint,
    pre,
    h('div', { class: 'xv-explain' }, selectLabel, select),
    info
  );

  return {
    el,
    heading,
    show(xml, name, headingTextNew) {
      text = xml;
      filename = name;
      if (headingTextNew) heading.textContent = headingTextNew;
      pre.setAttribute('aria-label', `XML of ${name}`);
      clear(code);
      code.appendChild(highlight(xml));
      clear(info);
      firstOffset = new Map();
      TOKEN.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = TOKEN.exec(xml)) !== null) {
        const name2 = m[5];
        if (name2 && !firstOffset.has(name2)) firstOffset.set(name2, m.index + 1);
      }
      clear(select);
      select.appendChild(h('option', { value: '' }, 'Choose a tag…'));
      for (const [tag] of firstOffset) {
        const def = elementInfo(tag);
        if (def) select.appendChild(h('option', { value: tag }, `${tag} — ${def.name}`));
      }
    }
  };
}
