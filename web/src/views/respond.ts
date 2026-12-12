// "Build a response": paste or load a pacs.008, pain.001 or camt.056 and build the reply to it.
// The pasted text is read and written only in this page. It is never sent anywhere.

import { announce, clear, h, nextId } from '../dom';
import { reasons } from '../data';
import { buildResponse, responseOptions } from '../../vendor/simulator/engine';
import type { Detected, ResponseOption } from '../../vendor/simulator/engine';
import { createXmlViewer } from '../xmlViewer';
import { SAMPLES } from '../samples';
import type { ViewFn } from './types';

// Real messages are a few KB. The limit keeps a huge paste from freezing the tab.
const MAX_CHARS = 200_000;

export const respondView: ViewFn = (host, params) => {
  const title = h('h1', { tabindex: '-1' }, 'Build a response to a message');
  const lead = h(
    'p',
    { class: 'lead' },
    'Paste a pacs.008, pain.001 or camt.056, or load a sample. The reply is built from that message’s identifiers, amount and parties, so you can see exactly which values come across. Nothing you paste leaves your browser.'
  );

  const inId = nextId('xml-in');
  const input = h('textarea', { id: inId, class: 'field-input mono', rows: '12', spellcheck: 'false', autocomplete: 'off', autocapitalize: 'off', 'aria-describedby': `${inId}-status` });
  const status = h('p', { id: `${inId}-status`, class: 'field-help', role: 'status' }, 'Waiting for a message.');
  const loadBtns = (['pacs.008', 'pain.001', 'camt.056'] as const).map(id => {
    const b = h('button', { type: 'button', class: 'btn btn-secondary' }, `Load ${id} sample`);
    b.addEventListener('click', () => {
      input.value = SAMPLES[`${id}.xml`] ?? '';
      check(true);
    });
    return b;
  });
  const fileId = nextId('file');
  const file = h('input', { type: 'file', id: fileId, accept: '.xml,text/xml,application/xml', class: 'field-input' });
  file.addEventListener('change', async () => {
    const f = file.files?.[0];
    if (!f) return;
    if (f.size > MAX_CHARS * 4) {
      showError('That file is too large. ISO 20022 messages are usually a few KB.');
      return;
    }
    input.value = await f.text();
    check(true);
  });

  const choiceHost = h('div', { class: 'choice-host' });
  const resultHost = h('div', { class: 'result-host' });
  let detected: Detected | null = null;
  let timer: number | undefined;

  function showError(msg: string): void {
    detected = null;
    clear(choiceHost);
    clear(resultHost);
    status.textContent = '';
    choiceHost.appendChild(h('p', { class: 'field-error', role: 'alert' }, msg));
  }

  function check(immediate: boolean): void {
    window.clearTimeout(timer);
    const run = (): void => {
      clear(resultHost);
      const text = input.value;
      if (!text.trim()) {
        detected = null;
        clear(choiceHost);
        status.textContent = 'Waiting for a message.';
        return;
      }
      if (text.length > MAX_CHARS) {
        showError('That text is too long to process here. ISO 20022 messages are usually a few KB.');
        return;
      }
      try {
        detected = responseOptions(text);
      } catch (e) {
        const msg = (e as Error).message;
        showError(
          msg.startsWith('Not well-formed')
            ? `That is not complete XML (${msg.replace(/^Not well-formed XML:\s*/, '')}). Paste the whole message, starting with <?xml or <Document.`
            : msg
        );
        return;
      }
      status.textContent = `Recognised a ${detected.type} (${detected.nmId}).`;
      renderChoices(detected);
    };
    if (immediate) run();
    else timer = window.setTimeout(run, 350);
  }
  input.addEventListener('input', () => check(false));

  function renderChoices(d: Detected): void {
    clear(choiceHost);
    const name = nextId('reply');
    let chosen: ResponseOption = d.options[0];
    const set = h('fieldset', { class: 'panel' }, h('legend', {}, `Which reply to build for this ${d.type}?`));
    const reasonBox = h('div', { class: 'field' });
    let reasonSel: HTMLSelectElement | null = null;

    const renderReason = (): void => {
      clear(reasonBox);
      reasonSel = null;
      if (!chosen.reasonSet) return;
      const id = nextId('reason');
      reasonSel = h('select', { id, class: 'field-input' });
      for (const r of reasons[chosen.reasonSet] ?? []) reasonSel.appendChild(h('option', { value: r.code }, `${r.code} — ${r.name}`));
      reasonSel.value = chosen.reasonDefault ?? '';
      const help = h('p', { class: 'field-help' });
      const upd = (): void => {
        help.textContent = (reasons[chosen.reasonSet ?? ''] ?? []).find(r => r.code === reasonSel?.value)?.description ?? '';
      };
      reasonSel.addEventListener('change', upd);
      upd();
      reasonBox.append(h('label', { for: id, class: 'field-label' }, 'Reason code'), reasonSel, help);
    };

    d.options.forEach((o, i) => {
      const rid = `${name}-${o.id}`;
      const radio = h('input', { type: 'radio', name, id: rid, value: o.id });
      radio.checked = i === 0;
      radio.addEventListener('change', () => {
        chosen = o;
        renderReason();
      });
      set.appendChild(h('div', { class: 'radio-row' }, radio, h('label', { for: rid }, h('strong', {}, o.label), h('span', { class: 'field-help' }, ` ${o.detail}`))));
    });
    renderReason();

    const build = h('button', { type: 'button', class: 'btn' }, 'Build reply');
    build.addEventListener('click', () => {
      clear(resultHost);
      try {
        const { message, explanation } = buildResponse(input.value, chosen.id, reasons, reasonSel?.value || undefined);
        const viewer = createXmlViewer('');
        viewer.show(message.xml, `response-${message.type}.xml`, `Reply: ${message.type}, ${message.title}`);
        resultHost.append(h('div', { class: 'callout' }, h('p', {}, h('strong', {}, message.headline)), h('p', {}, explanation)), viewer.el);
        viewer.heading.focus();
        announce(`Built a ${message.type}.`);
      } catch (e) {
        resultHost.appendChild(h('p', { class: 'field-error', role: 'alert' }, (e as Error).message));
      }
    });
    choiceHost.append(set, reasonBox, h('div', { class: 'form-actions' }, build));
  }

  const kind = params.get('load');
  host.append(
    title,
    lead,
    h(
      'div',
      { class: 'panel' },
      h('label', { for: inId, class: 'field-label' }, 'Message XML'),
      input,
      status,
      h('div', { class: 'form-actions' }, ...loadBtns),
      h('div', { class: 'field' }, h('label', { for: fileId, class: 'field-label' }, 'Or open an .xml file from your computer'), file)
    ),
    choiceHost,
    resultHost
  );
  if (kind && SAMPLES[`${kind}.xml`]) {
    input.value = SAMPLES[`${kind}.xml`];
    check(true);
  }
};
