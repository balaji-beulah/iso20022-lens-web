import { h } from '../dom';
import { MARKETPLACE_URL } from '../data';
import type { ViewFn } from './types';

export const homeView: ViewFn = host => {
  const card = (href: string, title: string, text: string): HTMLElement =>
    h('a', { class: 'tile', href }, h('span', { class: 'tile-title' }, title), h('span', { class: 'tile-text' }, text));

  host.append(
    h('h1', { tabindex: '-1' }, 'Learn ISO 20022 payment messages'),
    h(
      'p',
      { class: 'lead' },
      'See how one payment becomes a chain of messages. Run a scenario and watch the messages travel between the customer, the banks and back, with the identifiers that tie them together highlighted at every step.'
    ),
    h(
      'div',
      { class: 'tiles' },
      card('#/simulator', 'Simulate a payment', 'Five scenarios: settled, rejected, returned, cancelled and a cover payment. Animated, with a plain-English caption for every step.'),
      card('#/samples', 'Sample messages', 'Eleven commented messages (pacs, pain, camt). Click any tag to see what it means and its path.'),
      card('#/respond', 'Build a response', 'Paste a pacs.008, pain.001 or camt.056 and build the matching reply from its identifiers.')
    ),
    h(
      'section',
      { class: 'panel' },
      h('h2', { class: 'small-heading' }, 'How it works'),
      h(
        'ul',
        { class: 'bullets' },
        h('li', {}, 'Everything runs in your browser. Nothing you choose or paste is sent to a server.'),
        h('li', {}, 'The data is fictional: made-up banks and documentation example IBANs. Not for real payments.'),
        h('li', {}, 'The messages follow current ISO 20022 versions and are checked against the official schemas.')
      )
    ),
    h(
      'p',
      { class: 'field-help' },
      'Prefer to work in your editor? ',
      h('a', { href: MARKETPLACE_URL, rel: 'noopener noreferrer' }, 'ISO 20022 Lens for VS Code'),
      ' has the same simulator, hover help for every tag, and a field-path breadcrumb.'
    )
  );
};
