// The bundled sample messages, imported as text at build time (esbuild loads .xml as text).
// test/web.js checks that this list matches data/messages.json.
import s0 from '../vendor/samples/pacs.008.xml';
import s1 from '../vendor/samples/pacs.009.xml';
import s2 from '../vendor/samples/pacs.002.xml';
import s3 from '../vendor/samples/pacs.004.xml';
import s4 from '../vendor/samples/pain.001.xml';
import s5 from '../vendor/samples/pain.002.xml';
import s6 from '../vendor/samples/camt.052.xml';
import s7 from '../vendor/samples/camt.053.xml';
import s8 from '../vendor/samples/camt.054.xml';
import s9 from '../vendor/samples/camt.056.xml';
import s10 from '../vendor/samples/camt.029.xml';

const normalise = (s: string): string => s.replace(/\r\n/g, '\n');

export const SAMPLES: Record<string, string> = Object.fromEntries(
  Object.entries({
  'pacs.008.xml': s0,
  'pacs.009.xml': s1,
  'pacs.002.xml': s2,
  'pacs.004.xml': s3,
  'pain.001.xml': s4,
  'pain.002.xml': s5,
  'camt.052.xml': s6,
  'camt.053.xml': s7,
  'camt.054.xml': s8,
  'camt.056.xml': s9,
  'camt.029.xml': s10
  }).map(([k, v]) => [k, normalise(v)])
);
