// Puts the shared flow view (the same markup, styles and player script the VS Code extension uses) on the page.
//
//  - bodyHtml is produced by src/simulator/flowView.ts, which escapes every value it writes. It is not
//    built from anything the visitor typed, so assigning it with innerHTML is safe here.
//  - The player is a classic script loaded from our own origin (a separate file, so no inline script is
//    needed and the Content-Security-Policy can stay strict). It talks to the page through the same
//    acquireVsCodeApi().postMessage the extension uses; here that goes to the handler passed to mountFlow.

import { renderFlowParts } from '../vendor/simulator/flowView';
import type { SimRun } from '../vendor/simulator/engine';

export type FlowEvent = { type: 'open'; step: number } | { type: 'openAll' } | { type: 'rerun' } | { type: 'pick' };

declare global {
  interface Window {
    acquireVsCodeApi?: () => { postMessage(m: unknown): void };
    __flowCleanup?: (() => void) | null;
  }
}

let handler: ((e: FlowEvent) => void) | null = null;

function playerUrl(): string {
  const url = document.querySelector<HTMLMetaElement>('meta[name="flow-player"]')?.content;
  if (!url) throw new Error('flow-player meta tag is missing');
  return url;
}

export function unmountFlow(host: HTMLElement): void {
  window.__flowCleanup?.();
  handler = null;
  host.textContent = '';
}

/** Renders the run into host and starts the player. Resolves once the player script has run. */
export function mountFlow(host: HTMLElement, run: SimRun, onEvent: (e: FlowEvent) => void): Promise<void> {
  unmountFlow(host);
  handler = onEvent;
  window.acquireVsCodeApi = () => ({
    postMessage: (m: unknown) => {
      const e = m as FlowEvent;
      if (e && typeof e === 'object' && typeof e.type === 'string') handler?.(e);
    }
  });

  const parts = renderFlowParts(run);
  const root = document.createElement('div');
  root.className = 'flow';
  root.innerHTML = parts.bodyHtml;

  const data = document.createElement('script');
  data.type = 'application/json';
  data.id = 'flow-data';
  data.textContent = parts.dataJson;
  root.appendChild(data);

  // The website downloads instead of opening editor tabs.
  const openAll = root.querySelector<HTMLButtonElement>('#openAll');
  if (openAll) {
    openAll.textContent = 'Download all (.zip)';
    openAll.title = 'Download every message of this run as XML files in one zip';
  }
  const diagram = root.querySelector<HTMLElement>('.diagram');
  if (diagram) {
    // The diagram scrolls sideways on narrow screens, so it has to be reachable from the keyboard.
    diagram.tabIndex = 0;
    diagram.setAttribute('role', 'region');
    diagram.setAttribute('aria-label', 'Message flow diagram. Scroll sideways if it does not fit.');
  }
  host.appendChild(root);

  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = playerUrl();
    script.onload = () => {
      script.remove();
      resolve();
    };
    script.onerror = () => {
      script.remove();
      reject(new Error('Could not load the flow player.'));
    };
    document.body.appendChild(script);
  });
}
