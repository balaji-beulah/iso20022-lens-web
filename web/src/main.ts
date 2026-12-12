// Page shell: hash router, theme toggle, focus and title management.

import { announce, clear, h } from './dom';
import { VERSION } from './data';
import { homeView } from './views/home';
import { simulatorView } from './views/simulator';
import { samplesView } from './views/samples';
import { respondView } from './views/respond';
import type { ViewFn, ViewHandle } from './views/types';

interface Route {
  path: string;
  label: string;
  title: string;
  view: ViewFn;
}

const ROUTES: Route[] = [
  { path: '/', label: 'Home', title: 'ISO 20022 Lens', view: homeView },
  { path: '/simulator', label: 'Simulate a payment', title: 'Simulate a payment', view: simulatorView },
  { path: '/samples', label: 'Sample messages', title: 'Sample messages', view: samplesView },
  { path: '/respond', label: 'Build a response', title: 'Build a response', view: respondView }
];

const main = document.getElementById('main') as HTMLElement;
const nav = document.getElementById('nav') as HTMLElement;
let handle: ViewHandle | void;
let first = true;

function parse(): { route: Route; params: URLSearchParams } {
  const raw = location.hash.replace(/^#/, '') || '/';
  const [path, query = ''] = raw.split('?');
  const route = ROUTES.find(r => r.path === path) ?? ROUTES[0];
  return { route, params: new URLSearchParams(query) };
}

function drawNav(active: Route): void {
  clear(nav);
  for (const r of ROUTES) {
    nav.appendChild(h('a', { href: `#${r.path}`, class: 'nav-link', 'aria-current': r === active ? 'page' : null }, r.label));
  }
}

function render(): void {
  const { route, params } = parse();
  handle?.dispose?.();
  clear(main);
  drawNav(route);
  handle = route.view(main, params);
  document.title = route.path === '/' ? 'ISO 20022 Lens: learn payment messages' : `${route.title} · ISO 20022 Lens`;
  if (!first) {
    // Moving to a page by link should read like a page load: start at the top and read the new heading.
    window.scrollTo(0, 0);
    (main.querySelector('h1') as HTMLElement | null)?.focus({ preventScroll: true });
    announce(`${route.title} page`);
  }
  first = false;
}

// --- theme
const THEME_KEY = 'iso20022-theme';
const themeBtn = document.getElementById('theme') as HTMLButtonElement;
function storedTheme(): string | null {
  try {
    return localStorage.getItem(THEME_KEY);
  } catch {
    return null;
  }
}
function applyTheme(t: string | null): void {
  if (t === 'dark' || t === 'light') document.documentElement.setAttribute('data-theme', t);
  else document.documentElement.removeAttribute('data-theme');
  const dark = document.documentElement.getAttribute('data-theme') === 'dark' || (!t && !window.matchMedia('(prefers-color-scheme: light)').matches);
  themeBtn.textContent = dark ? 'Light theme' : 'Dark theme';
  themeBtn.setAttribute('aria-label', dark ? 'Switch to the light theme' : 'Switch to the dark theme');
}
themeBtn.addEventListener('click', () => {
  const dark = document.documentElement.getAttribute('data-theme') === 'dark' || (!storedTheme() && !window.matchMedia('(prefers-color-scheme: light)').matches);
  const next = dark ? 'light' : 'dark';
  try {
    localStorage.setItem(THEME_KEY, next);
  } catch {
    /* storage can be blocked; the choice then lasts for this visit only */
  }
  applyTheme(next);
});
applyTheme(storedTheme());

const versionEl = document.getElementById('version');
if (versionEl) versionEl.textContent = `v${VERSION}`;

window.addEventListener('hashchange', render);
render();
