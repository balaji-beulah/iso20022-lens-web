// One builder per message type. Each takes the shared payment context, writes the
// message, and records the identifiers that later messages must refer back to.
// Element order follows the official XSDs for the versions in VERSIONS.

import { comment, el, leaf, XElement, XNode } from './xml';
import { Agent, MessageType, Party, PaymentContext, VERSIONS } from './context';

export interface ReasonCode {
  code: string;
  name: string;
  description: string;
}

/** Reason code lists by set: status, return, cancellation, cancellationRejection. */
export type ReasonSets = Record<string, ReasonCode[]>;

export type BuildParams = Record<string, string | undefined>;

export interface KeyField {
  label: string;
  value: string;
}

export interface Built {
  type: MessageType;
  nmId: string;
  root: XElement;
  /** One-line description written as the first comment of the file. */
  headline: string;
  /** Identifiers and values worth showing in the flow view. */
  keys: KeyField[];
  /** Short outcome label, e.g. "ACSC" or "RJCT · AC04". */
  status?: string;
}

type Builder = (ctx: PaymentContext, params: BuildParams, reasons: ReasonSets) => Built;

export const TITLES: Record<MessageType, string> = {
  'pain.001': 'Customer Credit Transfer Initiation',
  'pain.002': 'Customer Payment Status Report',
  'pacs.008': 'FI To FI Customer Credit Transfer',
  'pacs.009': 'Financial Institution Credit Transfer (cover)',
  'pacs.002': 'FI To FI Payment Status Report',
  'pacs.004': 'Payment Return',
  'camt.053': 'Bank To Customer Statement',
  'camt.054': 'Bank To Customer Debit Credit Notification',
  'camt.056': 'FI To FI Payment Cancellation Request',
  'camt.029': 'Resolution Of Investigation'
};

export function findReason(reasons: ReasonSets, set: string, code: string | undefined): ReasonCode | undefined {
  if (!code) {
    return undefined;
  }
  return (reasons[set] ?? []).find(r => r.code === code) ?? { code, name: code, description: '' };
}

// ---------------------------------------------------------------------------
// Shared fragments

const ns = (nmId: string): Record<string, string> => ({ xmlns: `urn:iso:std:iso:20022:tech:xsd:${nmId}` });

function documentRoot(nmId: string, body: string, children: (XNode | undefined)[]): XElement {
  return el('Document', [el(body, children)], ns(nmId)) as XElement;
}

const amount = (name: string, ctx: PaymentContext, value = ctx.amount): XElement | undefined =>
  leaf(name, value, { Ccy: ctx.currency });

const agent = (name: string, a: Agent): XElement | undefined => el(name, [el('FinInstnId', [leaf('BICFI', a.bic)])]);

const party = (name: string, p: Party): XElement | undefined =>
  el(name, [leaf('Nm', p.name), el('PstlAdr', [leaf('TwnNm', p.town), leaf('Ctry', p.country)])]);

function account(name: string, acct: { iban?: string; otherId?: string }, ccy?: string): XElement | undefined {
  const id = acct.iban ? leaf('IBAN', acct.iban) : el('Othr', [leaf('Id', acct.otherId)]);
  return el(name, [el('Id', [id]), leaf('Ccy', ccy)]);
}

/** Wrapper used by StsRsnInf, RtrRsnInf, CxlRsnInf and CxlStsRsnInf: <Rsn><Cd/></Rsn><AddtlInf/>. */
function reasonBlock(wrapper: string, r: ReasonCode | undefined, extra?: string): XElement | undefined {
  if (!r) {
    return undefined;
  }
  const info = (extra ?? r.name).slice(0, 105);
  return el(wrapper, [el('Rsn', [leaf('Cd', r.code)]), leaf('AddtlInf', info)]);
}

const explainReason = (r: ReasonCode): string => `${r.code} = ${r.name}${r.description ? `. ${r.description}` : ''}`;

function bankTxCode(family: 'RCDT' | 'ICDT', ctx: PaymentContext): XElement | undefined {
  // Domain PMNT (payments), family RCDT received / ICDT issued credit transfers.
  const sub = ctx.currency === 'EUR' ? 'ESCT' : 'XBCT';
  return el('BkTxCd', [el('Domn', [leaf('Cd', 'PMNT'), el('Fmly', [leaf('Cd', family), leaf('SubFmlyCd', sub)])])]);
}

function requirePayment(ctx: PaymentContext): NonNullable<PaymentContext['refs']['payment']> {
  if (!ctx.refs.payment) {
    throw new Error('This message refers to an earlier payment (pacs.008 or pacs.009), but there is none in the context.');
  }
  return ctx.refs.payment;
}

const cents = (v: string): number => Math.round(Number(v) * 100);
const fromCents = (c: number): string => (c / 100).toFixed(2);

// ---------------------------------------------------------------------------
// Builders

const pain001: Builder = ctx => {
  const nmId = VERSIONS['pain.001'];
  const creDtTm = ctx.clock();
  const msgId = ctx.id('PAIN');
  const pmtInfId = ctx.id('PMTINF');
  ctx.customerInstrId = ctx.customerInstrId ?? ctx.id('CUST-INSTR');
  ctx.refs.pain001 = { msgId, nmId, creDtTm, pmtInfId, nbOfTxs: '1', ctrlSum: ctx.amount };

  const root = documentRoot(nmId, 'CstmrCdtTrfInitn', [
    comment('Group Header: one per file. MsgId identifies this file between the customer and its bank'),
    el('GrpHdr', [
      leaf('MsgId', msgId),
      leaf('CreDtTm', creDtTm),
      leaf('NbOfTxs', '1'),
      leaf('CtrlSum', ctx.amount),
      el('InitgPty', [leaf('Nm', ctx.debtor.name)])
    ]),
    comment('Payment Information: a batch of payments from one debtor account on one date'),
    el('PmtInf', [
      leaf('PmtInfId', pmtInfId),
      leaf('PmtMtd', 'TRF'),
      leaf('NbOfTxs', '1'),
      leaf('CtrlSum', ctx.amount),
      el('ReqdExctnDt', [leaf('Dt', ctx.settlementDate)]),
      party('Dbtr', ctx.debtor),
      account('DbtrAcct', ctx.debtor),
      agent('DbtrAgt', ctx.debtorAgent),
      leaf('ChrgBr', ctx.chargeBearer),
      el('CdtTrfTxInf', [
        comment('InstrId is only between the customer and its bank. EndToEndId travels unchanged to the creditor'),
        el('PmtId', [leaf('InstrId', ctx.customerInstrId), leaf('EndToEndId', ctx.endToEndId)]),
        el('Amt', [amount('InstdAmt', ctx)]),
        agent('CdtrAgt', ctx.creditorAgent),
        party('Cdtr', ctx.creditor),
        account('CdtrAcct', ctx.creditor),
        el('RmtInf', [leaf('Ustrd', ctx.remittance)])
      ])
    ])
  ]);
  return {
    type: 'pain.001',
    nmId,
    root,
    headline: `pain.001: ${ctx.debtor.name} asks its bank to pay ${ctx.amount} ${ctx.currency} to ${ctx.creditor.name}.`,
    keys: [
      { label: 'MsgId', value: msgId },
      { label: 'PmtInfId', value: pmtInfId },
      { label: 'InstrId', value: ctx.customerInstrId },
      { label: 'EndToEndId', value: ctx.endToEndId },
      { label: 'InstdAmt', value: `${ctx.amount} ${ctx.currency}` }
    ]
  };
};

const pacs008: Builder = (ctx, params) => {
  const nmId = VERSIONS['pacs.008'];
  const cover = params.settlement === 'COVE';
  const creDtTm = ctx.clock();
  const msgId = ctx.id('MSG');
  ctx.bankInstrId = ctx.id('INSTR');
  ctx.uetr = ctx.uetr ?? ctx.uuid();
  ctx.refs.payment = { msgId, nmId, creDtTm };
  const fromPain = ctx.refs.pain001;

  const root = documentRoot(nmId, 'FIToFICstmrCdtTrf', [
    comment(
      fromPain
        ? `The debtor's bank turns the customer's pain.001 (${fromPain.msgId}) into an interbank payment with its own MsgId`
        : 'Group Header: info shared by all transactions in this message'
    ),
    el('GrpHdr', [
      leaf('MsgId', msgId),
      leaf('CreDtTm', creDtTm),
      leaf('NbOfTxs', '1'),
      amount('TtlIntrBkSttlmAmt', ctx),
      leaf('IntrBkSttlmDt', ctx.settlementDate),
      cover
        ? comment('COVE: this message tells the creditor bank about the payment. The money moves separately through the correspondent bank, in a pacs.009 COV')
        : comment('INDA: the instructed bank settles over an account it services for the sender'),
      el('SttlmInf', [leaf('SttlmMtd', cover ? 'COVE' : 'INDA'), cover ? agent('InstgRmbrsmntAgt', ctx.correspondent) : undefined])
    ]),
    el('CdtTrfTxInf', [
      comment(
        fromPain
          ? 'EndToEndId is copied unchanged from the pain.001. InstrId is new: it is now between the two banks. UETR is assigned here and stays the same in every related message'
          : 'UETR: unique end-to-end transaction reference. Every related message (status, return, cancellation) repeats it'
      ),
      el('PmtId', [leaf('InstrId', ctx.bankInstrId), leaf('EndToEndId', ctx.endToEndId), leaf('UETR', ctx.uetr)]),
      amount('IntrBkSttlmAmt', ctx),
      fromPain ? amount('InstdAmt', ctx) : undefined,
      leaf('ChrgBr', ctx.chargeBearer),
      agent('InstgAgt', ctx.debtorAgent),
      agent('InstdAgt', ctx.creditorAgent),
      party('Dbtr', ctx.debtor),
      account('DbtrAcct', ctx.debtor),
      agent('DbtrAgt', ctx.debtorAgent),
      agent('CdtrAgt', ctx.creditorAgent),
      party('Cdtr', ctx.creditor),
      account('CdtrAcct', ctx.creditor),
      el('RmtInf', [leaf('Ustrd', ctx.remittance)])
    ])
  ]);
  return {
    type: 'pacs.008',
    nmId,
    root,
    headline: `pacs.008: ${ctx.debtorAgent.name} asks ${ctx.creditorAgent.name} to credit ${ctx.creditor.name} with ${ctx.amount} ${ctx.currency}.`,
    keys: [
      { label: 'MsgId', value: msgId },
      { label: 'InstrId', value: ctx.bankInstrId },
      { label: 'EndToEndId', value: ctx.endToEndId },
      { label: 'UETR', value: ctx.uetr },
      { label: 'SttlmMtd', value: cover ? 'COVE' : 'INDA' }
    ],
    status: cover ? 'COVE' : undefined
  };
};

const pacs009Cover: Builder = ctx => {
  const nmId = VERSIONS['pacs.009'];
  const creDtTm = ctx.clock();
  const msgId = ctx.id('COV');
  const instrId = ctx.id('COV-INSTR');
  ctx.uetr = ctx.uetr ?? ctx.uuid();
  ctx.refs.cover = { msgId, nmId, creDtTm, instrId };

  const root = documentRoot(nmId, 'FICdtTrf', [
    el('GrpHdr', [
      leaf('MsgId', msgId),
      leaf('CreDtTm', creDtTm),
      leaf('NbOfTxs', '1'),
      amount('TtlIntrBkSttlmAmt', ctx),
      leaf('IntrBkSttlmDt', ctx.settlementDate),
      el('SttlmInf', [leaf('SttlmMtd', 'INDA')])
    ]),
    el('CdtTrfTxInf', [
      comment('Same EndToEndId and UETR as the customer payment (pacs.008) it covers, so the two can be matched'),
      el('PmtId', [leaf('InstrId', instrId), leaf('EndToEndId', ctx.endToEndId), leaf('UETR', ctx.uetr)]),
      amount('IntrBkSttlmAmt', ctx),
      agent('InstgAgt', ctx.debtorAgent),
      agent('InstdAgt', ctx.correspondent),
      comment('Bank to bank: the debtor and creditor here are the two banks, not the customers'),
      agent('Dbtr', ctx.debtorAgent),
      agent('Cdtr', ctx.creditorAgent),
      comment("The creditor bank's account at the correspondent, which the correspondent credits"),
      account('CdtrAcct', { otherId: ctx.nostroAccount }),
      comment('COV: the underlying customer payment, copied from the pacs.008 so the correspondent can screen it'),
      el('UndrlygCstmrCdtTrf', [
        party('Dbtr', ctx.debtor),
        account('DbtrAcct', ctx.debtor),
        agent('DbtrAgt', ctx.debtorAgent),
        agent('CdtrAgt', ctx.creditorAgent),
        party('Cdtr', ctx.creditor),
        account('CdtrAcct', ctx.creditor),
        el('RmtInf', [leaf('Ustrd', ctx.remittance)]),
        amount('InstdAmt', ctx)
      ])
    ])
  ]);
  return {
    type: 'pacs.009',
    nmId,
    root,
    headline: `pacs.009 COV: ${ctx.debtorAgent.name} asks ${ctx.correspondent.name} to move the funds to ${ctx.creditorAgent.name}.`,
    keys: [
      { label: 'MsgId', value: msgId },
      { label: 'InstrId', value: instrId },
      { label: 'EndToEndId', value: ctx.endToEndId },
      { label: 'UETR', value: ctx.uetr }
    ],
    status: 'COV'
  };
};

const pacs002: Builder = (ctx, params, reasons) => {
  const nmId = VERSIONS['pacs.002'];
  const orig = requirePayment(ctx);
  const sts = params.status ?? 'ACSC';
  const reason = sts === 'RJCT' ? findReason(reasons, 'status', params.reason ?? 'AC04') : undefined;
  const creDtTm = ctx.clock();
  const msgId = ctx.id('STS');

  const stsNote: Record<string, string> = {
    ACSC: 'ACSC = AcceptedSettlementCompleted: the money has been settled between the banks',
    ACSP: 'ACSP = AcceptedSettlementInProcess: accepted, settlement not yet done',
    ACCP: 'ACCP = AcceptedCustomerProfile: accepted after checks',
    RJCT: 'RJCT = Rejected. The reason code explains why'
  };

  const root = documentRoot(nmId, 'FIToFIPmtStsRpt', [
    el('GrpHdr', [leaf('MsgId', msgId), leaf('CreDtTm', creDtTm)]),
    comment(`Points back to the original ${orig.nmId.slice(0, 8)}: OrgnlMsgId = its GrpHdr/MsgId`),
    el('OrgnlGrpInfAndSts', [leaf('OrgnlMsgId', orig.msgId), leaf('OrgnlMsgNmId', orig.nmId), leaf('OrgnlCreDtTm', orig.creDtTm)]),
    el('TxInfAndSts', [
      leaf('StsId', ctx.id('STS-TX')),
      comment('The original transaction, identified by its InstrId, EndToEndId and UETR'),
      leaf('OrgnlInstrId', ctx.bankInstrId),
      leaf('OrgnlEndToEndId', ctx.endToEndId),
      leaf('OrgnlUETR', ctx.uetr),
      comment(stsNote[sts] ?? `${sts}: transaction status`),
      leaf('TxSts', sts),
      reason ? comment(explainReason(reason)) : undefined,
      reasonBlock('StsRsnInf', reason),
      sts === 'ACSC' ? el('FctvIntrBkSttlmDt', [leaf('Dt', ctx.settlementDate)]) : undefined,
      agent('InstgAgt', ctx.creditorAgent),
      agent('InstdAgt', ctx.debtorAgent)
    ])
  ]);
  return {
    type: 'pacs.002',
    nmId,
    root,
    headline:
      sts === 'RJCT'
        ? `pacs.002: ${ctx.creditorAgent.name} rejects the payment (${reason?.code} ${reason?.name}).`
        : `pacs.002: ${ctx.creditorAgent.name} confirms the payment status ${sts}.`,
    keys: [
      { label: 'MsgId', value: msgId },
      { label: 'OrgnlMsgId', value: orig.msgId },
      { label: 'OrgnlEndToEndId', value: ctx.endToEndId },
      ...(ctx.uetr ? [{ label: 'OrgnlUETR', value: ctx.uetr }] : []),
      { label: 'TxSts', value: sts },
      ...(reason ? [{ label: 'Reason', value: reason.code }] : [])
    ],
    status: reason ? `${sts} · ${reason.code}` : sts
  };
};

const pain002: Builder = (ctx, params, reasons) => {
  const nmId = VERSIONS['pain.002'];
  const orig = ctx.refs.pain001;
  if (!orig) {
    throw new Error('pain.002 refers to a pain.001, but there is none in the context.');
  }
  const sts = params.status ?? 'ACCP';
  const reason = sts === 'RJCT' ? findReason(reasons, 'status', params.reason ?? 'AC04') : undefined;
  const relayed = params.relay === 'true';
  const creDtTm = ctx.clock();
  const msgId = ctx.id('PSR');

  const root = documentRoot(nmId, 'CstmrPmtStsRpt', [
    el('GrpHdr', [leaf('MsgId', msgId), leaf('CreDtTm', creDtTm), agent('DbtrAgt', ctx.debtorAgent)]),
    comment(`Points back to the customer's pain.001 file (${orig.msgId}), not to the interbank pacs.008`),
    el('OrgnlGrpInfAndSts', [
      leaf('OrgnlMsgId', orig.msgId),
      leaf('OrgnlMsgNmId', orig.nmId),
      leaf('OrgnlCreDtTm', orig.creDtTm),
      leaf('OrgnlNbOfTxs', orig.nbOfTxs),
      leaf('OrgnlCtrlSum', orig.ctrlSum),
      leaf('GrpSts', sts)
    ]),
    el('OrgnlPmtInfAndSts', [
      leaf('OrgnlPmtInfId', orig.pmtInfId),
      leaf('PmtInfSts', sts),
      el('TxInfAndSts', [
        leaf('StsId', ctx.id('PSR-TX')),
        comment("The customer's own InstrId from the pain.001, plus the UETR its bank assigned"),
        leaf('OrgnlInstrId', ctx.customerInstrId),
        leaf('OrgnlEndToEndId', ctx.endToEndId),
        leaf('OrgnlUETR', ctx.uetr),
        leaf('TxSts', sts),
        reason
          ? comment(`${explainReason(reason)}${relayed ? ". The debtor's bank passes on the reason it received in the pacs.002" : ''}`)
          : undefined,
        reasonBlock('StsRsnInf', reason, relayed && reason ? `Rejected by creditor bank: ${reason.name}` : undefined)
      ])
    ])
  ]);
  return {
    type: 'pain.002',
    nmId,
    root,
    headline:
      sts === 'RJCT'
        ? `pain.002: ${ctx.debtorAgent.name} tells ${ctx.debtor.name} that the payment was rejected (${reason?.code}).`
        : `pain.002: ${ctx.debtorAgent.name} tells ${ctx.debtor.name} that the payment was accepted.`,
    keys: [
      { label: 'MsgId', value: msgId },
      { label: 'OrgnlMsgId', value: orig.msgId },
      { label: 'OrgnlPmtInfId', value: orig.pmtInfId },
      ...(ctx.customerInstrId ? [{ label: 'OrgnlInstrId', value: ctx.customerInstrId }] : []),
      { label: 'OrgnlEndToEndId', value: ctx.endToEndId },
      { label: 'TxSts', value: sts }
    ],
    status: reason ? `${sts} · ${reason.code}` : sts
  };
};

const pacs004: Builder = (ctx, params, reasons) => {
  const nmId = VERSIONS['pacs.004'];
  const orig = requirePayment(ctx);
  const reason = findReason(reasons, 'return', params.reason ?? 'AC04');
  const afterCancel = ctx.refs.camt056;
  const creDtTm = ctx.clock();
  const msgId = ctx.id('RTR');
  const rtrId = ctx.id('RTR-TX');
  const extra = reason?.code === 'FOCR' && afterCancel?.caseId ? `Return following cancellation case ${afterCancel.caseId}` : undefined;

  const root = documentRoot(nmId, 'PmtRtr', [
    el('GrpHdr', [
      leaf('MsgId', msgId),
      leaf('CreDtTm', creDtTm),
      leaf('NbOfTxs', '1'),
      amount('TtlRtrdIntrBkSttlmAmt', ctx),
      leaf('IntrBkSttlmDt', creDtTm.slice(0, 10)),
      el('SttlmInf', [leaf('SttlmMtd', 'INDA')])
    ]),
    comment(`The original payment being returned: OrgnlMsgId = the ${orig.nmId.slice(0, 8)} MsgId`),
    el('OrgnlGrpInf', [leaf('OrgnlMsgId', orig.msgId), leaf('OrgnlMsgNmId', orig.nmId), leaf('OrgnlCreDtTm', orig.creDtTm)]),
    el('TxInf', [
      leaf('RtrId', rtrId),
      leaf('OrgnlInstrId', ctx.bankInstrId),
      leaf('OrgnlEndToEndId', ctx.endToEndId),
      leaf('OrgnlUETR', ctx.uetr),
      amount('OrgnlIntrBkSttlmAmt', ctx),
      leaf('OrgnlIntrBkSttlmDt', ctx.settlementDate),
      comment('The money goes back: a new interbank settlement in the opposite direction'),
      amount('RtrdIntrBkSttlmAmt', ctx),
      leaf('ChrgBr', ctx.chargeBearer),
      agent('InstgAgt', ctx.creditorAgent),
      agent('InstdAgt', ctx.debtorAgent),
      reason ? comment(explainReason(reason)) : undefined,
      reasonBlock('RtrRsnInf', reason, extra)
    ])
  ]);
  return {
    type: 'pacs.004',
    nmId,
    root,
    headline: `pacs.004: ${ctx.creditorAgent.name} sends ${ctx.amount} ${ctx.currency} back to ${ctx.debtorAgent.name} (${reason?.code} ${reason?.name}).`,
    keys: [
      { label: 'MsgId', value: msgId },
      { label: 'OrgnlMsgId', value: orig.msgId },
      { label: 'OrgnlEndToEndId', value: ctx.endToEndId },
      ...(ctx.uetr ? [{ label: 'OrgnlUETR', value: ctx.uetr }] : []),
      { label: 'Reason', value: reason?.code ?? '' }
    ],
    status: `RTRN · ${reason?.code}`
  };
};

const camt056: Builder = (ctx, params, reasons) => {
  const nmId = VERSIONS['camt.056'];
  const orig = requirePayment(ctx);
  const reason = findReason(reasons, 'cancellation', params.reason ?? 'DUPL');
  const creDtTm = ctx.clock();
  const assignmentId = ctx.id('CXL');
  const caseId = ctx.id('CASE');
  const cxlId = ctx.id('CXL-TX');
  ctx.refs.camt056 = { msgId: assignmentId, nmId, creDtTm, cxlId, caseId, caseCreatorBic: ctx.debtorAgent.bic };

  const root = documentRoot(nmId, 'FIToFIPmtCxlReq', [
    comment('Assignment: who asks whom. Its Id plays the role of the message id'),
    el('Assgnmt', [
      leaf('Id', assignmentId),
      el('Assgnr', [agent('Agt', ctx.debtorAgent)]),
      el('Assgne', [agent('Agt', ctx.creditorAgent)]),
      leaf('CreDtTm', creDtTm)
    ]),
    comment('Case: the investigation this request opens. The answer (camt.029) refers to the same case Id'),
    el('Case', [leaf('Id', caseId), el('Cretr', [agent('Agt', ctx.debtorAgent)])]),
    el('Undrlyg', [
      el('TxInf', [
        leaf('CxlId', cxlId),
        comment(`The payment to cancel: the original ${orig.nmId.slice(0, 8)}`),
        el('OrgnlGrpInf', [leaf('OrgnlMsgId', orig.msgId), leaf('OrgnlMsgNmId', orig.nmId), leaf('OrgnlCreDtTm', orig.creDtTm)]),
        leaf('OrgnlInstrId', ctx.bankInstrId),
        leaf('OrgnlEndToEndId', ctx.endToEndId),
        leaf('OrgnlUETR', ctx.uetr),
        amount('OrgnlIntrBkSttlmAmt', ctx),
        leaf('OrgnlIntrBkSttlmDt', ctx.settlementDate),
        reason ? comment(explainReason(reason)) : undefined,
        reasonBlock('CxlRsnInf', reason)
      ])
    ])
  ]);
  return {
    type: 'camt.056',
    nmId,
    root,
    headline: `camt.056: ${ctx.debtorAgent.name} asks ${ctx.creditorAgent.name} to cancel the payment (${reason?.code} ${reason?.name}).`,
    keys: [
      { label: 'Assgnmt/Id', value: assignmentId },
      { label: 'Case/Id', value: caseId },
      { label: 'OrgnlMsgId', value: orig.msgId },
      { label: 'OrgnlEndToEndId', value: ctx.endToEndId },
      ...(ctx.uetr ? [{ label: 'OrgnlUETR', value: ctx.uetr }] : []),
      { label: 'Reason', value: reason?.code ?? '' }
    ],
    status: `CXL · ${reason?.code}`
  };
};

const camt029: Builder = (ctx, params, reasons) => {
  const nmId = VERSIONS['camt.029'];
  const orig = requirePayment(ctx);
  const req = ctx.refs.camt056;
  const accepted = params.outcome !== 'rejected';
  const reason = accepted ? undefined : findReason(reasons, 'cancellationRejection', params.reason ?? 'CUST');
  const creDtTm = ctx.clock();
  const assignmentId = ctx.id('RES');

  const root = documentRoot(nmId, 'RsltnOfInvstgtn', [
    comment('Assignment: the answer goes back from the creditor bank to the debtor bank'),
    el('Assgnmt', [
      leaf('Id', assignmentId),
      el('Assgnr', [agent('Agt', ctx.creditorAgent)]),
      el('Assgne', [agent('Agt', ctx.debtorAgent)]),
      leaf('CreDtTm', creDtTm)
    ]),
    req?.caseId ? comment('The case being answered: same Id as Case/Id in the camt.056') : undefined,
    req?.caseId
      ? el('RslvdCase', [leaf('Id', req.caseId), el('Cretr', [agent('Agt', { bic: req.caseCreatorBic ?? ctx.debtorAgent.bic, name: '' })])])
      : undefined,
    comment(accepted ? 'CNCL = cancelled as requested' : 'RJCR = cancellation request rejected'),
    el('Sts', [leaf('Conf', accepted ? 'CNCL' : 'RJCR')]),
    el('CxlDtls', [
      el('OrgnlGrpInfAndSts', [leaf('OrgnlMsgId', orig.msgId), leaf('OrgnlMsgNmId', orig.nmId), leaf('OrgnlCreDtTm', orig.creDtTm)]),
      el('TxInfAndSts', [
        leaf('CxlStsId', ctx.id('RES-TX')),
        leaf('OrgnlInstrId', ctx.bankInstrId),
        leaf('OrgnlEndToEndId', ctx.endToEndId),
        leaf('OrgnlUETR', ctx.uetr),
        comment(
          accepted
            ? 'ACCR = cancellation accepted. The funds are then sent back with a pacs.004 (reason FOCR)'
            : 'RJCR = cancellation rejected. The payment stands'
        ),
        leaf('TxCxlSts', accepted ? 'ACCR' : 'RJCR'),
        reason ? comment(explainReason(reason)) : undefined,
        reasonBlock('CxlStsRsnInf', reason),
        amount('OrgnlIntrBkSttlmAmt', ctx),
        leaf('OrgnlIntrBkSttlmDt', ctx.settlementDate)
      ])
    ])
  ]);
  return {
    type: 'camt.029',
    nmId,
    root,
    headline: accepted
      ? `camt.029: ${ctx.creditorAgent.name} accepts the cancellation request.`
      : `camt.029: ${ctx.creditorAgent.name} rejects the cancellation request (${reason?.code} ${reason?.name}).`,
    keys: [
      { label: 'Assgnmt/Id', value: assignmentId },
      ...(req?.caseId ? [{ label: 'RslvdCase/Id', value: req.caseId }] : []),
      { label: 'OrgnlMsgId', value: orig.msgId },
      { label: 'OrgnlEndToEndId', value: ctx.endToEndId },
      { label: 'Conf', value: accepted ? 'CNCL' : 'RJCR' },
      ...(reason ? [{ label: 'Reason', value: reason.code }] : [])
    ],
    status: accepted ? 'CNCL' : `RJCR · ${reason?.code}`
  };
};

const camt054: Builder = (ctx, params) => {
  const nmId = VERSIONS['camt.054'];
  const nostro = params.account === 'nostro';
  const creDtTm = ctx.clock();
  const msgId = ctx.id('NTF');
  const cover = ctx.refs.cover;

  const acct = nostro ? account('Acct', { otherId: ctx.nostroAccount }, ctx.currency) : account('Acct', ctx.creditor, ctx.currency);
  const tx = el('TxDtls', [
    comment(nostro ? 'References of the pacs.009 COV that moved the funds' : 'EndToEndId lets the creditor match the credit to its invoice'),
    el('Refs', [
      nostro ? leaf('MsgId', cover?.msgId) : undefined,
      nostro ? leaf('InstrId', cover?.instrId) : undefined,
      leaf('EndToEndId', ctx.endToEndId),
      leaf('UETR', ctx.uetr)
    ]),
    amount('Amt', ctx),
    leaf('CdtDbtInd', 'CRDT'),
    nostro
      ? undefined
      : el('RltdPties', [el('Dbtr', [el('Pty', [leaf('Nm', ctx.debtor.name)])]), account('DbtrAcct', ctx.debtor)]),
    el('RltdAgts', [agent('DbtrAgt', ctx.debtorAgent)]),
    nostro ? undefined : el('RmtInf', [leaf('Ustrd', ctx.remittance)])
  ]);

  const root = documentRoot(nmId, 'BkToCstmrDbtCdtNtfctn', [
    el('GrpHdr', [leaf('MsgId', msgId), leaf('CreDtTm', creDtTm)]),
    el('Ntfctn', [
      leaf('Id', ctx.id('NTF-ACCT')),
      leaf('CreDtTm', creDtTm),
      comment(nostro ? "The creditor bank's account at the correspondent (its nostro account)" : "The creditor's account that was credited"),
      acct,
      el('Ntry', [
        leaf('NtryRef', ctx.id('ENTRY')),
        amount('Amt', ctx),
        leaf('CdtDbtInd', 'CRDT'),
        el('Sts', [leaf('Cd', 'BOOK')]),
        el('BookgDt', [leaf('Dt', creDtTm.slice(0, 10))]),
        el('ValDt', [leaf('Dt', ctx.settlementDate)]),
        leaf('AcctSvcrRef', ctx.id('BANKREF')),
        comment('Bank transaction code: PMNT (payments) / RCDT (received credit transfer)'),
        bankTxCode('RCDT', ctx),
        el('NtryDtls', [tx])
      ])
    ])
  ]);
  return {
    type: 'camt.054',
    nmId,
    root,
    headline: nostro
      ? `camt.054: ${ctx.correspondent.name} tells ${ctx.creditorAgent.name} that ${ctx.amount} ${ctx.currency} was credited to its account.`
      : `camt.054: ${ctx.creditorAgent.name} tells ${ctx.creditor.name} that ${ctx.amount} ${ctx.currency} was credited.`,
    keys: [
      { label: 'MsgId', value: msgId },
      { label: 'EndToEndId', value: ctx.endToEndId },
      ...(ctx.uetr ? [{ label: 'UETR', value: ctx.uetr }] : []),
      { label: 'CdtDbtInd', value: 'CRDT' }
    ],
    status: 'CRDT'
  };
};

const camt053: Builder = ctx => {
  const nmId = VERSIONS['camt.053'];
  const creDtTm = ctx.clock();
  const msgId = ctx.id('STMT');
  const pain = ctx.refs.pain001;
  const amt = cents(ctx.amount);
  const opening = amt * 4 + 52340;
  const closing = opening - amt;
  const day = ctx.settlementDate;

  const balance = (code: string, value: number) =>
    el('Bal', [
      el('Tp', [el('CdOrPrtry', [leaf('Cd', code)])]),
      amount('Amt', ctx, fromCents(value)),
      leaf('CdtDbtInd', 'CRDT'),
      el('Dt', [leaf('Dt', day)])
    ]);

  const root = documentRoot(nmId, 'BkToCstmrStmt', [
    el('GrpHdr', [leaf('MsgId', msgId), leaf('CreDtTm', creDtTm)]),
    comment('One statement = one account, one period'),
    el('Stmt', [
      leaf('Id', ctx.id('STMT-ACCT')),
      leaf('ElctrncSeqNb', '1'),
      leaf('CreDtTm', creDtTm),
      account('Acct', ctx.debtor, ctx.currency),
      comment('Opening booked balance'),
      balance('OPBD', opening),
      comment(`Closing booked balance = opening - ${ctx.amount}`),
      balance('CLBD', closing),
      el('Ntry', [
        leaf('NtryRef', ctx.id('ENTRY')),
        amount('Amt', ctx),
        leaf('CdtDbtInd', 'DBIT'),
        el('Sts', [leaf('Cd', 'BOOK')]),
        el('BookgDt', [leaf('Dt', day)]),
        el('ValDt', [leaf('Dt', day)]),
        leaf('AcctSvcrRef', ctx.id('BANKREF')),
        comment('Bank transaction code: PMNT (payments) / ICDT (issued credit transfer)'),
        bankTxCode('ICDT', ctx),
        el('NtryDtls', [
          el('TxDtls', [
            comment("The customer's own references from the pain.001, so it can reconcile the debit"),
            el('Refs', [
              leaf('MsgId', pain?.msgId),
              leaf('PmtInfId', pain?.pmtInfId),
              leaf('InstrId', ctx.customerInstrId),
              leaf('EndToEndId', ctx.endToEndId),
              leaf('UETR', ctx.uetr)
            ]),
            amount('Amt', ctx),
            leaf('CdtDbtInd', 'DBIT'),
            el('RltdPties', [el('Cdtr', [el('Pty', [leaf('Nm', ctx.creditor.name)])]), account('CdtrAcct', ctx.creditor)]),
            el('RltdAgts', [agent('CdtrAgt', ctx.creditorAgent)]),
            el('RmtInf', [leaf('Ustrd', ctx.remittance)])
          ])
        ])
      ])
    ])
  ]);
  return {
    type: 'camt.053',
    nmId,
    root,
    headline: `camt.053: end-of-day statement for ${ctx.debtor.name}, showing the ${ctx.amount} ${ctx.currency} debit.`,
    keys: [
      { label: 'MsgId', value: msgId },
      ...(pain ? [{ label: 'Refs/MsgId', value: pain.msgId }] : []),
      { label: 'EndToEndId', value: ctx.endToEndId },
      { label: 'Closing balance', value: `${fromCents(closing)} ${ctx.currency}` }
    ],
    status: 'DBIT'
  };
};

export const BUILDERS: Record<MessageType, Builder> = {
  'pain.001': pain001,
  'pain.002': pain002,
  'pacs.008': pacs008,
  'pacs.009': pacs009Cover,
  'pacs.002': pacs002,
  'pacs.004': pacs004,
  'camt.053': camt053,
  'camt.054': camt054,
  'camt.056': camt056,
  'camt.029': camt029
};
