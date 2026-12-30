![Vantoris — Sign only what you meant](brand/vantoris-x-header.png)

<div align="center">

**[Scan a wallet](https://www.vantoris.xyz/scanner.html) · [Open the app](https://www.vantoris.xyz/app.html) · [API reference](https://www.vantoris.xyz/api.html) · [Extension privacy](https://www.vantoris.xyz/privacy-extension.html)**

</div>

# Vantoris

A site says **“Sign in”**, but your wallet asks you to grant a spending allowance. Vantoris helps you spot that difference before you sign.

| When | Tool | What to check |
| --- | --- | --- |
| Before connecting | Wallet Scanner | Look up a public address or ENS name and review the signals behind its risk rating. |
| Before signing | Intent Match | Compare the action you expected with the request the site sent to your wallet. |
| After a transaction | Watch alerts | Follow activity on addresses you care about through push or Telegram notifications. |

A scan can miss risks. Check the network, recipient, asset and spending limit in your wallet before approving anything.

## Run the web app locally

Tested with **Node.js 24**. The server uses Node built-ins and local modules. Run these commands from the repository root in a POSIX shell.


~~~sh
git clone https://github.com/VantorisXYZ/vantoris.git
cd vantoris
NODE_ENV=production VANTORIS_STAGING_MODE=private-readonly node web/server.mjs
~~~

Open [the local scanner](http://127.0.0.1:8080/scanner.html). In a second terminal, run `curl http://127.0.0.1:8080/healthz`. Expect `{"status":"ok"}`.

The server requires a loopback address and a matching origin. Keep the local defaults. The UI starts without provider credentials. Live scans use external services, and AI and Telegram need separate configuration. Store runtime data outside the checkout with `VANTORIS_DATA_DIR` or keep the ignored default `web/.data/` private.

## Try the scanner API

Use a public address for this read-only request. The hosted endpoint receives the address you submit.

~~~sh
curl 'https://www.vantoris.xyz/api/v1/scan?address=0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045'
~~~

## Inspect the Chrome extension

1. Review the [Manifest V3 permissions](extension/manifest.json). Content scripts run on HTTP and HTTPS pages. The extension connects to hosted Vantoris services.
2. In a separate Chrome 116+ test profile, open `chrome://extensions` and enable **Developer mode**.
3. Choose **Load unpacked** and select the [extension](extension/) folder. Open the toolbar popup or side panel.

## Code guide

| Area | Start here |
| --- | --- |
| HTTP routes and configuration | [Server](web/server.mjs) · [AI access](web/ai-access.mjs) |
| Address analysis | [EVM scanner](web/scanner.mjs) · [TON scanner](web/ton.mjs) |
| Signing requests | [Web demo](web/intent-match.js) · [Extension logic](extension/lib/intent-match.js) |
| Notifications | [Watch service](web/watch.mjs) · [Web Push](web/webpush.mjs) |
| Browser integration | [Background worker](extension/background.js) · [Content scripts](extension/content/) |

## Report a security concern

Email [support@vantoris.xyz](mailto:support@vantoris.xyz) privately with the affected component, version and a redacted example. Keep seed phrases, private keys, tokens and wallet session data out of reports, screenshots and public issues.
