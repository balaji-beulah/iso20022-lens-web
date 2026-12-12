// Runs scenarios and builds responses to an existing message.
// Plain Node: no vscode imports, so it can be tested headlessly.

import { BUILDERS, Built, BuildParams, KeyField, ReasonSets, TITLES, findReason } from './builders';
import { ContextOptions, MessageType, PaymentContext, VERSIONS, createContext, normaliseAmount } from './context';
import { ParsedElement, find, parseXml, textAt, toXml } from './xml';

export interface Actor {
  label: string;
  kind: 'customer' | 'bank';
}

/** A stage of the payment shown in the flow view's status bar. */
export interface StageDef {
  id: string;
  label: string;
  tone: 'progress' | 'good' | 'bad' | 'warn';
  /** Part of the normal Initiated -> Sent -> Settled track. Others are exceptions shown after it. */
  track?: boolean;
}

export interface ScenarioStep {
  type: MessageType;
  from: string;
  to: string;
  note: string;
  params?: Record<string, string>;
  /** Only include this step when the run's choices match. */
  when?: Record<string, string>;
  /** Stage of the payment once this message has been sent, and a one-line explanation of it. */
  stage?: string;
  caption?: string;
  /** Different stage/caption depending on the run's outcome choice. */
  byOutcome?: Record<string, { stage?: string; caption?: string }>;
}

export interface OutcomeOption {
  id: string;
  label: string;
  detail: string;
  reasonSet?: string;
  reasonDefault?: string;
}

export interface Scenario {
  id: string;
  title: string;
  summary: string;
  currency?: string;
  reason?: { set: string; default: string; prompt: string };
  outcome?: { prompt: string; options: OutcomeOption[] };
  steps: ScenarioStep[];
}

export interface ScenarioFile {
  actors: Record<string, Actor>;
  stages: StageDef[];
  scenarios: Scenario[];
}

export interface RunChoices {
  reason?: string;
  outcome?: string;
  outcomeReason?: string;
  amount?: string;
  currency?: string;
}

/** A reference from one message back to an earlier message of the same run. */
export interface MsgLink {
  /** Field in this message, e.g. OrgnlMsgId or Refs/MsgId. */
  field: string;
  value: string;
  /** Step number of the earlier message, and the field it matches there. */
  toStep: number;
  toField: string;
}

export interface SimMessage {
  step: number;
  type: MessageType;
  nmId: string;
  title: string;
  from: string;
  to: string;
  note: string;
  headline: string;
  status?: string;
  keys: KeyField[];
  xml: string;
  stage?: string;
  caption?: string;
  /** Identifiers that point back to earlier messages. */
  links: MsgLink[];
  /** Values repeated unchanged from earlier messages: EndToEndId and/or UETR. */
  carries: string[];
}

export interface SimRun {
  scenario: Scenario;
  actors: Record<string, Actor>;
  stages: StageDef[];
  /** Actor ids used in this run, in display order (left to right). */
  lanes: string[];
  messages: SimMessage[];
  context: PaymentContext;
  choices: RunChoices;
}

const DISCLAIMER = 'Simulated by ISO 20022 Lens for learning. Fictional data. Not for real payment submission.';

function resolveParams(params: Record<string, string> | undefined, choices: RunChoices): BuildParams {
  const out: BuildParams = {};
  for (const [k, v] of Object.entries(params ?? {})) {
    out[k] = v.startsWith('$') ? (choices as Record<string, string | undefined>)[v.slice(1)] : v;
  }
  return out;
}

function toSimMessage(b: Built, step: number, from: string, to: string, note: string, actors: Record<string, Actor>, ctx: PaymentContext): SimMessage {
  const who = (id: string): string => {
    const a = actors[id];
    const named: Record<string, string> = {
      debtor: ctx.debtor.name,
      creditor: ctx.creditor.name,
      debtorAgent: ctx.debtorAgent.bic,
      creditorAgent: ctx.creditorAgent.bic,
      correspondent: ctx.correspondent.bic
    };
    return a ? `${a.label} (${named[id] ?? id})` : id;
  };
  const xml = toXml(b.root, [b.headline, `Step ${step}: ${who(from)} -> ${who(to)}. ${note}`, DISCLAIMER]);
  return { step, type: b.type, nmId: b.nmId, title: TITLES[b.type], from, to, note, headline: b.headline, status: b.status, keys: b.keys, xml, links: [], carries: [] };
}

const LANE_ORDER = ['debtor', 'debtorAgent', 'correspondent', 'creditorAgent', 'creditor'];

export function runScenario(
  file: ScenarioFile,
  scenario: Scenario,
  reasons: ReasonSets,
  choices: RunChoices = {},
  opts: ContextOptions = {}
): SimRun {
  const full: RunChoices = { ...choices };
  if (scenario.reason && !full.reason) {
    full.reason = scenario.reason.default;
  }
  if (scenario.outcome) {
    const opt = scenario.outcome.options.find(o => o.id === full.outcome) ?? scenario.outcome.options[0];
    full.outcome = opt.id;
    if (opt.reasonSet && !full.outcomeReason) {
      full.outcomeReason = opt.reasonDefault;
    }
  }
  const ctx = createContext({
    ...opts,
    amount: full.amount ?? opts.amount,
    currency: full.currency ?? scenario.currency ?? opts.currency
  });

  const steps = scenario.steps.filter(s => !s.when || Object.entries(s.when).every(([k, v]) => (full as Record<string, string | undefined>)[k] === v));
  const messages = steps.map((s, i) => {
    const built = BUILDERS[s.type](ctx, resolveParams(s.params, full), reasons);
    const msg = toSimMessage(built, i + 1, s.from, s.to, s.note, file.actors, ctx);
    const variant = (full.outcome && s.byOutcome?.[full.outcome]) || {};
    msg.stage = variant.stage ?? s.stage;
    msg.caption = variant.caption ?? s.caption;
    return msg;
  });
  computeLinks(messages);
  const usedLanes = new Set(steps.flatMap(s => [s.from, s.to]));
  return { scenario, actors: file.actors, stages: file.stages ?? [], lanes: LANE_ORDER.filter(l => usedLanes.has(l)), messages, context: ctx, choices: full };
}

// ---------------------------------------------------------------------------
// Responses to an open message

export interface ResponseOption {
  id: string;
  label: string;
  detail: string;
  type: MessageType;
  params: BuildParams;
  /** Reason code list to pick from, if any. */
  reasonSet?: string;
  reasonDefault?: string;
}

export interface Detected {
  type: MessageType;
  nmId: string;
  options: ResponseOption[];
}

/** Identifies the message type from the root namespace or body element. */
export function detectMessage(doc: ParsedElement): { type?: MessageType; nmId?: string } {
  const nsAttr = doc.attrs.xmlns ?? Object.entries(doc.attrs).find(([k]) => k.startsWith('xmlns:'))?.[1] ?? '';
  const m = /xsd:([a-z]{4}\.\d{3})\.(\d{3}\.\d{2})/.exec(nsAttr);
  if (m && m[1] in VERSIONS) {
    return { type: m[1] as MessageType, nmId: `${m[1]}.${m[2]}` };
  }
  const bodies: Record<string, MessageType> = {
    FIToFICstmrCdtTrf: 'pacs.008',
    CstmrCdtTrfInitn: 'pain.001',
    FIToFIPmtCxlReq: 'camt.056',
    FICdtTrf: 'pacs.009'
  };
  const body = doc.children[0]?.name;
  return body && bodies[body] ? { type: bodies[body] } : {};
}

const RESPONSES: Partial<Record<MessageType, ResponseOption[]>> = {
  'pacs.008': [
    { id: 'accept', label: 'Accept (settled)', detail: 'pacs.002 with TxSts ACSC', type: 'pacs.002', params: { status: 'ACSC' } },
    { id: 'reject', label: 'Reject', detail: 'pacs.002 with TxSts RJCT and a reason code', type: 'pacs.002', params: { status: 'RJCT' }, reasonSet: 'status', reasonDefault: 'AC04' },
    { id: 'return', label: 'Return after settlement', detail: 'pacs.004 with a return reason', type: 'pacs.004', params: {}, reasonSet: 'return', reasonDefault: 'AC04' },
    { id: 'recall', label: 'Request cancellation (as the sender)', detail: 'camt.056 asking for the payment back', type: 'camt.056', params: {}, reasonSet: 'cancellation', reasonDefault: 'DUPL' },
    { id: 'notify', label: 'Notify the creditor', detail: 'camt.054 credit notification', type: 'camt.054', params: {} }
  ],
  'pain.001': [
    { id: 'accept', label: 'Accept', detail: 'pain.002 with status ACCP', type: 'pain.002', params: { status: 'ACCP' } },
    { id: 'reject', label: 'Reject', detail: 'pain.002 with status RJCT and a reason code', type: 'pain.002', params: { status: 'RJCT' }, reasonSet: 'status', reasonDefault: 'AM04' },
    { id: 'forward', label: 'Forward to the creditor bank', detail: 'pacs.008 built from the instruction', type: 'pacs.008', params: {} }
  ],
  'camt.056': [
    { id: 'accept', label: 'Accept the cancellation', detail: 'camt.029 CNCL / ACCR', type: 'camt.029', params: { outcome: 'accepted' } },
    { id: 'reject', label: 'Reject the cancellation', detail: 'camt.029 RJCR with a reason code', type: 'camt.029', params: { outcome: 'rejected' }, reasonSet: 'cancellationRejection', reasonDefault: 'CUST' },
    { id: 'return', label: 'Return the funds', detail: 'pacs.004 with reason FOCR', type: 'pacs.004', params: { reason: 'FOCR' } }
  ]
};

export function responseOptions(xmlText: string): Detected {
  const doc = parseXml(xmlText);
  const { type, nmId } = detectMessage(doc);
  if (!type || !RESPONSES[type]) {
    throw new Error(
      type
        ? `Responses are not available for ${type}. Open a pacs.008, pain.001 or camt.056 message.`
        : 'This does not look like an ISO 20022 message. Open a pacs.008, pain.001 or camt.056 message.'
    );
  }
  return { type, nmId: nmId ?? VERSIONS[type], options: RESPONSES[type] as ResponseOption[] };
}

/** Copies the identifiers, amounts and parties of the open message into a fresh context. */
function contextFromMessage(doc: ParsedElement, type: MessageType, nmId: string, opts: ContextOptions): PaymentContext {
  const ctx = createContext(opts);
  const body = doc.children[0];
  const party = (node: ParsedElement | undefined, target: PaymentContext['debtor']): void => {
    if (!node) return;
    target.name = textAt(node, 'Nm') ?? target.name;
    target.town = textAt(node, 'PstlAdr/TwnNm') ?? target.town;
    target.country = textAt(node, 'PstlAdr/Ctry') ?? target.country;
  };
  const iban = (node: ParsedElement | undefined): string | undefined => textAt(node, 'Id/IBAN') ?? textAt(node, 'Id/Othr/Id');
  const bic = (node: ParsedElement | undefined): string | undefined => textAt(node, 'FinInstnId/BICFI');
  const setAmount = (node: ParsedElement | undefined): void => {
    if (!node) return;
    ctx.amount = normaliseAmount(node.text) ?? ctx.amount;
    ctx.currency = node.attrs.Ccy ?? ctx.currency;
  };
  const header = (path: string) => ({ msgId: textAt(body, `${path}/MsgId`) ?? 'UNKNOWN', nmId, creDtTm: textAt(body, `${path}/CreDtTm`) });

  if (type === 'pacs.008') {
    const tx = find(body, 'CdtTrfTxInf');
    ctx.refs.payment = header('GrpHdr');
    ctx.bankInstrId = textAt(tx, 'PmtId/InstrId');
    ctx.endToEndId = textAt(tx, 'PmtId/EndToEndId') ?? ctx.endToEndId;
    ctx.uetr = textAt(tx, 'PmtId/UETR');
    setAmount(find(tx, 'IntrBkSttlmAmt'));
    ctx.settlementDate = textAt(tx, 'IntrBkSttlmDt') ?? textAt(body, 'GrpHdr/IntrBkSttlmDt') ?? ctx.settlementDate;
    ctx.chargeBearer = textAt(tx, 'ChrgBr') ?? ctx.chargeBearer;
    party(find(tx, 'Dbtr'), ctx.debtor);
    party(find(tx, 'Cdtr'), ctx.creditor);
    ctx.debtor.iban = iban(find(tx, 'DbtrAcct')) ?? ctx.debtor.iban;
    ctx.creditor.iban = iban(find(tx, 'CdtrAcct')) ?? ctx.creditor.iban;
    ctx.debtorAgent.bic = bic(find(tx, 'DbtrAgt')) ?? bic(find(tx, 'InstgAgt')) ?? ctx.debtorAgent.bic;
    ctx.creditorAgent.bic = bic(find(tx, 'CdtrAgt')) ?? bic(find(tx, 'InstdAgt')) ?? ctx.creditorAgent.bic;
    ctx.remittance = textAt(tx, 'RmtInf/Ustrd') ?? ctx.remittance;
  } else if (type === 'pain.001') {
    const pmt = find(body, 'PmtInf');
    const tx = find(pmt, 'CdtTrfTxInf');
    ctx.refs.pain001 = {
      ...header('GrpHdr'),
      pmtInfId: textAt(pmt, 'PmtInfId') ?? 'UNKNOWN',
      nbOfTxs: textAt(body, 'GrpHdr/NbOfTxs'),
      ctrlSum: textAt(body, 'GrpHdr/CtrlSum')
    };
    ctx.customerInstrId = textAt(tx, 'PmtId/InstrId');
    ctx.endToEndId = textAt(tx, 'PmtId/EndToEndId') ?? ctx.endToEndId;
    ctx.uetr = textAt(tx, 'PmtId/UETR');
    setAmount(find(tx, 'Amt/InstdAmt'));
    ctx.settlementDate = textAt(pmt, 'ReqdExctnDt/Dt') ?? ctx.settlementDate;
    ctx.chargeBearer = textAt(pmt, 'ChrgBr') ?? textAt(tx, 'ChrgBr') ?? ctx.chargeBearer;
    party(find(pmt, 'Dbtr'), ctx.debtor);
    party(find(tx, 'Cdtr'), ctx.creditor);
    ctx.debtor.iban = iban(find(pmt, 'DbtrAcct')) ?? ctx.debtor.iban;
    ctx.creditor.iban = iban(find(tx, 'CdtrAcct')) ?? ctx.creditor.iban;
    ctx.debtorAgent.bic = bic(find(pmt, 'DbtrAgt')) ?? ctx.debtorAgent.bic;
    ctx.creditorAgent.bic = bic(find(tx, 'CdtrAgt')) ?? ctx.creditorAgent.bic;
    ctx.remittance = textAt(tx, 'RmtInf/Ustrd') ?? ctx.remittance;
  } else if (type === 'camt.056') {
    const tx = find(body, 'Undrlyg/TxInf');
    ctx.refs.payment = {
      msgId: textAt(tx, 'OrgnlGrpInf/OrgnlMsgId') ?? 'UNKNOWN',
      nmId: textAt(tx, 'OrgnlGrpInf/OrgnlMsgNmId') ?? VERSIONS['pacs.008'],
      creDtTm: textAt(tx, 'OrgnlGrpInf/OrgnlCreDtTm')
    };
    ctx.bankInstrId = textAt(tx, 'OrgnlInstrId');
    ctx.endToEndId = textAt(tx, 'OrgnlEndToEndId') ?? ctx.endToEndId;
    ctx.uetr = textAt(tx, 'OrgnlUETR');
    setAmount(find(tx, 'OrgnlIntrBkSttlmAmt'));
    ctx.settlementDate = textAt(tx, 'OrgnlIntrBkSttlmDt') ?? ctx.settlementDate;
    // The assigner of the request is the debtor's bank; the answer goes back to it.
    ctx.debtorAgent.bic = bic(find(body, 'Assgnmt/Assgnr/Agt')) ?? ctx.debtorAgent.bic;
    ctx.creditorAgent.bic = bic(find(body, 'Assgnmt/Assgne/Agt')) ?? ctx.creditorAgent.bic;
    const caseNode = find(body, 'Case') ?? find(tx, 'Case');
    ctx.refs.camt056 = {
      msgId: textAt(body, 'Assgnmt/Id') ?? 'UNKNOWN',
      nmId,
      cxlId: textAt(tx, 'CxlId'),
      caseId: textAt(caseNode, 'Id'),
      caseCreatorBic: bic(find(caseNode, 'Cretr/Agt'))
    };
  }
  return ctx;
}

export interface ResponseResult {
  message: SimMessage;
  explanation: string;
}

export function buildResponse(
  xmlText: string,
  optionId: string,
  reasons: ReasonSets,
  reasonCode?: string,
  opts: ContextOptions = {}
): ResponseResult {
  const doc = parseXml(xmlText);
  const detected = responseOptions(xmlText);
  const option = detected.options.find(o => o.id === optionId);
  if (!option) {
    throw new Error(`Unknown response option: ${optionId}`);
  }
  const ctx = contextFromMessage(doc, detected.type, detected.nmId, opts);
  const params: BuildParams = { ...option.params };
  if (option.reasonSet) {
    params.reason = reasonCode ?? option.reasonDefault;
  }
  const built = BUILDERS[option.type](ctx, params, reasons);
  const actorOf: Record<MessageType, [string, string]> = {
    'pacs.002': ['creditorAgent', 'debtorAgent'],
    'pacs.004': ['creditorAgent', 'debtorAgent'],
    'pacs.008': ['debtorAgent', 'creditorAgent'],
    'pacs.009': ['debtorAgent', 'correspondent'],
    'pain.001': ['debtor', 'debtorAgent'],
    'pain.002': ['debtorAgent', 'debtor'],
    'camt.029': ['creditorAgent', 'debtorAgent'],
    'camt.053': ['debtorAgent', 'debtor'],
    'camt.054': ['creditorAgent', 'creditor'],
    'camt.056': ['debtorAgent', 'creditorAgent']
  };
  const [from, to] = actorOf[option.type];
  const reason = option.reasonSet ? findReason(reasons, option.reasonSet, params.reason) : undefined;
  const note = `Response to the open ${detected.type}: ${option.label.toLowerCase()}${reason ? ` (${reason.code} ${reason.name})` : ''}.`;
  const actors: Record<string, Actor> = {
    debtor: { label: 'Debtor', kind: 'customer' },
    debtorAgent: { label: 'Debtor Bank', kind: 'bank' },
    correspondent: { label: 'Correspondent', kind: 'bank' },
    creditorAgent: { label: 'Creditor Bank', kind: 'bank' },
    creditor: { label: 'Creditor', kind: 'customer' }
  };
  const message = toSimMessage(built, 1, from, to, note, actors, ctx);
  const linked = built.keys.filter(k => k.label.startsWith('Orgnl') || k.label === 'EndToEndId' || k.label === 'UETR' || k.label === 'RslvdCase/Id');
  const explanation = linked.length
    ? `Linked to the open ${detected.type} by ${linked.map(k => `${k.label} ${k.value}`).join(', ')}.`
    : `Built from the open ${detected.type}.`;
  return { message, explanation };
}

// ---------------------------------------------------------------------------
// Links between messages: which identifiers point back to which earlier message.

interface Flat {
  name: string;
  parent: string;
  text: string;
}

function flatten(root: ParsedElement): Flat[] {
  const out: Flat[] = [];
  const walk = (n: ParsedElement, parent: string): void => {
    out.push({ name: n.name, parent, text: n.text.trim() });
    n.children.forEach(c => walk(c, n.name));
  };
  walk(root, '');
  return out;
}

interface Identifiers {
  msgId?: { value: string; label: string };
  caseId?: string;
  pmtInfId?: string;
  instrIds: Set<string>;
  e2e: Set<string>;
  uetr: Set<string>;
  refs: Array<{ kind: 'msg' | 'case' | 'pmt' | 'instr'; field: string; value: string }>;
}

function identifiersOf(doc: ParsedElement): Identifiers {
  const body = doc.children[0];
  const flat = flatten(body);
  const values = (pred: (f: Flat) => boolean): Set<string> => new Set(flat.filter(f => f.text && pred(f)).map(f => f.text));
  const header = textAt(body, 'GrpHdr/MsgId');
  const assignment = textAt(body, 'Assgnmt/Id');
  const refs: Identifiers['refs'] = [];
  for (const f of flat) {
    if (!f.text) continue;
    if (f.name === 'OrgnlMsgId') refs.push({ kind: 'msg', field: 'OrgnlMsgId', value: f.text });
    else if (f.name === 'MsgId' && f.parent === 'Refs') refs.push({ kind: 'msg', field: 'Refs/MsgId', value: f.text });
    else if (f.name === 'Id' && f.parent === 'RslvdCase') refs.push({ kind: 'case', field: 'RslvdCase/Id', value: f.text });
    else if (f.name === 'OrgnlPmtInfId') refs.push({ kind: 'pmt', field: 'OrgnlPmtInfId', value: f.text });
    else if (f.name === 'PmtInfId' && f.parent === 'Refs') refs.push({ kind: 'pmt', field: 'Refs/PmtInfId', value: f.text });
    else if (f.name === 'OrgnlInstrId') refs.push({ kind: 'instr', field: 'OrgnlInstrId', value: f.text });
    else if (f.name === 'InstrId' && f.parent === 'Refs') refs.push({ kind: 'instr', field: 'Refs/InstrId', value: f.text });
  }
  return {
    msgId: header ? { value: header, label: 'MsgId' } : assignment ? { value: assignment, label: 'Assgnmt/Id' } : undefined,
    caseId: textAt(body, 'Case/Id'),
    pmtInfId: textAt(body, 'PmtInf/PmtInfId'),
    instrIds: values(f => f.name === 'InstrId' && f.parent === 'PmtId'),
    e2e: values(f => f.name === 'EndToEndId' || f.name === 'OrgnlEndToEndId'),
    uetr: values(f => f.name === 'UETR' || f.name === 'OrgnlUETR'),
    refs
  };
}

/** Fills in `links` and `carries` of every message from the identifiers in the XML. */
export function computeLinks(messages: SimMessage[]): void {
  const ids = messages.map(m => identifiersOf(parseXml(m.xml)));
  messages.forEach((m, i) => {
    const seen = new Set<string>();
    for (const ref of ids[i].refs) {
      for (let j = i - 1; j >= 0; j--) {
        const target = ids[j];
        let toField: string | undefined;
        if (ref.kind === 'msg' && target.msgId?.value === ref.value) toField = target.msgId.label;
        else if (ref.kind === 'case' && target.caseId === ref.value) toField = 'Case/Id';
        else if (ref.kind === 'pmt' && target.pmtInfId === ref.value) toField = 'PmtInfId';
        else if (ref.kind === 'instr' && target.instrIds.has(ref.value)) toField = 'InstrId';
        if (toField) {
          const key = `${ref.field}|${messages[j].step}`;
          if (!seen.has(key)) {
            seen.add(key);
            m.links.push({ field: ref.field, value: ref.value, toStep: messages[j].step, toField });
          }
          break;
        }
      }
    }
    const earlier = ids.slice(0, i);
    const repeated = (own: Set<string>, pick: (x: Identifiers) => Set<string>): boolean =>
      [...own].some(v => earlier.some(e => pick(e).has(v)));
    if (repeated(ids[i].e2e, x => x.e2e)) m.carries.push('EndToEndId');
    if (repeated(ids[i].uetr, x => x.uetr)) m.carries.push('UETR');
  });
}

// ---------------------------------------------------------------------------
// Consistency check across a run: every reference must point to a real earlier message.

export interface LinkProblem {
  step: number;
  message: string;
}

export function checkLinks(run: SimRun): LinkProblem[] {
  const problems: LinkProblem[] = [];
  const docs = run.messages.map(m => ({ m, doc: parseXml(m.xml) }));
  const msgIds = new Map<string, MessageType>();
  const all = (node: ParsedElement, name: string): ParsedElement[] => {
    const out: ParsedElement[] = [];
    const walk = (n: ParsedElement): void => {
      if (n.name === name) out.push(n);
      n.children.forEach(walk);
    };
    walk(node);
    return out;
  };
  const e2e = run.context.endToEndId;
  const uetr = run.context.uetr;
  for (const { m, doc } of docs) {
    const body = doc.children[0];
    for (const o of all(body, 'OrgnlMsgId')) {
      const id = o.text.trim();
      if (!msgIds.has(id)) {
        problems.push({ step: m.step, message: `${m.type} OrgnlMsgId ${id} does not match an earlier message` });
      }
    }
    for (const name of ['EndToEndId', 'OrgnlEndToEndId']) {
      for (const n of all(body, name)) {
        if (n.text.trim() !== e2e) {
          problems.push({ step: m.step, message: `${m.type} ${name} ${n.text.trim()} differs from ${e2e}` });
        }
      }
    }
    for (const name of ['UETR', 'OrgnlUETR']) {
      for (const n of all(body, name)) {
        if (n.text.trim() !== uetr) {
          problems.push({ step: m.step, message: `${m.type} ${name} ${n.text.trim()} differs from ${uetr}` });
        }
      }
    }
    const caseRef = textAt(body, 'RslvdCase/Id');
    if (caseRef && caseRef !== run.context.refs.camt056?.caseId) {
      problems.push({ step: m.step, message: `${m.type} RslvdCase/Id ${caseRef} does not match the camt.056 case` });
    }
    const own = textAt(body, 'GrpHdr/MsgId') ?? textAt(body, 'Assgnmt/Id');
    if (own) {
      if (msgIds.has(own)) {
        problems.push({ step: m.step, message: `${m.type} reuses MsgId ${own}` });
      }
      msgIds.set(own, m.type);
    }
  }
  return problems;
}
