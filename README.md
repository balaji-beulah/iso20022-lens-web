# ISO 20022 Lens: website

The browser version of [ISO 20022 Lens](https://marketplace.visualstudio.com/items?itemName=iso20022-learning.iso20022-lens), a learning aid for ISO 20022 payment messages (pacs, pain and camt).

- **Simulate a payment:** five scenarios (settled, rejected, returned, cancellation, cover payment), played as an animated flow. Each message is shown as XML, and the identifiers that link one message to the next are highlighted.
- **Sample messages:** eleven commented messages. Click any tag to see what it means and where it sits in the message.
- **Build a response:** paste a pacs.008, pain.001 or camt.056 and build the matching reply from its identifiers.

Everything runs in your browser. Nothing you paste is sent to a server. The data is fictional, and the site is for learning only, not for real payments.

This is a learning tool, not affiliated with or endorsed by ISO or SWIFT.

## Build and test

Needs Node.js 22 or later, and Microsoft Edge or Google Chrome for the browser tests.

```sh
npm install
npm run build:web     # writes dist-web/ (the site) and dist-web-deploy/ (server config)
npm run serve:web     # http://127.0.0.1:8080
npm run test:web      # type check, build, then about 200 browser checks
```

The message formats, simulator and sample messages are in `web/vendor/`. They are copies of the code that ISO 20022 Lens (the VS Code extension) uses.

## Hosting

The site is static files. `dist-web/` is what gets published. It includes a `_headers` file that sets the security headers on hosts that read one (Cloudflare Pages, Netlify).

- **GitHub Pages:** `.github/workflows/pages.yml` builds and publishes on every push to `main`.
- **Cloudflare Pages, Netlify, or your own server:** see `web/DEPLOY.md`.

## Licence

MIT. See `LICENSE`.
