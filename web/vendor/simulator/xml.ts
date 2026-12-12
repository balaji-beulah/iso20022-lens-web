// Small XML helpers for the simulator: a builder that writes indented XML with
// comments, and a minimal reader used to pick values out of an open message.
// No external dependencies.

export interface XElement {
  kind: 'el';
  name: string;
  attrs?: Record<string, string>;
  text?: string;
  children?: XNode[];
}

export interface XComment {
  kind: 'comment';
  text: string;
}

export type XNode = XElement | XComment;
type Child = XNode | undefined | null | false;

/** Leaf element with text. Returns undefined when the value is missing, so optional fields drop out. */
export function leaf(name: string, value: string | number | undefined | null, attrs?: Record<string, string>): XElement | undefined {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }
  return { kind: 'el', name, attrs, text: String(value) };
}

/** Container element. Returns undefined when it has no element children. */
export function el(name: string, children: Child[], attrs?: Record<string, string>): XElement | undefined {
  const kids = children.filter((c): c is XNode => !!c);
  if (!kids.some(k => k.kind === 'el')) {
    return undefined;
  }
  return { kind: 'el', name, attrs, children: kids };
}

export function comment(text: string | undefined): XComment | undefined {
  return text ? { kind: 'comment', text } : undefined;
}

const escText = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escAttr = (s: string): string => escText(s).replace(/"/g, '&quot;');
// "--" is not allowed inside an XML comment.
const escComment = (s: string): string => s.replace(/-{2,}/g, m => m.split('').join(' '));

function openTag(e: XElement): string {
  const attrs = e.attrs ? Object.entries(e.attrs).map(([k, v]) => ` ${k}="${escAttr(v)}"`).join('') : '';
  return `<${e.name}${attrs}>`;
}

/** Short single-child chains are written on one line, e.g. <Id><IBAN>…</IBAN></Id>. */
function inline(e: XElement, depth = 1): string | undefined {
  if (e.text !== undefined) {
    return `${openTag(e)}${escText(e.text)}</${e.name}>`;
  }
  const kids = e.children ?? [];
  if (depth >= 3 || kids.length !== 1 || kids[0].kind !== 'el') {
    return undefined;
  }
  const inner = inline(kids[0], depth + 1);
  return inner === undefined ? undefined : `${openTag(e)}${inner}</${e.name}>`;
}

function render(node: XNode, indent: string, out: string[]): void {
  if (node.kind === 'comment') {
    out.push(`${indent}<!-- ${escComment(node.text)} -->`);
    return;
  }
  const one = inline(node);
  if (one !== undefined && indent.length + one.length <= 100) {
    out.push(indent + one);
    return;
  }
  out.push(indent + openTag(node));
  for (const c of node.children ?? []) {
    render(c, indent + '  ', out);
  }
  out.push(`${indent}</${node.name}>`);
}

/** Full document: XML declaration, leading comments, then the root element. */
export function toXml(root: XElement, leadingComments: string[] = []): string {
  const out = ['<?xml version="1.0" encoding="UTF-8"?>'];
  for (const c of leadingComments) {
    out.push(`<!-- ${escComment(c)} -->`);
  }
  render(root, '', out);
  return out.join('\n') + '\n';
}

// ---------------------------------------------------------------------------
// Minimal reader

export interface ParsedElement {
  name: string; // local name, prefix removed
  attrs: Record<string, string>;
  children: ParsedElement[];
  text: string;
}

const decode = (s: string): string =>
  s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|lt|gt|amp|quot|apos);/g, (_, e: string) => {
    if (e[0] === '#') {
      const cp = e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      // Out-of-range or surrogate references (e.g. &#99999999;) become the replacement character.
      return cp > 0 && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff) ? String.fromCodePoint(cp) : '�';
    }
    return ({ lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" } as Record<string, string>)[e];
  });

/** Parses well-formed XML into a simple tree. Throws on mismatched tags. */
export function parseXml(text: string): ParsedElement {
  const re = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>|<\/\s*([A-Za-z_][\w.:-]*)\s*>|<([A-Za-z_][\w.:-]*)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>|([^<]+)/g;
  const local = (n: string): string => n.split(':').pop() as string;
  const stack: ParsedElement[] = [];
  let root: ParsedElement | undefined;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const [, cdata, close, open, attrText, selfClose, chars] = m;
    const top = stack[stack.length - 1];
    if (cdata !== undefined) {
      if (top) top.text += cdata;
    } else if (chars !== undefined) {
      if (top) top.text += decode(chars);
    } else if (close) {
      const e = stack.pop();
      if (!e || e.name !== local(close)) {
        throw new Error(`Not well-formed XML: unexpected </${close}>`);
      }
    } else if (open) {
      const attrs: Record<string, string> = {};
      for (const a of attrText.matchAll(/([\w.:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
        attrs[a[1]] = decode(a[2] ?? a[3] ?? '');
      }
      const e: ParsedElement = { name: local(open), attrs, children: [], text: '' };
      if (top) {
        top.children.push(e);
      } else if (!root) {
        root = e;
      } else {
        throw new Error('Not well-formed XML: more than one root element');
      }
      if (!selfClose) {
        stack.push(e);
      }
    }
  }
  if (!root || stack.length) {
    throw new Error('Not well-formed XML: missing or unclosed root element');
  }
  return root;
}

/** First element at a slash-separated child path, e.g. find(doc, 'GrpHdr/MsgId'). */
export function find(node: ParsedElement | undefined, path: string): ParsedElement | undefined {
  let cur = node;
  for (const part of path.split('/')) {
    cur = cur?.children.find(c => c.name === part);
  }
  return cur;
}

/** Trimmed text at a path, or undefined if absent/empty. */
export function textAt(node: ParsedElement | undefined, path: string): string | undefined {
  const t = find(node, path)?.text.trim();
  return t ? t : undefined;
}
