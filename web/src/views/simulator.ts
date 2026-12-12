// "Simulate a payment": choose a scenario and options, run it, play the animated flow, read the messages.
// Everything runs in the browser; nothing is sent anywhere.

import { announce, clear, h, nextId } from '../dom';
import { reasons, scenarioFile } from '../data';
import { runScenario } from '../../vendor/simulator/engine';
import type { RunChoices, Scenario, SimRun } from '../../vendor/simulator/engine';
import { normaliseAmount } from '../../vendor/simulator/context';
import { mountFlow, unmountFlow } from '../flowMount';
import type { FlowEvent } from '../flowMount';
import { createXmlViewer } from '../xmlViewer';
import type { XmlViewer } from '../xmlViewer';
import { makeZip } from '../zip';
import { downloadBlob } from '../download';
import type { ViewFn } from './types';

const CURRENCIES = ['EUR', 'USD', 'GBP', 'CHF'];

interface State {
  scenarioId: string;
  reason: string;
  outcome: string;
  outcomeReason: string;
  amount: string;
  currency: string;
}

const scenarioById = (id: string): Scenario => scenarioFile.scenarios.find(s => s.id === id) ?? scenarioFile.scenarios[0];

function reasonList(set: string): { code: string; name: string; description: string }[] {
  return reasons[set] ?? [];
}

/** Reads and validates the options from the URL, so a shared link can never put the page in a broken state. */
function stateFromParams(params: URLSearchParams): State {
  const sc = scenarioById(params.get('s') ?? '');
  const has = (set: string | undefined, code: string | null): code is string => !!set && !!code && reasonList(set).some(r => r.code === code);
  const outcomeOpt = sc.outcome?.options.find(o => o.id === params.get('outcome')) ?? sc.outcome?.options[0];
  const amount = params.get('amt') ?? '';
  const currency = params.get('ccy') ?? '';
  return {
    scenarioId: sc.id,
    reason: has(sc.reason?.set, params.get('reason')) ? (params.get('reason') as string) : (sc.reason?.default ?? ''),
    outcome: outcomeOpt?.id ?? '',
    outcomeReason: has(outcomeOpt?.reasonSet, params.get('or')) ? (params.get('or') as string) : (outcomeOpt?.reasonDefault ?? ''),
    amount: normaliseAmount(amount) ? amount : '',
    currency: CURRENCIES.includes(currency) ? currency : ''
  };
}

function toQuery(s: State): string {
  const sc = scenarioById(s.scenarioId);
  const q = new URLSearchParams({ s: sc.id });
  if (sc.reason) q.set('reason', s.reason);
  if (sc.outcome) {
    q.set('outcome', s.outcome);
    if (sc.outcome.options.find(o => o.id === s.outcome)?.reasonSet) q.set('or', s.outcomeReason);
  }
  if (s.amount) q.set('amt', s.amount);
  if (s.currency) q.set('ccy', s.currency);
  return q.toString();
}

function reasonSelect(id: string, set: string, value: string, onChange: (code: string) => void, helpId: string): { select: HTMLSelectElement; help: HTMLElement } {
  const list = reasonList(set);
  const select = h('select', { id, class: 'field-input', 'aria-describedby': helpId });
  for (const r of list) select.appendChild(h('option', { value: r.code }, `${r.code} — ${r.name}`));
  select.value = value;
  const help = h('p', { id: helpId, class: 'field-help' });
  const update = (): void => {
    help.textContent = list.find(r => r.code === select.value)?.description ?? '';
  };
  select.addEventListener('change', () => {
    onChange(select.value);
    update();
  });
  update();
  return { select, help };
}

export const simulatorView: ViewFn = (host, params) => {
  const state = stateFromParams(params);
  let current: SimRun | null = null;
  let viewer: XmlViewer | null = null;
  let runToken = 0;
  let disposed = false;

  const title = h('h1', { tabindex: '-1' }, 'Simulate a payment');
  const lead = h(
    'p',
    { class: 'lead' },
    'Pick a scenario and watch the messages of one payment travel between the parties, one step at a time. Every identifier that links one message to the next is shown, so you can see how a payment is tracked from start to finish.'
  );

  // --- scenario cards
  const group = nextId('sc');
  const cards = h('div', { class: 'cards' });
  for (const sc of scenarioFile.scenarios) {
    const input = h('input', { type: 'radio', name: group, value: sc.id, id: `${group}-${sc.id}` });
    input.checked = sc.id === state.scenarioId;
    input.addEventListener('change', () => {
      state.scenarioId = sc.id;
      const fresh = stateFromParams(new URLSearchParams({ s: sc.id }));
      Object.assign(state, { reason: fresh.reason, outcome: fresh.outcome, outcomeReason: fresh.outcomeReason });
      renderOptions();
    });
    cards.appendChild(
      h(
        'label',
        { class: 'card', for: input.id },
        input,
        h(
          'span',
          { class: 'card-body' },
          h('span', { class: 'card-title' }, sc.title),
          h('span', { class: 'card-sum' }, sc.summary),
          h('span', { class: 'card-chain' }, sc.steps.filter(s => !s.when).map(s => s.type).join(' → ') + (sc.steps.some(s => s.when) ? ' …' : ''))
        )
      )
    );
  }
  const scenarioSet = h('fieldset', { class: 'panel' }, h('legend', {}, '1. Choose a scenario'), cards);

  // --- options (rebuilt when the scenario or outcome changes)
  const optionsBody = h('div', { class: 'options' });
  const optionsSet = h('fieldset', { class: 'panel' }, h('legend', {}, '2. Options'), optionsBody);

  const amountError = h('p', { class: 'field-error', id: nextId('amt-err'), role: 'alert' });
  let amountInput: HTMLInputElement;

  function renderOptions(): void {
    clear(optionsBody);
    const sc = scenarioById(state.scenarioId);

    if (sc.reason) {
      const id = nextId('reason');
      const { select, help } = reasonSelect(id, sc.reason.set, state.reason, c => (state.reason = c), `${id}-help`);
      optionsBody.appendChild(h('div', { class: 'field' }, h('label', { for: id, class: 'field-label' }, sc.reason.prompt), select, help));
    }

    if (sc.outcome) {
      const name = nextId('outcome');
      const outcomeBox = h('div', { class: 'field' });
      const radios = h('fieldset', { class: 'inline-set' }, h('legend', { class: 'field-label' }, sc.outcome.prompt));
      const sub = h('div', { class: 'field' });
      const renderSub = (): void => {
        clear(sub);
        const opt = sc.outcome?.options.find(o => o.id === state.outcome);
        if (opt?.reasonSet) {
          const id = nextId('or');
          const r = reasonSelect(id, opt.reasonSet, state.outcomeReason, c => (state.outcomeReason = c), `${id}-help`);
          sub.append(h('label', { for: id, class: 'field-label' }, 'Why is the request rejected?'), r.select, r.help);
        }
      };
      for (const opt of sc.outcome.options) {
        const rid = `${name}-${opt.id}`;
        const radio = h('input', { type: 'radio', name, value: opt.id, id: rid });
        radio.checked = opt.id === state.outcome;
        radio.addEventListener('change', () => {
          state.outcome = opt.id;
          state.outcomeReason = opt.reasonDefault ?? '';
          renderSub();
        });
        radios.appendChild(
          h('div', { class: 'radio-row' }, radio, h('label', { for: rid }, h('strong', {}, opt.label), h('span', { class: 'field-help' }, ` ${opt.detail}`)))
        );
      }
      renderSub();
      outcomeBox.append(radios, sub);
      optionsBody.appendChild(outcomeBox);
    }

    const amtId = nextId('amount');
    amountInput = h('input', {
      type: 'text',
      id: amtId,
      class: 'field-input',
      inputmode: 'decimal',
      autocomplete: 'off',
      placeholder: '1250.00',
      'aria-describedby': `${amtId}-help ${amountError.id}`
    });
    amountInput.value = state.amount;
    amountInput.addEventListener('input', () => {
      state.amount = amountInput.value.trim();
      amountError.textContent = '';
      amountInput.removeAttribute('aria-invalid');
    });
    const ccyId = nextId('ccy');
    const ccy = h('select', { id: ccyId, class: 'field-input' }, h('option', { value: '' }, `Scenario default (${sc.currency ?? 'EUR'})`));
    for (const c of CURRENCIES) ccy.appendChild(h('option', { value: c }, c));
    ccy.value = state.currency;
    ccy.addEventListener('change', () => (state.currency = ccy.value));
    optionsBody.appendChild(
      h(
        'div',
        { class: 'field-row' },
        h('div', { class: 'field' }, h('label', { for: amtId, class: 'field-label' }, 'Amount (optional)'), amountInput, h('p', { id: `${amtId}-help`, class: 'field-help' }, 'Leave empty for 1250.00. Up to 2 decimals.'), amountError),
        h('div', { class: 'field' }, h('label', { for: ccyId, class: 'field-label' }, 'Currency (optional)'), ccy)
      )
    );
  }

  const runBtn = h('button', { type: 'submit', class: 'btn' }, 'Run scenario');
  const form = h('form', { novalidate: true, class: 'sim-form' }, scenarioSet, optionsSet, h('div', { class: 'form-actions' }, runBtn));

  const resultHost = h('section', { class: 'result', 'aria-label': 'Simulation result' });

  // --- running
  function choices(): RunChoices | null {
    const sc = scenarioById(state.scenarioId);
    if (state.amount && !normaliseAmount(state.amount)) {
      amountError.textContent = 'Enter an amount greater than 0 with at most 2 decimals, for example 1250.00.';
      amountInput.setAttribute('aria-invalid', 'true');
      amountInput.focus();
      return null;
    }
    const c: RunChoices = {};
    if (sc.reason) c.reason = state.reason;
    if (sc.outcome) {
      c.outcome = state.outcome;
      if (sc.outcome.options.find(o => o.id === state.outcome)?.reasonSet) c.outcomeReason = state.outcomeReason;
    }
    if (state.amount) c.amount = state.amount;
    if (state.currency) c.currency = state.currency;
    return c;
  }

  async function run(focusResult: boolean, announceAgain = false, fromLink = false): Promise<void> {
    const c = choices();
    if (!c) return;
    const sc = scenarioById(state.scenarioId);
    const token = ++runToken;
    current = runScenario(scenarioFile, sc, reasons, c);
    viewer = null;
    history.replaceState(null, '', `#/simulator?${toQuery(state)}`);

    clear(resultHost);
    const heading = h('h2', { tabindex: '-1', class: 'result-title' }, 'Simulation result');
    const flowHost = h('div', { class: 'flow-host' });
    xmlHost = h('div', { class: 'xml-host' });
    resultHost.append(heading, flowHost, xmlHost);
    runBtn.disabled = true;
    try {
      await mountFlow(flowHost, current, onFlowEvent);
    } catch (e) {
      resultHost.appendChild(h('p', { class: 'field-error', role: 'alert' }, (e as Error).message));
      return;
    } finally {
      runBtn.disabled = false;
    }
    if (disposed || token !== runToken) return;
    if (focusResult) heading.focus();
    else if (fromLink) heading.scrollIntoView({ block: 'start' });
    announce(announceAgain ? `Ran ${sc.title} again with new identifiers.` : `${sc.title} is ready. ${current.messages.length} messages.`);
  }
  let xmlHost: HTMLElement = h('div');

  function showStep(step: number): void {
    if (!current || !Number.isInteger(step) || step < 1 || step > current.messages.length) return;
    const m = current.messages[step - 1];
    if (!viewer) {
      viewer = createXmlViewer('');
      xmlHost.appendChild(viewer.el);
    }
    const name = `${current.scenario.id}-${String(m.step).padStart(2, '0')}-${m.type}.xml`;
    viewer.show(m.xml, name, `Step ${m.step}: ${m.type}, ${m.title}`);
    viewer.heading.focus();
    announce(`Showing the XML of step ${m.step}, ${m.type}.`);
  }

  function downloadAll(): void {
    if (!current) return;
    const sc = current.scenario;
    const files = current.messages.map(m => ({ name: `${sc.id}-${String(m.step).padStart(2, '0')}-${m.type}.xml`, content: m.xml }));
    downloadBlob(`${sc.id}-messages.zip`, makeZip(files), 'application/zip');
    announce(`Downloading ${files.length} messages as a zip file.`);
  }

  function onFlowEvent(e: FlowEvent): void {
    if (e.type === 'open') showStep(e.step);
    else if (e.type === 'openAll') downloadAll();
    else if (e.type === 'rerun') void run(false, true);
    else if (e.type === 'pick') {
      (cards.querySelector('input:checked') as HTMLElement | null)?.focus();
      scenarioSet.scrollIntoView({ block: 'start' });
    }
  }

  form.addEventListener('submit', ev => {
    ev.preventDefault();
    void run(true);
  });

  renderOptions();
  host.append(title, lead, form, resultHost);
  // A shared link (…?s=cover) runs straight away; a plain visit waits for the visitor.
  if (params.has('s')) void run(false, false, true);

  return {
    dispose() {
      disposed = true;
      unmountFlow(resultHost);
    }
  };
};
