/*! Vantoris Suite — constants and small helpers shared by the service worker, the panel and the
 *  isolated-world content scripts. No network access, no DOM access. */
(function (root) {
  'use strict';
  if (root.VS) return;

  const SCAN_API = 'https://www.vantoris.xyz/api/v1/scan';
  const DEFAULT_AI = 'https://www.vantoris.xyz/api/ai';
  const SITE = 'https://www.vantoris.xyz';

  const DEFAULT_SETTINGS = Object.freeze({
    aiEndpoint: DEFAULT_AI,
    intentMatch: true,            // pause signing requests and ask for intent
    autoScan: true,               // during Intent Match, scan recipient/spender (uses scanner quota)
    phishing: true,               // lookalike-domain warning bar
    phishKnown: [],               // extra legitimate domains to protect (lookalikes of these get flagged)
    phishBlocked: [],             // domains that always get the warning
    phishTrusted: [],             // domains that never get the warning
    badgesExplorers: true,        // address badges on etherscan-family explorers
    badgeSites: [],               // other hostnames the user opted in for badges
  });

  // Etherscan family and other block explorers where address badges are on by default.
  const EXPLORERS = [
    'etherscan.io', 'basescan.org', 'arbiscan.io', 'polygonscan.com', 'bscscan.com', 'lineascan.build',
    'scrollscan.com', 'blastscan.io', 'snowtrace.io', 'snowscan.xyz', 'ftmscan.com', 'gnosisscan.io',
    'celoscan.io', 'moonscan.io', 'era.zksync.network', 'zkevm.polygonscan.com', 'opbnb.bscscan.com',
    'uniscan.xyz', 'sonicscan.org', 'apescan.io', 'abscan.org', 'blockscout.com', 'routescan.io',
    'explorer.zksync.io', 'mantlescan.xyz', 'taikoscan.io', 'berascan.com', 'debank.com', 'revoke.cash',
  ];

  // Scanner API bands: Low 0-24, Medium 25-49, High 50-79, Critical 80-100.
  function bandOf(score) {
    const s = Number(score);
    if (!isFinite(s)) return 'Unknown';
    if (s >= 80) return 'Critical';
    if (s >= 50) return 'High';
    if (s >= 25) return 'Medium';
    return 'Low';
  }
  const BAND_COLORS = { Low: '#24a48d', Medium: '#d4a017', High: '#e07b39', Critical: '#e5484d', Unknown: '#8fa6ab' };

  const isAddress = (s) => /^0x[0-9a-fA-F]{40}$/.test(String(s || '').trim());
  const isEns = (s) => /^([a-z0-9-]+\.)+eth$/i.test(String(s || '').trim());
  const normTarget = (s) => String(s || '').trim().toLowerCase();
  const short = (a) => { a = String(a || ''); return a.length > 14 ? a.slice(0, 6) + '…' + a.slice(-4) : a; };

  function hostIn(host, list) {
    host = String(host || '').toLowerCase().replace(/^www\./, '');
    return (list || []).some((d) => { d = String(d || '').toLowerCase().trim().replace(/^www\./, ''); return d && (host === d || host.endsWith('.' + d)); });
  }
  function cleanDomain(s) {
    s = String(s || '').trim().toLowerCase();
    s = s.replace(/^[a-z]+:\/\//, '').replace(/[\/?#].*$/, '').replace(/:\d+$/, '').replace(/^\*\./, '').replace(/\.$/, '');
    return /^[a-z0-9.-]+\.[a-z0-9-]{2,}$/.test(s) || /^xn--/.test(s) ? s : '';
  }

  root.VS = Object.freeze({ SCAN_API, DEFAULT_AI, SITE, DEFAULT_SETTINGS, EXPLORERS, bandOf, BAND_COLORS,
    isAddress, isEns, normTarget, short, hostIn, cleanDomain });
})(typeof globalThis !== 'undefined' ? globalThis : this);
