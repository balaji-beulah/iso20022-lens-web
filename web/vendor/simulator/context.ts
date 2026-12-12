// The shared "payment context" for one simulation run: parties, amounts and the
// identifiers that must stay consistent across every message in a scenario.
// No vscode imports here, so the simulator can be tested with plain Node.

/** Message versions produced by the simulator (same as the bundled samples). */
export const VERSIONS = {
  'pain.001': 'pain.001.001.13',
  'pain.002': 'pain.002.001.15',
  'pacs.008': 'pacs.008.001.14',
  'pacs.009': 'pacs.009.001.13',
  'pacs.002': 'pacs.002.001.16',
  'pacs.004': 'pacs.004.001.15',
  'camt.053': 'camt.053.001.14',
  'camt.054': 'camt.054.001.14',
  'camt.056': 'camt.056.001.12',
  'camt.029': 'camt.029.001.14'
} as const;

export type MessageType = keyof typeof VERSIONS;

export interface Party {
  name: string;
  town: string;
  country: string;
  iban: string;
}

export interface Agent {
  bic: string;
  name: string;
}

/** Header data of a message that a later message refers back to. */
export interface MsgRef {
  msgId: string;
  nmId: string; // e.g. pacs.008.001.14, used as OrgnlMsgNmId
  creDtTm?: string;
}

export interface PaymentContext {
  amount: string; // decimal with 2 places, e.g. "1250.00"
  currency: string;
  debtor: Party;
  creditor: Party;
  debtorAgent: Agent;
  creditorAgent: Agent;
  correspondent: Agent;
  /** Creditor's bank's account at the correspondent (cover scenario). */
  nostroAccount: string;
  /** Set by the debtor and carried unchanged end to end. */
  endToEndId: string;
  /** The customer's own instruction id (pain.001), point to point with its bank. */
  customerInstrId?: string;
  /** Instruction id the debtor's bank uses in the interbank message. */
  bankInstrId?: string;
  /** Unique end-to-end transaction reference, assigned by the debtor's bank. */
  uetr?: string;
  remittance?: string;
  chargeBearer: string;
  settlementDate: string; // YYYY-MM-DD
  refs: {
    /** The customer's pain.001 file. */
    pain001?: MsgRef & { pmtInfId: string; nbOfTxs?: string; ctrlSum?: string };
    /** The interbank customer payment (pacs.008) that status, return and cancellation messages refer to. */
    payment?: MsgRef;
    /** The pacs.009 COV in the cover scenario. */
    cover?: MsgRef & { instrId?: string };
    /** The cancellation request that a camt.029 answers. */
    camt056?: MsgRef & { cxlId?: string; caseId?: string; caseCreatorBic?: string };
  };
  /** Next timestamp in the run (each message is a few minutes after the previous one). */
  clock(): string;
  /** New identifier with the given prefix, unique within the run. */
  id(prefix: string): string;
  /** New random UUID v4 (used for UETR). */
  uuid(): string;
}

export interface ContextOptions {
  amount?: string;
  currency?: string;
  now?: Date;
  /** Seed for repeatable ids and UETRs (tests). */
  seed?: number;
}

/** Small seeded PRNG (mulberry32). */
export function makeRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Random UUID version 4 (lower case), the format required for UETR. */
export function uuidV4(rand: () => number): string {
  const hex = (n: number): string => Array.from({ length: n }, () => Math.floor(rand() * 16).toString(16)).join('');
  const variant = '89ab'[Math.floor(rand() * 4)];
  return `${hex(8)}-${hex(4)}-4${hex(3)}-${variant}${hex(3)}-${hex(12)}`;
}

const pad = (n: number, w = 2): string => String(n).padStart(w, '0');

export function isoDate(d: Date): string {
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

export function isoDateTime(d: Date): string {
  return `${isoDate(d)}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}Z`;
}

/** Normalises a user-entered amount to 2 decimals. Returns undefined if invalid. */
export function normaliseAmount(input: string): string | undefined {
  const s = input.trim().replace(/[,\s_]/g, '');
  if (!/^\d{1,13}(\.\d{1,2})?$/.test(s)) {
    return undefined;
  }
  const n = Number(s);
  return n > 0 ? n.toFixed(2) : undefined;
}

export const DEFAULT_PARTIES = {
  // Well-known documentation example IBANs (valid check digits, not real accounts).
  debtor: { name: 'Acme GmbH', town: 'Frankfurt', country: 'DE', iban: 'DE89370400440532013000' },
  creditor: { name: 'Dupont SARL', town: 'Paris', country: 'FR', iban: 'FR1420041010050500013M02606' },
  // Fictional banks. The BICs follow the BIC format but do not belong to real institutions.
  debtorAgent: { bic: 'DBTRDEFFXXX', name: 'Debtor Bank (DE)' },
  creditorAgent: { bic: 'CDTRFRPPXXX', name: 'Creditor Bank (FR)' },
  correspondent: { bic: 'CORRUS33XXX', name: 'Correspondent Bank (US)' }
};

export function createContext(opts: ContextOptions = {}): PaymentContext {
  // Random seed by default, so two runs in the same millisecond still get different ids.
  const rand = makeRandom(opts.seed ?? Math.floor(Math.random() * 0x100000000));
  const start = new Date(opts.now ?? new Date());
  start.setUTCSeconds(0, 0);
  let minutes = 0;
  const run = `${isoDate(start).replace(/-/g, '')}-${pad(Math.floor(rand() * 10000), 4)}`;
  const used = new Map<string, number>();

  const ctx: PaymentContext = {
    amount: normaliseAmount(opts.amount ?? '') ?? '1250.00',
    currency: opts.currency ?? 'EUR',
    debtor: { ...DEFAULT_PARTIES.debtor },
    creditor: { ...DEFAULT_PARTIES.creditor },
    debtorAgent: { ...DEFAULT_PARTIES.debtorAgent },
    creditorAgent: { ...DEFAULT_PARTIES.creditorAgent },
    correspondent: { ...DEFAULT_PARTIES.correspondent },
    nostroAccount: `NOSTRO-${pad(Math.floor(rand() * 1e8), 8)}`,
    endToEndId: `E2E-INV-${pad(Math.floor(rand() * 10000), 4)}`,
    customerInstrId: undefined,
    bankInstrId: undefined,
    uetr: undefined,
    remittance: undefined,
    chargeBearer: 'SHAR',
    settlementDate: isoDate(start),
    refs: {},
    clock() {
      const d = new Date(start.getTime() + minutes * 60_000);
      minutes += 3 + Math.floor(rand() * 5);
      return isoDateTime(d);
    },
    id(prefix: string) {
      const n = (used.get(prefix) ?? 0) + 1;
      used.set(prefix, n);
      return n === 1 ? `${prefix}-${run}` : `${prefix}-${run}-${n}`;
    },
    uuid() {
      return uuidV4(rand);
    }
  };
  ctx.remittance = `Invoice ${ctx.endToEndId.slice(-4)}`;
  return ctx;
}
