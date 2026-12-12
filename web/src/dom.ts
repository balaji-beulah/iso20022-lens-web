// Tiny DOM helpers. Everything is built with createElement and textContent, never innerHTML,
// so text from messages or from the visitor can never become markup.

export type Child = Node | string | number | null | undefined | false;
export type AttrValue = string | number | boolean | null | undefined | ((ev: Event) => void);

export function append(parent: Node, children: Child[]): void {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    parent.appendChild(typeof c === 'object' ? c : document.createTextNode(String(c)));
  }
}

/** h('button', { class: 'btn', onclick: fn }, 'Label') */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, AttrValue> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (typeof v === 'function') el.addEventListener(k.replace(/^on/, ''), v);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  append(el, children);
  return el;
}

export function clear(node: Node): void {
  while (node.firstChild) node.removeChild(node.firstChild);
}

let liveRegion: HTMLElement | null = null;

/** Says something to screen readers without moving focus. */
export function announce(message: string): void {
  liveRegion ??= document.getElementById('live');
  if (!liveRegion) return;
  liveRegion.textContent = '';
  // A short delay makes repeated identical messages be read again.
  window.setTimeout(() => liveRegion && (liveRegion.textContent = message), 30);
}

let uid = 0;
export const nextId = (prefix: string): string => `${prefix}-${++uid}`;
