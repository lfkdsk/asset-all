/* ============================================
   Asset Tracker — App Logic
   ============================================ */

'use strict';

// ─── Constants ────────────────────────────────────────────────────────────────

const STORAGE_KEY = 'asset_tracker_config';

// Theme is a per-device preference, not part of the GitHub config —
// kept in its own key so it survives logout/reauth and is applied
// before any JS runs (see the inline boot script in index.html).
const THEME_KEY = 'asset-tracker-theme';
const THEMES = ['default', 'ink'];

function loadTheme() {
  try {
    const t = localStorage.getItem(THEME_KEY);
    return THEMES.includes(t) ? t : 'default';
  } catch { return 'default'; }
}

function applyTheme(theme) {
  if (!THEMES.includes(theme)) theme = 'default';
  if (theme === 'default') {
    document.documentElement.removeAttribute('data-theme');
  } else {
    document.documentElement.setAttribute('data-theme', theme);
  }
  try { localStorage.setItem(THEME_KEY, theme); } catch {}
  // Re-render so chart.js inline colors pick up the new palette
  // (it reads them at construction, not from CSS vars at runtime).
  if (typeof state !== 'undefined' && state.trendChart) {
    renderAll();
  }
}

// GitHub OAuth — public values; the secret lives in the lfkdsk-auth
// Worker. Frontend kicks off authorize, the Worker exchanges the code,
// and bounces back to assets.lfkdsk.org/#oauth_token=… for us to pick
// up. Hardcoded (no build pipeline / Vite envs here) — these are the
// shared lfkdsk OAuth App credentials.
const OAUTH_CLIENT_ID = 'Ov23liCg29llKxJ7b0jv';
const OAUTH_WORKER_URL = 'https://auth.lfkdsk.org/assets';
// Native (Capacitor) OAuth: the Worker bounces the token back to a custom URL
// scheme instead of a web origin. `assets-mobile` is the project key registered
// in lfkdsk-auth's PROJECT_ORIGINS → `assetall://oauth`; the scheme is declared
// in ios/App/App/Info.plist (CFBundleURLTypes). Keep all three in sync.
const OAUTH_WORKER_BASE = 'https://auth.lfkdsk.org';
const OAUTH_NATIVE_REDIRECT = `${OAUTH_WORKER_BASE}/assets-mobile/callback`;
const OAUTH_STATE_KEY = 'asset_tracker_oauth_state';

const REAL_CURRENCIES = [
  'CNY','USD','EUR','HKD','JPY','GBP','SGD','AUD','CAD','CHF',
  'INR','KRW','BRL','MXN','SEK','NOK','DKK','NZD','ZAR','THB',
  'MYR','IDR','PHP','TRY','PLN','CZK','HUF','RON','ISK','ILS',
];

const CURRENCY_NAMES = {
  CNY: '人民币', USD: '美元', EUR: '欧元', HKD: '港元', JPY: '日元',
  GBP: '英镑', SGD: '新加坡元', AUD: '澳元', CAD: '加元', CHF: '瑞士法郎',
  INR: '印度卢比', KRW: '韩元', BRL: '巴西雷亚尔', MXN: '墨西哥比索',
  SEK: '瑞典克朗', NOK: '挪威克朗', DKK: '丹麦克朗', NZD: '新西兰元',
  ZAR: '南非兰特', THB: '泰铢', MYR: '马来西亚令吉', IDR: '印尼盾',
  PHP: '菲律宾比索', TRY: '土耳其里拉', PLN: '波兰兹罗提', CZK: '捷克克朗',
  HUF: '匈牙利福林', RON: '罗马尼亚列伊', ISK: '冰岛克朗', ILS: '以色列谢克尔',
};

const KNOWN_INSTITUTIONS = [
  // 中国商业银行
  '招商银行', '工商银行', '建设银行', '农业银行', '中国银行', '交通银行',
  '浦发银行', '中信银行', '光大银行', '民生银行', '平安银行', '兴业银行',
  '华夏银行', '广发银行', '北京银行', '上海银行', '宁波银行', '邮储银行',
  // 券商
  '华泰证券', '国泰君安', '中信证券', '海通证券', '招商证券', '广发证券',
  '东方证券', '申万宏源', '国信证券', '平安证券', '长江证券', '中金公司',
  // 国际银行 & 券商
  'Charles Schwab', 'Fidelity', 'Vanguard', 'Interactive Brokers',
  'TD Ameritrade', 'E*TRADE', 'Robinhood', 'Webull',
  'HSBC', 'Citibank', 'JPMorgan Chase', 'Bank of America', 'Wells Fargo',
  'DBS Bank', 'Standard Chartered', 'UBS', 'Credit Suisse',
  // 支付 & 理财
  '支付宝', '微信理财', '余额宝', '理财通', '京东金融', '蚂蚁财富',
];

const CATEGORY_COLORS = {
  '现金': 'var(--cat-cash)',
  '股票': 'var(--cat-stock)',
  '基金': 'var(--cat-fund)',
  '债券': 'var(--cat-bond)',
  '房产': 'var(--cat-property)',
  '其他': 'var(--cat-other)',
};

const CATEGORY_ICONS = {
  '现金': '💵',
  '股票': '📈',
  '基金': '📊',
  '债券': '🏦',
  '房产': '🏠',
  '其他': '💼',
};

// Maps lowercase keyword → domain for Clearbit logo lookup.
const INSTITUTION_DOMAINS = {
  // US Brokerages
  'robinhood':            'robinhood.com',
  'interactive brokers':  'interactivebrokers.com',
  'ibkr':                 'interactivebrokers.com',
  'charles schwab':       'schwab.com',
  'schwab':               'schwab.com',
  'fidelity':             'fidelity.com',
  'vanguard':             'vanguard.com',
  'td ameritrade':        'tdameritrade.com',
  'e*trade':              'etrade.com',
  'etrade':               'etrade.com',
  'webull':               'webull.com',
  // US Banks
  'jpmorgan':             'jpmorganchase.com',
  'chase':                'chase.com',
  'bank of america':      'bankofamerica.com',
  'wells fargo':          'wellsfargo.com',
  'citibank':             'citibank.com',
  'citi':                 'citi.com',
  'hsbc':                 'hsbc.com',
  'dbs bank':             'dbs.com',
  'standard chartered':   'sc.com',
  'ubs':                  'ubs.com',
  'credit suisse':        'credit-suisse.com',
  // Chinese Banks
  '招商银行':             'cmbchina.com',
  '工商银行':             'icbc.com.cn',
  '建设银行':             'ccb.com',
  '农业银行':             'abchina.com',
  '中国银行':             'boc.cn',
  '交通银行':             'bankcomm.com',
  '浦发银行':             'spdb.com.cn',
  '中信银行':             'citicbank.com',
  '光大银行':             'cebbank.com',
  '民生银行':             'cmbc.com.cn',
  '平安银行':             'bank.pingan.com',
  '兴业银行':             'cib.com.cn',
  '华夏银行':             'hxb.com.cn',
  '广发银行':             'cgbchina.com.cn',
  '北京银行':             'bankofbeijing.com.cn',
  '上海银行':             'bosc.cn',
  '宁波银行':             'nbcb.com.cn',
  '邮储银行':             'psbc.com',
  // Chinese Brokerages
  '华泰证券':             'htsc.com.cn',
  '国泰君安':             'gtja.com',
  '中信证券':             'cs.ecitic.com',
  '招商证券':             'csc108.com',
  '广发证券':             'gf.com.cn',
  '海通证券':             'htsec.com',
  // Payment / Wealth
  '支付宝':              'alipay.com',
  '微信':                'weixin.qq.com',
  '京东金融':            'jd.com',
  '蚂蚁财富':            'antgroup.com',
};

function getInstitutionDomain(name) {
  if (!name) return null;
  const lower = name.toLowerCase();
  for (const [key, domain] of Object.entries(INSTITUTION_DOMAINS)) {
    if (lower.includes(key.toLowerCase())) return domain;
  }
  return null;
}

// Inline brand marks for institutions where icon.horse returns a
// padded / low-res favicon and the logo ends up swimming in whitespace.
// Single-path SVGs from simple-icons (CC0); fill the brand color in
// directly so the asset row needs no extra recoloring CSS.
// Keyed by domain so it slots in next to the icon.horse pipeline.
const INSTITUTION_LOGOS = {
  'alipay.com': {
    tileBg: '#fff',
    svg: '<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path fill="#1677FF" d="M19.695 15.07c3.426 1.158 4.203 1.22 4.203 1.22V3.846c0-2.124-1.705-3.845-3.81-3.845H3.914C1.808.001.102 1.722.102 3.846v16.31c0 2.123 1.706 3.845 3.813 3.845h16.173c2.105 0 3.81-1.722 3.81-3.845v-.157s-6.19-2.602-9.315-4.119c-2.096 2.602-4.8 4.181-7.607 4.181-4.75 0-6.361-4.19-4.112-6.949.49-.602 1.324-1.175 2.617-1.497 2.025-.502 5.247.313 8.266 1.317a16.796 16.796 0 0 0 1.341-3.302H5.781v-.952h4.799V6.975H4.77v-.953h5.81V3.591s0-.409.411-.409h2.347v2.84h5.744v.951h-5.744v1.704h4.69a19.453 19.453 0 0 1-1.986 5.06c1.424.52 2.702 1.011 3.654 1.333m-13.81-2.032c-.596.06-1.71.325-2.321.869-1.83 1.608-.735 4.55 2.968 4.55 2.151 0 4.301-1.388 5.99-3.61-2.403-1.182-4.438-2.028-6.637-1.809"/></svg>',
  },
};

// ─── State ────────────────────────────────────────────────────────────────────

const state = {
  config: null,           // { token, owner, repo, branch, baseCurrency }
  exchangeRates: null,    // { base, date, rates: {} }
  snapshotMeta: [],       // array of { name, sha, date, downloadUrl }
  snapshotIndex: [],      // lightweight manifest: [{date, totalInBase, baseCurrency, filename}]
  snapshotData: [],       // only the latest full snapshot (for items)
  currentItems: [],       // current working items (editable)
  savedItems: [],         // items from the latest saved snapshot
  isDirty: false,
  trendChart: null,
  chartRange: '1M',
  viewingSnapshot: null, // { date, items, customUnits } when viewing a historical snapshot
  masked: false,         // hide all asset numbers
  customUnits: [],       // user-defined units, e.g. [{code, name, unitPrice, priceCurrency}]
  customUnitsSha: null,  // GitHub blob sha for config/custom-units.json
};

// ─── Utilities ────────────────────────────────────────────────────────────────

function uuid() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = Math.random() * 16 | 0;
    return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
  });
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

function formatAmount(amount, currency) {
  if (state.masked) return '****';
  const fmt = new Intl.NumberFormat('zh-CN', {
    style: 'currency',
    currency,
    minimumFractionDigits: currency === 'JPY' || currency === 'KRW' || currency === 'IDR' ? 0 : 2,
    maximumFractionDigits: currency === 'JPY' || currency === 'KRW' || currency === 'IDR' ? 0 : 2,
  });
  try { return fmt.format(amount); } catch { return `${currency} ${amount.toFixed(2)}`; }
}

// Look up a custom unit definition by code from the given list (or current state).
function findCustomUnit(code, units) {
  const list = units || state.customUnits;
  if (!code || !list) return null;
  return list.find(u => u.code === code) || null;
}

function isCustomUnitCode(code, units) {
  return !!findCustomUnit(code, units);
}

// Re-express a snapshot-time amount (originally denominated in
// `snapBase`) in `targetBase` using current rates. Used when the user
// is viewing a historical snapshot under a base that differs from the
// one the snapshot was written in — the snapshot's per-item
// `valueInBase` is in `snapBase`, not the live base.
function convertSnapshotAmount(rawAmount, snapBase, targetBase, exchangeRates) {
  if (!exchangeRates || !snapBase || snapBase === targetBase) return rawAmount;
  if (snapBase === exchangeRates.base) {
    return rawAmount * (exchangeRates.rates[targetBase] || 1);
  }
  const inExBase = rawAmount / (exchangeRates.rates[snapBase] || 1);
  return inExBase * (exchangeRates.rates[targetBase] || 1);
}

// Convert `amount` (in `currency`, which may be a custom unit) to `baseCurrency`.
// Returns NaN-safe number; returns `amount` unchanged when rates are missing.
function convertToBase(amount, currency, baseCurrency, exchangeRates, customUnits) {
  if (amount == null || isNaN(amount)) return 0;
  const unit = findCustomUnit(currency, customUnits);
  if (unit) {
    const inPriceCurrency = amount * (unit.unitPrice || 0);
    return convertToBase(inPriceCurrency, unit.priceCurrency, baseCurrency, exchangeRates, customUnits);
  }
  if (currency === baseCurrency) return amount;
  if (!exchangeRates || !exchangeRates.rates) return amount;
  // Same logic as fxApi.convert: rates are relative to exchangeRates.base
  const exBase = exchangeRates.base;
  if (currency === exBase) return amount * (exchangeRates.rates[baseCurrency] || 1);
  if (baseCurrency === exBase) return amount / (exchangeRates.rates[currency] || 1);
  const toExBase = amount / (exchangeRates.rates[currency] || 1);
  return toExBase * (exchangeRates.rates[baseCurrency] || 1);
}

// Format an amount labeled by its currency code. For custom units, render
// "1,000 期权" rather than relying on Intl currency formatting.
function formatAssetAmount(amount, currency, customUnits) {
  if (state.masked) return '****';
  const unit = findCustomUnit(currency, customUnits);
  if (unit) {
    const num = Number(amount).toLocaleString('zh-CN', { maximumFractionDigits: 4 });
    return `${num} ${unit.name || unit.code}`;
  }
  return formatAmount(amount, currency);
}

function formatAmountCompact(amount, currency) {
  if (state.masked) return '****';
  const abs = Math.abs(amount);
  let val = amount;
  let suffix = '';
  if (abs >= 1e8) { val = amount / 1e8; suffix = '亿'; }
  else if (abs >= 1e4) { val = amount / 1e4; suffix = '万'; }
  const decimals = suffix ? 2 : 0;
  const num = val.toLocaleString('zh-CN', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  return `${num}${suffix}`;
}

function showToast(msg, duration = 2500) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(el._timer);
  el._timer = setTimeout(() => el.classList.add('hidden'), duration);
}

function setLoading(show) {
  document.getElementById('dashboard-loading').classList.toggle('hidden', !show);
  document.getElementById('dashboard-content').classList.toggle('hidden', show);
}

// ─── Native bridge (Capacitor) ────────────────────────────────────────────────
// On the web these are all no-ops: window.Capacitor is undefined, so
// isNativePlatform() is false and every path below behaves exactly as before.
// Inside the iOS shell the same calls light up the native bridge.

function isNativePlatform() {
  return !!(window.Capacitor
    && typeof window.Capacitor.isNativePlatform === 'function'
    && window.Capacitor.isNativePlatform());
}

function capPlugin(name) {
  return (window.Capacitor && window.Capacitor.Plugins) ? window.Capacitor.Plugins[name] : null;
}

// GitHub token lives in the iOS Keychain on native (not WebView localStorage).
// Hydrated once at boot into _secureToken so the synchronous config code below
// can stay synchronous.
const SECURE_TOKEN_KEY = 'github_token';
let _secureToken = null;

async function hydrateSecureToken() {
  if (!isNativePlatform()) return;
  const ss = capPlugin('SecureStoragePlugin');
  if (!ss) return;
  try {
    const res = await ss.get({ key: SECURE_TOKEN_KEY });
    _secureToken = (res && res.value) || null;
  } catch { _secureToken = null; } // get() rejects when the key is absent
}

async function persistSecureToken(token) {
  const ss = capPlugin('SecureStoragePlugin');
  if (!ss) return;
  try {
    if (token) await ss.set({ key: SECURE_TOKEN_KEY, value: token });
    else await ss.remove({ key: SECURE_TOKEN_KEY });
  } catch (e) { console.warn('Keychain write failed:', e && e.message); }
}

// ─── Config / LocalStorage ────────────────────────────────────────────────────

function loadConfig() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const cfg = JSON.parse(raw);
    // On native the token is kept in the Keychain, not the localStorage blob.
    if (isNativePlatform() && _secureToken) cfg.token = _secureToken;
    return cfg;
  } catch { return null; }
}

function saveConfig(cfg) {
  if (isNativePlatform()) {
    // Keep the token out of the localStorage mirror; the Keychain holds it.
    const { token, ...rest } = cfg || {};
    localStorage.setItem(STORAGE_KEY, JSON.stringify(rest));
    _secureToken = token || null;
    persistSecureToken(token); // fire-and-forget; UI doesn't block on Keychain
  } else {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
  }
  state.config = cfg;
}

// ─── OAuth ────────────────────────────────────────────────────────────────────

// Random state for CSRF — GitHub round-trips this back via the Worker;
// we re-check it before trusting the returned token.
function genOAuthState() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  let s = '';
  for (let i = 0; i < 32; i++) s += Math.floor(Math.random() * 16).toString(16);
  return s;
}

// Kick off GitHub OAuth. `repo` scope so the user can pick a private repo.
// Web: full-page redirect to GitHub authorize. Native (Capacitor): open the
// consent page in a system browser and catch the returned token via the
// custom-scheme appUrlOpen listener (see setupNativeOAuth / init).
async function startOAuthFlow() {
  const state = genOAuthState();
  sessionStorage.setItem(OAUTH_STATE_KEY, state);
  const native = isNativePlatform();
  const params = new URLSearchParams({
    client_id: OAUTH_CLIENT_ID,
    redirect_uri: native ? OAUTH_NATIVE_REDIRECT : `${OAUTH_WORKER_URL}/callback`,
    scope: 'repo',
    state,
  });
  const authorizeUrl = `https://github.com/login/oauth/authorize?${params.toString()}`;
  if (native) {
    await capPlugin('Browser').open({ url: authorizeUrl });
  } else {
    window.location.href = authorizeUrl;
  }
}

// On boot, if the URL fragment looks like an OAuth callback
// (#oauth_token=… or #oauth_error=…), validate state and return the
// result. Always clears the fragment so a refresh doesn't replay.
// Returns null when it's not a callback.
// Validate a callback fragment (the part after `#`) and turn it into a
// { token, error } result. Shared by the web boot path (consumeOAuthCallback)
// and the native appUrlOpen path (setupNativeOAuth). State is re-checked
// against the value stashed in sessionStorage by startOAuthFlow.
function parseOAuthCallbackFragment(fragment) {
  const params = new URLSearchParams(fragment);
  const token = params.get('oauth_token');
  const errorParam = params.get('oauth_error');
  const stateParam = params.get('state');
  if (!token && !errorParam) return null;

  const expected = sessionStorage.getItem(OAUTH_STATE_KEY);
  sessionStorage.removeItem(OAUTH_STATE_KEY);
  if (!expected || !stateParam || expected !== stateParam) {
    return { token: null, error: 'OAuth state 校验失败，请重新登录。' };
  }
  if (errorParam) return { token: null, error: errorParam };
  return { token, error: null };
}

function consumeOAuthCallback() {
  const hash = window.location.hash;
  if (!hash || hash.length < 2) return null;
  // Hash routers use `#/...`; we only care about query-shaped fragments.
  if (hash.startsWith('#/')) return null;
  if (!hash.includes('oauth_token') && !hash.includes('oauth_error')) return null;

  history.replaceState(null, '', window.location.pathname + window.location.search);
  return parseOAuthCallbackFragment(hash.slice(1));
}

async function fetchAuthenticatedUser(token) {
  const res = await fetch('https://api.github.com/user', {
    headers: {
      'Authorization': `Bearer ${token}`,
      'Accept': 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
    },
  });
  if (!res.ok) throw new Error(`Token 验证失败 (${res.status})`);
  return res.json();
}

// Ephemeral state for the two-phase setup screen — token + login
// captured during phase 1, consumed when phase 2 saves the full config.
const setupState = {
  token: null,
  user: null, // { login, avatar_url }
};

// ─── GitHub API ───────────────────────────────────────────────────────────────

const githubApi = {
  headers(token) {
    return {
      'Authorization': `Bearer ${token}`,
      'Accept': 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
    };
  },

  baseUrl(cfg) {
    return `https://api.github.com/repos/${cfg.owner}/${cfg.repo}`;
  },

  async listSnapshots(cfg) {
    const url = `${this.baseUrl(cfg)}/contents/snapshots`;
    const res = await fetch(url, { headers: this.headers(cfg.token) });
    if (res.status === 404) return [];  // directory doesn't exist yet
    if (!res.ok) throw new Error(`GitHub API error: ${res.status}`);
    const data = await res.json();
    if (!Array.isArray(data)) return [];
    return data
      .filter(f => /^\d{4}-\d{2}-\d{2}_/.test(f.name))
      .map(f => ({
        name: f.name,
        sha: f.sha,
        downloadUrl: f.download_url,
        date: f.name.slice(0, 10),
      }))
      .sort((a, b) => a.date.localeCompare(b.date));
  },

  async fetchSnapshot(cfg, filename) {
    const url = `${this.baseUrl(cfg)}/contents/snapshots/${filename}`;
    const res = await fetch(url, { headers: this.headers(cfg.token) });
    if (!res.ok) throw new Error(`Failed to fetch snapshot: ${res.status}`);
    const data = await res.json();
    return JSON.parse(decodeURIComponent(escape(atob(data.content.replace(/\s/g, '')))));
  },

  async saveSnapshot(cfg, snapshotJson) {
    const date = snapshotJson.snapshotDate;
    const filename = `${date}_${snapshotJson.id}.json`;
    const path = `snapshots/${filename}`;
    const content = btoa(unescape(encodeURIComponent(JSON.stringify(snapshotJson, null, 2))));
    const url = `${this.baseUrl(cfg)}/contents/${path}`;
    const body = {
      message: `snapshot: ${date}`,
      content,
      branch: cfg.branch || 'main',
    };
    const res = await fetch(url, {
      method: 'PUT',
      headers: { ...this.headers(cfg.token), 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.message || `GitHub API error: ${res.status}`);
    }
    return res.json();
  },

  async fetchIndex(cfg) {
    const url = `${this.baseUrl(cfg)}/contents/snapshots/index.json`;
    const res = await fetch(url, { headers: this.headers(cfg.token) });
    if (res.status === 404) return [];
    if (!res.ok) return [];
    const data = await res.json();
    try {
      const json = JSON.parse(decodeURIComponent(escape(atob(data.content.replace(/\s/g, '')))));
      return Array.isArray(json) ? json : [];
    } catch { return []; }
  },

  // Manages its own sha lookup + one retry on conflict, so callers can't
  // silently drop the index update by passing a stale/null sha.
  async saveIndex(cfg, indexData) {
    const url = `${this.baseUrl(cfg)}/contents/snapshots/index.json`;
    const content = btoa(unescape(encodeURIComponent(JSON.stringify(indexData, null, 2))));
    const branch = cfg.branch || 'main';

    const fetchSha = async () => {
      const res = await fetch(url, { headers: this.headers(cfg.token) });
      if (res.status === 404) return null;       // file doesn't exist yet
      if (!res.ok) throw new Error(`Failed to read index.json sha: ${res.status}`);
      const data = await res.json();
      return data.sha || null;
    };

    const put = async (sha) => {
      const body = { message: 'chore: update snapshot index', content, branch };
      if (sha) body.sha = sha;
      return fetch(url, {
        method: 'PUT',
        headers: { ...this.headers(cfg.token), 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
    };

    let res = await put(await fetchSha());
    // 409/422 typically means sha mismatch — refresh and retry once.
    if (res.status === 409 || res.status === 422) {
      res = await put(await fetchSha());
    }
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.message || `Failed to update index.json: ${res.status}`);
    }
    return res.json();
  },

  async getFileMeta(cfg, path) {
    const url = `${this.baseUrl(cfg)}/contents/${path}`;
    const res = await fetch(url, { headers: this.headers(cfg.token) });
    if (!res.ok) return null;
    return res.json();
  },

  async deleteFile(cfg, path, sha, message) {
    const url = `${this.baseUrl(cfg)}/contents/${path}`;
    const res = await fetch(url, {
      method: 'DELETE',
      headers: { ...this.headers(cfg.token), 'Content-Type': 'application/json' },
      body: JSON.stringify({ message, sha, branch: cfg.branch || 'main' }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.message || `Delete failed: ${res.status}`);
    }
  },

  async moveToTrash(cfg, filename, content, sha) {
    // 1. Create file in trash/ folder
    const trashPath = `snapshots/trash/${filename}`;
    const trashUrl = `${this.baseUrl(cfg)}/contents/${trashPath}`;
    const putRes = await fetch(trashUrl, {
      method: 'PUT',
      headers: { ...this.headers(cfg.token), 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: `trash: ${filename}`,
        content,
        branch: cfg.branch || 'main',
      }),
    });
    if (!putRes.ok) {
      const err = await putRes.json().catch(() => ({}));
      throw new Error(err.message || `Move to trash failed: ${putRes.status}`);
    }
    // 2. Delete original
    await this.deleteFile(cfg, `snapshots/${filename}`, sha, `remove: ${filename}`);
  },

  async updateFile(cfg, path, content, sha, message) {
    const url = `${this.baseUrl(cfg)}/contents/${path}`;
    const body = {
      message,
      content: btoa(unescape(encodeURIComponent(content))),
      sha,
      branch: cfg.branch || 'main',
    };
    const res = await fetch(url, {
      method: 'PUT',
      headers: { ...this.headers(cfg.token), 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.message || `Update failed: ${res.status}`);
    }
    return res.json();
  },

  async fetchCustomUnits(cfg) {
    const url = `${this.baseUrl(cfg)}/contents/config/custom-units.json`;
    const res = await fetch(url, { headers: this.headers(cfg.token) });
    if (res.status === 404) return { units: [], sha: null };
    if (!res.ok) return { units: [], sha: null };
    const data = await res.json();
    try {
      const json = JSON.parse(decodeURIComponent(escape(atob(data.content.replace(/\s/g, '')))));
      return { units: Array.isArray(json) ? json : [], sha: data.sha || null };
    } catch { return { units: [], sha: data.sha || null }; }
  },

  async saveCustomUnits(cfg, units, existingSha) {
    const url = `${this.baseUrl(cfg)}/contents/config/custom-units.json`;
    const content = btoa(unescape(encodeURIComponent(JSON.stringify(units, null, 2))));
    const body = {
      message: 'chore: update custom units',
      content,
      branch: cfg.branch || 'main',
    };
    if (existingSha) body.sha = existingSha;
    const res = await fetch(url, {
      method: 'PUT',
      headers: { ...this.headers(cfg.token), 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.message || `Save failed: ${res.status}`);
    }
    const data = await res.json();
    return data.content?.sha || null;
  },

  async testConnection(cfg) {
    const url = `${this.baseUrl(cfg)}`;
    const res = await fetch(url, { headers: this.headers(cfg.token) });
    if (!res.ok) throw new Error(`无法连接仓库 (${res.status})`);
    return res.json();
  },
};

// ─── Exchange Rate API ────────────────────────────────────────────────────────

const fxApi = {
  async fetchRates(baseCurrency, date) {
    const endpoint = date ? date : 'latest';
    const url = `https://api.frankfurter.dev/v1/${endpoint}?base=${baseCurrency}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error('Failed to fetch exchange rates');
    const data = await res.json();
    // Add base currency itself with rate 1
    data.rates[baseCurrency] = 1;
    return data;
  },

  convert(amount, fromCurrency, toCurrency, rates) {
    if (fromCurrency === toCurrency) return amount;
    // rates are relative to base
    const base = rates.base;
    if (fromCurrency === base) return amount * (rates.rates[toCurrency] || 1);
    if (toCurrency === base) return amount / (rates.rates[fromCurrency] || 1);
    // cross rate
    const toBase = amount / (rates.rates[fromCurrency] || 1);
    return toBase * (rates.rates[toCurrency] || 1);
  },

  getRate(fromCurrency, toBase, rates) {
    if (fromCurrency === rates.base) return 1;
    return rates.rates[fromCurrency] ? (1 / rates.rates[fromCurrency]) : 1;
  },
};

// ─── Local Cache ──────────────────────────────────────────────────────────────

const CACHE_KEY = 'asset_tracker_cache';

function saveLocalCache(items, snapshotIndex, baseCurrency, customUnits) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({
      items,
      snapshotIndex,
      baseCurrency,
      customUnits: customUnits || state.customUnits || [],
      cachedAt: new Date().toISOString(),
    }));
  } catch (_) { /* storage full or unavailable — ignore */ }
}

function loadLocalCache() {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

// ─── Snapshot Builder ─────────────────────────────────────────────────────────

function buildSnapshot(items, baseCurrency, exchangeRates, customUnits) {
  const units = customUnits || state.customUnits || [];
  const processedItems = items.map(item => priceForDisplay(item, baseCurrency, exchangeRates, units));

  const totalInBase = processedItems.reduce((sum, i) => sum + i.valueInBase, 0);

  // Embed only the custom unit definitions actually referenced — keeps
  // historical snapshots accurate even if unit prices are edited later.
  const usedCodes = new Set(items.flatMap(i => [i.currency, ...(i.children || []).map(c => c.currency)]));
  const referencedUnits = units.filter(u => usedCodes.has(u.code))
    .map(u => ({ code: u.code, name: u.name, unitPrice: u.unitPrice, priceCurrency: u.priceCurrency }));

  return {
    version: 1,
    id: uuid(),
    snapshotDate: today(),
    createdAt: new Date().toISOString(),
    baseCurrency,
    items: processedItems,
    customUnits: referencedUnits,
    totalInBase,
  };
}

// ─── Rendering ────────────────────────────────────────────────────────────────

function renderTotalCard() {
  const { currentItems, exchangeRates, config, viewingSnapshot } = state;
  if (!config) return;

  const base = config.baseCurrency;
  const isHistorical = !!viewingSnapshot;
  let total = 0;

  if (isHistorical) {
    const snapBase = viewingSnapshot.baseCurrency;
    const rawTotal = viewingSnapshot.items.reduce((sum, i) => sum + (i.valueInBase ?? i.amount), 0);
    total = convertSnapshotAmount(rawTotal, snapBase, base, exchangeRates);
  } else if (exchangeRates) {
    total = currentItems.reduce((sum, item) => {
      return sum + convertToBase(item.amount, item.currency, base, exchangeRates, state.customUnits);
    }, 0);
  }

  document.getElementById('total-amount').textContent = formatAmountCompact(total, base);
  document.getElementById('total-currency-badge').textContent = base;

  // USD auxiliary display (when base ≠ USD)
  const usdEl = document.getElementById('total-usd');
  if (usdEl) {
    if (exchangeRates && base !== 'USD' && total > 0) {
      const usdRate = exchangeRates.rates['USD'];
      if (usdRate) {
        const totalUsd = base === exchangeRates.base
          ? total * usdRate
          : total / (exchangeRates.rates[base] || 1) * usdRate;
        usdEl.textContent = state.masked ? '≈ ****' : `≈ ${formatAmount(totalUsd, 'USD')}`;
      } else {
        usdEl.textContent = '';
      }
    } else {
      usdEl.textContent = '';
    }
  }

  // Change vs previous snapshot
  const changeEl = document.getElementById('total-change');
  if (isHistorical) {
    // Show snapshot date instead of diff
    changeEl.textContent = `快照：${viewingSnapshot.date}`;
    changeEl.className = 'total-change';
  } else if (state.snapshotIndex.length >= 2) {
    const prev = state.snapshotIndex[state.snapshotIndex.length - 2];
    let prevTotal = prev.totalInBase || 0;
    if (exchangeRates && prev.baseCurrency && prev.baseCurrency !== base) {
      if (prev.baseCurrency === exchangeRates.base) {
        prevTotal = prev.totalInBase * (exchangeRates.rates[base] || 1);
      } else {
        const toExBase = prev.totalInBase / (exchangeRates.rates[prev.baseCurrency] || 1);
        prevTotal = toExBase * (exchangeRates.rates[base] || 1);
      }
    }
    const diff = total - prevTotal;
    const pct = prevTotal > 0 ? ((diff / prevTotal) * 100).toFixed(2) : 0;
    const sign = diff >= 0 ? '+' : '';
    changeEl.textContent = state.masked ? '****' : `${sign}${formatAmountCompact(diff, base)} (${sign}${pct}%)`;
    changeEl.className = `total-change ${diff >= 0 ? 'positive' : 'negative'}`;
  } else {
    changeEl.textContent = '';
  }

  const dateEl = document.getElementById('total-date');
  const fxTooltip = document.getElementById('fx-tooltip');
  if (isHistorical) {
    dateEl.textContent = `快照日期：${viewingSnapshot.date}`;
    fxTooltip.classList.add('hidden');
    fxTooltip.innerHTML = '';
  } else {
    dateEl.textContent = exchangeRates ? `汇率更新：${exchangeRates.date}` : '';
    // Build FX tooltip content: show rates for currencies held by user
    if (exchangeRates) {
      const heldCurrencies = [...new Set(currentItems.flatMap(i => [i.currency, ...(i.children || []).map(c => c.currency)]))].filter(c => c !== base).sort();
      if (heldCurrencies.length > 0) {
        fxTooltip.innerHTML = heldCurrencies.map(c => {
          const unit = findCustomUnit(c);
          if (unit) {
            const oneUnit = convertToBase(1, c, base, exchangeRates, state.customUnits);
            return `<div>1 ${unit.name || c} = ${oneUnit.toFixed(4)} ${base}</div>`;
          }
          const rate = 1 / (exchangeRates.rates[c] || 1);
          return `<div>1 ${c} = ${rate.toFixed(4)} ${base}</div>`;
        }).join('');
      } else {
        fxTooltip.innerHTML = '';
        fxTooltip.classList.add('hidden');
      }
    }
  }
}

function renderAssetList() {
  const { currentItems, exchangeRates, config, viewingSnapshot } = state;
  const listEl = document.getElementById('asset-list');
  const emptyEl = document.getElementById('asset-list-empty');

  // Determine which items to show
  const isHistorical = !!viewingSnapshot;
  const items = isHistorical ? viewingSnapshot.items : currentItems;
  const base = isHistorical
    ? (config ? config.baseCurrency : viewingSnapshot.baseCurrency)
    : (config ? config.baseCurrency : 'CNY');

  if (items.length === 0) {
    listEl.innerHTML = '';
    emptyEl.classList.remove('hidden');
    return;
  }
  emptyEl.classList.add('hidden');

  const expanded = new Set(Array.from(listEl.querySelectorAll('details[open]'), el => el.dataset.parent));
  function assetRow(item, parent) {
    const category = item.category || '其他';
    const color = CATEGORY_COLORS[category] || CATEGORY_COLORS['其他'];
    const domain = getInstitutionDomain(item.assetName);
    const logoOverride = domain ? INSTITUTION_LOGOS[domain] : null;
    // First grapheme of the name, uppercased — used both as the
    // fallback tile glyph and as a visual handoff if icon.horse fails.
    const trimmed = (item.assetName || '').trim();
    const initial = escHtml((trimmed ? Array.from(trimmed)[0] : '?').toUpperCase());
    let iconHtml;
    if (logoOverride) {
      const tileBg = logoOverride.tileBg || '#fff';
      iconHtml = `<div class="asset-icon has-logo" style="background:${tileBg};">${logoOverride.svg}</div>`;
    } else if (domain) {
      iconHtml = `<div class="asset-icon has-logo">
           <img class="asset-logo" src="https://icon.horse/icon/${domain}" alt=""
                data-fallback-color="${color}" data-fallback-initial="${initial}">
         </div>`;
    } else {
      iconHtml = `<div class="asset-icon is-fallback" style="background:${color};">${initial}</div>`;
    }

    // Pick the right custom unit table: snapshots embed their own.
    const unitTable = isHistorical
      ? (viewingSnapshot.customUnits || [])
      : state.customUnits;

    let valueInBase;
    if (isHistorical) {
      // The snapshot's per-item valueInBase is denominated in the
      // snapshot's own base, not necessarily the user's current base.
      const raw = item.valueInBase ?? item.amount;
      valueInBase = convertSnapshotAmount(raw, viewingSnapshot.baseCurrency, base, exchangeRates);
    } else {
      valueInBase = convertToBase(item.amount, item.currency, base, exchangeRates, unitTable);
    }
    const showOrig = item.currency !== base;
    return `
      <div class="asset-item ${isHistorical ? 'asset-item-readonly' : ''}" data-id="${escHtml(item.assetId)}" data-parent="${escHtml(parent?.assetId || '')}">
        ${iconHtml}
        <div class="asset-info">
          <div class="asset-name">${escHtml(item.assetName)}</div>
          <div class="asset-meta">${escHtml(category)}${item.notes ? ' · ' + escHtml(item.notes) : ''}</div>
        </div>
        <div class="asset-amounts">
          <div class="asset-value-base">${formatAmount(valueInBase, base)}</div>
          ${showOrig ? `<div class="asset-value-orig">${formatAssetAmount(item.amount, item.currency, unitTable)}</div>` : ''}
        </div>
      </div>`;
  }
  listEl.innerHTML = items.map(item => {
    const row = assetRow(item);
    if (!item.children?.length) return row;
    const mode = item.totalMode === 'auto' ? '自动汇总' : '手动总额';
    return row + `<details class="asset-children" data-parent="${escHtml(item.assetId)}" ${expanded.has(item.assetId) ? 'open' : ''}>
      <summary>${item.children.length} 个子项 · ${mode}</summary>
      ${item.children.map(child => assetRow(child, item)).join('')}
    </details>`;
  }).join('');

  // Swap to the lettered fallback tile if icon.horse 404s or is blocked.
  // Catches cached failures too — those fire before any listener bound
  // purely on `error` would see them.
  listEl.querySelectorAll('.asset-icon.has-logo .asset-logo').forEach(img => {
    const swap = () => {
      const tile = img.parentElement;
      if (!tile) return;
      tile.classList.remove('has-logo');
      tile.classList.add('is-fallback');
      tile.style.background = img.dataset.fallbackColor;
      tile.textContent = img.dataset.fallbackInitial;
    };
    img.addEventListener('error', swap);
    if (img.complete && img.naturalWidth === 0) swap();
  });

  // Only bind click-to-edit for current items, not historical view
  if (!isHistorical) {
    listEl.querySelectorAll('.asset-item').forEach(el => {
      el.addEventListener('click', () => openEditModal(el.dataset.parent || el.dataset.id, el.dataset.parent ? el.dataset.id : null));
    });
  }
}

async function loadSnapshotView(entry) {
  if (!state.config) return;
  const banner = document.getElementById('snapshot-view-banner');
  const dateEl = document.getElementById('snapshot-view-date');

  dateEl.textContent = `加载 ${entry.date}...`;
  banner.classList.remove('hidden');

  try {
    const snapshot = await githubApi.fetchSnapshot(state.config, entry.filename);
    state.viewingSnapshot = {
      date: entry.date,
      items: snapshot.items,
      baseCurrency: snapshot.baseCurrency,
      customUnits: snapshot.customUnits || [],
    };
    dateEl.textContent = `查看快照：${entry.date}`;
    renderTotalCard();
    renderAssetList();
  } catch (err) {
    showToast(`加载失败：${err.message}`, 3000);
    banner.classList.add('hidden');
  }
}

function exitSnapshotView() {
  state.viewingSnapshot = null;
  document.getElementById('snapshot-view-banner').classList.add('hidden');
  renderTotalCard();
  renderAssetList();
}

function getRangeCutoff(range) {
  const now = new Date();
  switch (range) {
    case '1M': return new Date(now.getFullYear(), now.getMonth() - 1, now.getDate()).toISOString().slice(0, 10);
    case '3M': return new Date(now.getFullYear(), now.getMonth() - 3, now.getDate()).toISOString().slice(0, 10);
    case '6M': return new Date(now.getFullYear(), now.getMonth() - 6, now.getDate()).toISOString().slice(0, 10);
    case '1Y': return new Date(now.getFullYear() - 1, now.getMonth(), now.getDate()).toISOString().slice(0, 10);
    case '3Y': return new Date(now.getFullYear() - 3, now.getMonth(), now.getDate()).toISOString().slice(0, 10);
    default: return null;
  }
}

function renderTrendChart() {
  const { snapshotIndex, exchangeRates, config, chartRange } = state;
  const base = config ? config.baseCurrency : 'CNY';

  const noDataEl = document.getElementById('chart-no-data');
  const periodChangeEl = document.getElementById('chart-period-change');

  if (snapshotIndex.length < 1) {
    noDataEl.classList.remove('hidden');
    periodChangeEl.classList.add('hidden');
    return;
  }
  noDataEl.classList.add('hidden');

  // Filter by range
  const cutoff = getRangeCutoff(chartRange);
  const filtered = cutoff
    ? snapshotIndex.filter(e => e.date >= cutoff)
    : snapshotIndex;
  const data = filtered.length > 0 ? filtered : snapshotIndex;

  // Convert totals to current base currency
  const convertTotal = entry =>
    convertSnapshotAmount(entry.totalInBase, entry.baseCurrency, base, exchangeRates);

  const labels = [];
  const values = [];
  const firstYear = data[0].date.slice(0, 4);
  const multiYear = data.some(e => e.date.slice(0, 4) !== firstYear);

  for (const entry of data) {
    labels.push(multiYear ? entry.date.slice(2) : entry.date.slice(5));
    values.push(convertTotal(entry));
  }

  // Period change display — compare first and last snapshots in range (converted to current base)
  if (data.length >= 2) {
    const firstVal = convertTotal(data[0]);
    const lastVal = convertTotal(data[data.length - 1]);
    const diff = lastVal - firstVal;
    const pct = firstVal > 0 ? ((diff / firstVal) * 100).toFixed(2) : 0;
    const sign = diff >= 0 ? '+' : '';
    const arrow = diff >= 0 ? '▲' : '▼';
    periodChangeEl.textContent = `${arrow} ${sign}${formatAmountCompact(diff, base)} (${sign}${pct}%)`;
    periodChangeEl.className = `chart-period-change ${diff >= 0 ? 'positive' : 'negative'}`;
    periodChangeEl.classList.remove('hidden');
  } else {
    periodChangeEl.classList.add('hidden');
  }

  // Color based on trend — read from CSS so both themes work.
  const cssVar = name => getComputedStyle(document.documentElement)
    .getPropertyValue(name).trim();
  const isPositive = values.length < 2 || values[values.length - 1] >= values[0];
  const lineColor = cssVar(isPositive ? '--positive' : '--negative') || (isPositive ? '#34C759' : '#FF453A');
  const gradientTop = isPositive
    ? (cssVar('--positive-soft') || 'rgba(52,199,89,0.25)')
    : (cssVar('--danger-soft') || 'rgba(255,69,58,0.25)');
  const cardBg = cssVar('--card-bg') || '#1C1C1E';
  const tickColor = cssVar('--text-tertiary') || 'rgba(235,235,245,0.4)';
  const gridColor = cssVar('--separator') || 'rgba(255,255,255,0.04)';

  const canvas = document.getElementById('trend-chart');
  const ctx = canvas.getContext('2d');

  if (state.trendChart) {
    state.trendChart.destroy();
  }

  const gradient = ctx.createLinearGradient(0, 0, 0, canvas.offsetHeight || 160);
  gradient.addColorStop(0, gradientTop);
  gradient.addColorStop(1, 'rgba(0,0,0,0)');

  // Store filtered data for click handler
  state._chartData = data;

  state.trendChart = new Chart(ctx, {
    type: 'line',
    data: {
      labels,
      datasets: [{
        data: values,
        borderColor: lineColor,
        borderWidth: 2,
        backgroundColor: gradient,
        fill: true,
        tension: 0.3,
        pointRadius: 3,
        pointBackgroundColor: lineColor,
        pointBorderColor: 'transparent',
        pointHoverRadius: 6,
        pointHoverBackgroundColor: lineColor,
        pointHoverBorderColor: cardBg,
        pointHoverBorderWidth: 2,
      }],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      onClick(evt, elements) {
        if (elements.length > 0) {
          const idx = elements[0].index;
          const entry = state._chartData[idx];
          if (entry) loadSnapshotView(entry);
        }
      },
      onHover(evt, elements) {
        evt.native.target.style.cursor = elements.length > 0 ? 'pointer' : 'default';
      },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: cssVar('--card-bg-2') || 'rgba(44,44,46,0.95)',
          borderColor: gridColor,
          borderWidth: 1,
          titleColor: cssVar('--text-secondary') || 'rgba(235,235,245,0.6)',
          bodyColor: cssVar('--text-primary') || '#FFFFFF',
          padding: 10,
          callbacks: {
            label: c => formatAmount(c.raw, base),
          },
        },
      },
      scales: {
        x: {
          grid: { display: false },
          ticks: { color: tickColor, font: { size: 11 }, maxTicksLimit: 6 },
          border: { display: false },
        },
        y: {
          position: 'right',
          grid: { color: gridColor },
          ticks: {
            color: tickColor,
            font: { size: 11 },
            callback: v => formatAmountCompact(v, base),
          },
          border: { display: false },
        },
      },
    },
  });
}

function renderSaveButton() {
  const btn = document.getElementById('btn-save-snapshot');
  btn.disabled = !state.isDirty;
  document.getElementById('btn-save-text').textContent = state.isDirty ? '保存快照' : '已是最新';
}

function renderAll() {
  if (state.config && !state.viewingSnapshot) {
    state.currentItems = state.currentItems.map(item => {
      if (!item.children?.length) return item;
      try { return priceForDisplay(item, state.config.baseCurrency, state.exchangeRates, state.customUnits); }
      catch { return item; } // Offline: retain the last saved amount until FX is available.
    });
  }
  renderTotalCard();
  renderAssetList();

  renderTrendChart();
  renderSaveButton();
}

// ─── Data Loading ─────────────────────────────────────────────────────────────

async function loadData() {
  setLoading(true);
  try {
    // Parallel: fetch snapshot list, exchange rates, index.json manifest, custom units
    const [snapshotMeta, rates, snapshotIndex, customUnitsRes] = await Promise.all([
      githubApi.listSnapshots(state.config),
      fxApi.fetchRates(state.config.baseCurrency),
      githubApi.fetchIndex(state.config),
      githubApi.fetchCustomUnits(state.config),
    ]);

    state.snapshotMeta = snapshotMeta;
    state.exchangeRates = rates;
    state.snapshotIndex = snapshotIndex;
    state.customUnits = customUnitsRes.units;
    state.customUnitsSha = customUnitsRes.sha;
    populateCurrencySelects();

    // Update FX date in settings
    const fxDateEl = document.getElementById('fx-rate-date');
    if (fxDateEl) fxDateEl.textContent = `汇率日期：${rates.date}`;

    // Load only the latest full snapshot (for current items)
    if (snapshotMeta.length > 0) {
      // Same-day UUIDs sort randomly. Prefer the last indexed save on that date.
      const last = snapshotMeta[snapshotMeta.length - 1];
      const names = new Set(snapshotMeta.filter(m => m.date === last.date).map(m => m.name));
      const entry = [...snapshotIndex].reverse().find(e => names.has(e.filename));
      const latest = entry ? snapshotMeta.find(m => m.name === entry.filename) : last;
      const latestSnapshot = await githubApi.fetchSnapshot(state.config, latest.name);
      state.snapshotData = [latestSnapshot];
      state.currentItems = latestSnapshot.items.map(i => ({ ...i }));
      state.savedItems = latestSnapshot.items.map(i => ({ ...i }));
    } else {
      state.snapshotData = [];
      state.currentItems = [];
      state.savedItems = [];
    }
    state.isDirty = false;

    // Save to local cache for fast next load
    saveLocalCache(state.currentItems, state.snapshotIndex, state.config.baseCurrency);

    setLoading(false);
    renderAll();
  } catch (err) {
    setLoading(false);
    showToast(`加载失败：${err.message}`, 4000);
    console.error(err);
  }
}

// ─── CRUD ──────────────────────────────────────────────────────────────────────

function markDirty() {
  state.isDirty = true;
  renderSaveButton();
}

function addItem(data) {
  state.currentItems.push({ ...data, assetId: uuid() });
  markDirty();
  renderAssetList();

  renderTotalCard();
}

function updateItem(assetId, data) {
  const idx = state.currentItems.findIndex(i => i.assetId === assetId);
  if (idx !== -1) {
    state.currentItems[idx] = { ...state.currentItems[idx], ...data };
    markDirty();
    renderAssetList();
  
    renderTotalCard();
  }
}

function deleteItem(assetId) {
  state.currentItems = state.currentItems.filter(i => i.assetId !== assetId);
  markDirty();
  renderAssetList();

  renderTotalCard();
}

async function saveSnapshot() {
  const btn = document.getElementById('btn-save-snapshot');
  const textEl = document.getElementById('btn-save-text');
  btn.disabled = true;
  textEl.textContent = '保存中...';

  try {
    const snapshot = buildSnapshot(state.currentItems, state.config.baseCurrency, state.exchangeRates);
    const filename = `${snapshot.snapshotDate}_${snapshot.id}.json`;

    await githubApi.saveSnapshot(state.config, snapshot);

    // Update lightweight index.json manifest
    const newEntry = {
      date: snapshot.snapshotDate,
      totalInBase: snapshot.totalInBase,
      baseCurrency: snapshot.baseCurrency,
      filename,
    };
    const updatedIndex = [...state.snapshotIndex, newEntry];
    await githubApi.saveIndex(state.config, updatedIndex);

    state.snapshotIndex = updatedIndex;
    state.savedItems = state.currentItems.map(i => ({ ...i }));
    state.snapshotData = [snapshot];
    state.isDirty = false;

    // Keep local cache in sync
    saveLocalCache(state.currentItems, state.snapshotIndex, state.config.baseCurrency);

    showToast('快照已保存 ✓');
    renderAll();
  } catch (err) {
    showToast(`保存失败：${err.message}`, 4000);
    btn.disabled = false;
    textEl.textContent = '保存快照';
    console.error(err);
  }
}

// ─── Currency Select Population ───────────────────────────────────────────────

// Rebuild the item modal's currency <select> so it includes both real
// currencies and any user-defined custom units. The base-currency selectors
// (#setup-currency / #settings-currency) are NOT touched — base must stay real.
function populateCurrencySelects() {
  const sel = document.getElementById('item-currency');
  if (!sel) return;
  const prev = sel.value;
  const real = REAL_CURRENCIES.map(c =>
    `<option value="${c}">${c} — ${CURRENCY_NAMES[c] || c}</option>`
  ).join('');
  const customs = (state.customUnits || []).map(u =>
    `<option value="${escHtml(u.code)}">🪙 ${escHtml(u.code)} — ${escHtml(u.name || '')}</option>`
  ).join('');
  const grouped = customs
    ? `<optgroup label="货币">${real}</optgroup><optgroup label="自定义单位">${customs}</optgroup>`
    : real;
  sel.innerHTML = grouped;
  if (prev) sel.value = prev;
}

// Build <option> markup for an inline currency select (history rows).
function currencyOptionsHtml(selected) {
  const real = REAL_CURRENCIES.map(c =>
    `<option value="${c}" ${c === selected ? 'selected' : ''}>${c}</option>`
  ).join('');
  const customs = (state.customUnits || []).map(u =>
    `<option value="${escHtml(u.code)}" ${u.code === selected ? 'selected' : ''}>🪙 ${escHtml(u.code)}</option>`
  ).join('');
  return customs
    ? `<optgroup label="货币">${real}</optgroup><optgroup label="自定义">${customs}</optgroup>`
    : real;
}

// ─── Modals ───────────────────────────────────────────────────────────────────

const itemField = id => document.getElementById(id);

// Keep the zero-build browser copy aligned with mcp/asset-values.js (tested).
function priceAsset(item, rate) {
  const fxRateToBase = rate(item.currency);
  const children = item.children || [];
  if (!Number.isFinite(fxRateToBase) || fxRateToBase < 0) throw Error('无效汇率或单价');
  if (!children.length) {
    if (item.totalMode === 'auto') throw Error('自动汇总至少需要一个子项');
    const valueInBase = item.amount * fxRateToBase;
    if (!Number.isFinite(item.amount) || !Number.isFinite(valueInBase)) throw Error('金额异常');
    return { ...item, fxRateToBase, valueInBase };
  }
  const valued = children.map(child => {
    if (child.children?.length) throw Error('仅支持一级子项');
    return priceAsset(child, rate);
  });
  const totalMode = item.totalMode || 'manual';
  const sum = valued.reduce((n, child) => n + child.valueInBase, 0);
  if (totalMode === 'auto' && !fxRateToBase) throw Error('自动汇总需要有效的账户单价');
  const amount = totalMode === 'auto' ? sum / fxRateToBase : item.amount;
  const valueInBase = totalMode === 'auto' ? sum : amount * fxRateToBase;
  if (![sum, amount, valueInBase].every(Number.isFinite)) throw Error('金额异常');
  return { ...item, amount, totalMode, children: valued, fxRateToBase, valueInBase };
}

function priceForDisplay(item, base, rates, units) {
  return priceAsset(item, code => {
    const unit = findCustomUnit(code, units);
    const quote = unit ? unit.priceCurrency : code;
    if (quote !== base && [quote, base].some(c => c !== rates?.base && !(rates?.rates?.[c] > 0))) {
      throw Error('缺少 ' + quote + ' / ' + base + ' 汇率，请刷新后再保存');
    }
    return convertToBase(1, code, base, rates, units);
  });
}

function editorChildren() {
  return Array.from(itemField('child-list').children, row => ({
    assetId: row.dataset.id,
    assetName: row.querySelector('.child-name').value.trim(),
    category: row.querySelector('.child-category').value,
    currency: row.querySelector('.child-currency').value,
    amount: Number(row.querySelector('.child-amount').value),
    notes: row.querySelector('.child-notes').value.trim(),
  }));
}

function addChildRow(child = {}, focus = true) {
  const row = document.createElement('div');
  row.className = 'child-row form-group';
  row.dataset.id = child.assetId || uuid();
  row.innerHTML = `<div class="child-pair">
    <input class="child-name" required pattern=".*\\S.*" placeholder="名称" aria-label="子项名称" autocomplete="off">
    <input class="child-amount" required type="number" min="0" step="0.0001" inputmode="decimal" aria-label="子项金额" placeholder="金额">
    <button type="button" class="child-remove" aria-label="移除子项">×</button>
  </div>
  <details><summary></summary><div class="child-fields">
    <select class="child-category" aria-label="子项分类">${itemField('item-category').innerHTML}</select>
    <select class="child-currency" aria-label="子项币种">${currencyOptionsHtml(child.currency || itemField('item-currency').value)}</select>
    <input class="child-notes" placeholder="备注（可选）" aria-label="子项备注">
  </div></details>`;
  const name = row.querySelector('.child-name');
  name.value = child.assetName || '';
  row.querySelector('.child-amount').value = child.amount ?? '';
  row.querySelector('.child-category').value = child.category || itemField('item-category').value;
  row.querySelector('.child-notes').value = child.notes || '';
  function label() {
    const currency = row.querySelector('.child-currency').value;
    row.querySelector('.child-amount').placeholder = findCustomUnit(currency) ? '数量' : '金额';
    row.querySelector('summary').textContent = [row.querySelector('.child-category').value,
      currency, row.querySelector('.child-notes').value || '添加备注'].join(' · ');
  }
  row.addEventListener('input', label);
  label();
  row.querySelector('.child-remove').onclick = () => {
    if (child.assetId && !confirm('从当前账户移除此子项？历史快照会保留。')) return;
    row.remove();
    refreshBreakdown();
  };
  row.querySelector('.child-amount').onkeydown = e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (row.nextElementSibling) {
        const next = row.nextElementSibling.querySelector('.child-amount');
        next.focus();
        next.select();
      }
      else addChildRow();
    }
  };
  const list = itemField('child-list');
  if (!list.children.length && focus) {
    itemField('total-mode').value = itemField('item-amount').value === '' ? 'auto' : 'manual';
  }
  list.append(row);
  if (focus) {
    refreshBreakdown();
    name.focus();
    row.scrollIntoView({ block: 'nearest' });
  }
}

function resetBreakdown(item = {}) {
  itemField('child-list').replaceChildren();
  itemField('child-paste').value = '';
  itemField('child-import').classList.add('hidden');
  itemField('total-mode').value = item.totalMode || 'manual';
  itemField('item-amount').dataset.manual = itemField('item-amount').value;
  itemField('item-amount').readOnly = false;
  for (const child of item.children || []) addChildRow(child, false);
  refreshBreakdown();
}

function refreshBreakdown() {
  const children = editorChildren();
  const total = itemField('item-amount');
  const currency = itemField('item-currency').value;
  const auto = children.length > 0 && itemField('total-mode').value === 'auto';
  const status = itemField('child-status');
  itemField('add-next-child').classList.toggle('hidden', !children.length);
  itemField('child-controls').classList.toggle('hidden', !children.length);
  if (auto && !total.readOnly) total.dataset.manual = total.value;
  if (!auto && total.readOnly) total.value = total.dataset.manual || total.value;
  total.readOnly = auto;
  itemField('child-remainder').classList.add('hidden');
  itemField('btn-item-save').disabled = false;
  if (!children.length) return;
  try {
    const base = state.config.baseCurrency;
    const priced = priceForDisplay({ amount: Number(total.value), currency, children, totalMode: 'auto' },
      base, state.exchangeRates, state.customUnits);
    const sum = Number(priced.amount.toFixed(4));
    if (auto) total.value = sum;
    const diff = Number((Number(total.value) - sum).toFixed(4));
    const fmt = n => formatAssetAmount(n, currency, state.customUnits);
    status.textContent = children.length + ' 个子项 · 合计 ' + fmt(sum);
    if (!auto && total.value !== '') {
      status.textContent += diff === 0 ? ' · 已对齐' :
        diff > 0 ? ' · 未分配 ' + fmt(diff) : ' · 超出 ' + fmt(-diff);
      if (diff > 0) {
        itemField('child-remainder').classList.remove('hidden');
        itemField('child-remainder').dataset.amount = diff;
      }
    }
  } catch (e) {
    status.textContent = e.message;
    itemField('btn-item-save').disabled = true;
  }
  refreshItemAmountUi();
}

function bindBreakdown() {
  itemField('add-next-child').onclick = () => addChildRow();
  itemField('add-child').onclick = () => addChildRow();
  itemField('child-remainder').onclick = e => addChildRow({
    assetName: '现金', category: '现金', amount: e.currentTarget.dataset.amount,
  });
  itemField('child-list').addEventListener('input', refreshBreakdown);
  itemField('total-mode').onchange = refreshBreakdown;
  itemField('item-amount').addEventListener('input', refreshBreakdown);
  itemField('item-currency').addEventListener('change', refreshBreakdown);
  itemField('toggle-import').onclick = () => {
    itemField('child-import').classList.toggle('hidden');
    itemField('child-paste').focus();
  };
  itemField('import-children').onclick = () => {
    const text = itemField('child-paste');
    const rows = text.value.trim().split(/\r?\n/).filter(line => line.trim()).map(line =>
      line.trim().match(/^(.+?)\s+((?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,4})?)$/));
    if (!rows.length || rows.some(row => !row || !Number.isFinite(Number(row[2].replaceAll(',', ''))))) {
      return showToast('每行请填名称和金额，用空格或制表符分隔');
    }
    if (!itemField('child-list').children.length) {
      itemField('total-mode').value = itemField('item-amount').value === '' ? 'auto' : 'manual';
    }
    for (const [, assetName, amount] of rows) addChildRow({ assetName, amount: amount.replaceAll(',', '') }, false);
    text.value = '';
    itemField('child-import').classList.add('hidden');
    refreshBreakdown();
  };
}

function openAddModal() {
  const modal = document.getElementById('modal-item');
  populateCurrencySelects();
  document.getElementById('modal-item-title').textContent = '添加资产';
  document.getElementById('item-id').value = '';
  document.getElementById('item-name').value = '';
  document.getElementById('item-category').value = '现金';
  document.getElementById('item-currency').value = state.config?.baseCurrency || 'CNY';
  document.getElementById('item-amount').value = '';
  document.getElementById('item-notes').value = '';
  document.getElementById('btn-item-delete').classList.add('hidden');
  resetBreakdown();
  refreshItemAmountUi();
  modal.classList.remove('hidden');
  modal.querySelector('.modal-sheet').scrollTop = 0;
  setTimeout(() => document.getElementById('item-name').focus(), 100);
}

function openEditModal(assetId, childId) {
  const item = state.currentItems.find(i => i.assetId === assetId);
  if (!item) return;
  const modal = document.getElementById('modal-item');
  populateCurrencySelects();
  document.getElementById('modal-item-title').textContent = '编辑资产';
  document.getElementById('item-id').value = item.assetId;
  document.getElementById('item-name').value = item.assetName;
  document.getElementById('item-category').value = item.category;
  document.getElementById('item-currency').value = item.currency;
  document.getElementById('item-amount').value = item.amount;
  document.getElementById('item-notes').value = item.notes || '';
  document.getElementById('btn-item-delete').classList.remove('hidden');
  resetBreakdown(item);
  refreshItemAmountUi();
  modal.classList.remove('hidden');
  modal.querySelector('.modal-sheet').scrollTop = 0;
  if (childId) {
    const row = Array.from(itemField('child-list').children).find(el => el.dataset.id === childId);
    row?.querySelector('.child-amount').focus();
    row?.querySelector('.child-amount').select();
    row?.scrollIntoView({ block: 'center' });
  }
}

// Switch between "金额" and "数量" mode based on whether the selected currency
// is a custom unit, and refresh the unit-price preview line.
function refreshItemAmountUi() {
  const code = document.getElementById('item-currency').value;
  const labelEl = document.getElementById('item-amount-label');
  const previewEl = document.getElementById('item-amount-preview');
  const amountEl = document.getElementById('item-amount');
  const unit = findCustomUnit(code);
  const base = state.config?.baseCurrency || 'CNY';

  if (unit) {
    labelEl.textContent = '数量';
    amountEl.placeholder = '0';
    const qty = parseFloat(amountEl.value) || 0;
    const inPriceCcy = qty * unit.unitPrice;
    const inBase = convertToBase(qty, code, base, state.exchangeRates, state.customUnits);
    const unitPriceText = `${Number(unit.unitPrice).toLocaleString('zh-CN', { maximumFractionDigits: 4 })} ${unit.priceCurrency}`;
    if (qty > 0) {
      const inPriceCcyText = formatAmount(inPriceCcy, unit.priceCurrency);
      const inBaseText = unit.priceCurrency === base ? '' : ` ≈ ${formatAmount(inBase, base)}`;
      previewEl.textContent = `× ${unitPriceText}/单位 = ${inPriceCcyText}${inBaseText}`;
    } else {
      previewEl.textContent = `单价 ${unitPriceText} / 单位`;
    }
    previewEl.classList.remove('hidden');
  } else {
    labelEl.textContent = '金额';
    amountEl.placeholder = '0.00';
    previewEl.classList.add('hidden');
  }
}

function closeModal() {
  document.getElementById('modal-item').classList.add('hidden');
  document.getElementById('autocomplete-list').classList.add('hidden');
}

const MUSE_MANAGER = 'https://muse-asset-ae0658.lfk-dsk.workers.dev/manage';

function openSettings() {
  const cfg = state.config || {};
  document.getElementById('muse-section').classList.toggle('hidden',
    cfg.owner?.toLowerCase() !== 'lfkdsk');
  document.getElementById('settings-token').value = cfg.token || '';
  document.getElementById('settings-owner').value = cfg.owner || '';
  document.getElementById('settings-repo').value = cfg.repo || '';
  document.getElementById('settings-branch').value = cfg.branch || 'main';
  document.getElementById('settings-currency').value = cfg.baseCurrency || 'CNY';
  document.getElementById('settings-theme').value = loadTheme();
  document.getElementById('settings-error').classList.add('hidden');
  document.getElementById('panel-settings').classList.remove('hidden');

  // FX date
  const fxDateEl = document.getElementById('fx-rate-date');
  if (fxDateEl && state.exchangeRates) {
    fxDateEl.textContent = `汇率日期：${state.exchangeRates.date}`;
  }

  // Render custom units list
  renderCustomUnitsList();
}

function closeSettings() {
  document.getElementById('panel-settings').classList.add('hidden');
}

function openSnapshotsPanel() {
  document.getElementById('panel-snapshots').classList.remove('hidden');
  renderSnapshotManageList();
}

function closeSnapshotsPanel() {
  document.getElementById('panel-snapshots').classList.add('hidden');
}

// ─── Autocomplete ─────────────────────────────────────────────────────────────

function setupAutocomplete() {
  const input = document.getElementById('item-name');
  const list = document.getElementById('autocomplete-list');

  input.addEventListener('input', () => {
    const val = input.value.trim().toLowerCase();
    if (!val) { list.classList.add('hidden'); return; }

    const matches = KNOWN_INSTITUTIONS.filter(name =>
      name.toLowerCase().includes(val)
    ).slice(0, 8);

    if (matches.length === 0) { list.classList.add('hidden'); return; }

    list.innerHTML = matches.map(name =>
      `<div class="autocomplete-item">${escHtml(name)}</div>`
    ).join('');
    list.classList.remove('hidden');

    list.querySelectorAll('.autocomplete-item').forEach((el, i) => {
      el.addEventListener('mousedown', e => {
        e.preventDefault();
        input.value = matches[i];
        list.classList.add('hidden');
      });
    });
  });

  input.addEventListener('blur', () => {
    setTimeout(() => list.classList.add('hidden'), 150);
  });
}

// ─── Setup Screen ─────────────────────────────────────────────────────────────

function showSetup() {
  document.getElementById('screen-setup').classList.remove('hidden');
  document.getElementById('screen-dashboard').classList.add('hidden');
  showSetupAuthPhase();
}

function showDashboard() {
  document.getElementById('screen-setup').classList.add('hidden');
  document.getElementById('screen-dashboard').classList.remove('hidden');
}

// Phase 1: pick auth method (OAuth or PAT). Resets ephemeral state so
// "back" from phase 2 lands clean.
function showSetupAuthPhase() {
  setupState.token = null;
  setupState.user = null;
  document.getElementById('setup-auth').classList.remove('hidden');
  document.getElementById('form-setup').classList.add('hidden');
  document.getElementById('form-setup-pat').classList.add('hidden');
  document.getElementById('setup-auth-error').classList.add('hidden');
  document.getElementById('setup-error').classList.add('hidden');
  const tokenInput = document.getElementById('setup-token');
  if (tokenInput) tokenInput.value = '';
}

// Phase 2: token captured, ask for repo + currency. user.login fills
// the owner field (most common case — the repo lives under their own
// account); editable so org repos still work.
function showSetupConfigPhase(token, user) {
  setupState.token = token;
  setupState.user = user;
  document.getElementById('setup-auth').classList.add('hidden');
  document.getElementById('form-setup').classList.remove('hidden');
  document.getElementById('setup-error').classList.add('hidden');

  const banner = document.getElementById('setup-user-banner');
  const avatar = document.getElementById('setup-user-avatar');
  const loginEl = document.getElementById('setup-user-login');
  if (user && user.login) {
    if (user.avatar_url) {
      avatar.src = user.avatar_url;
      avatar.classList.remove('hidden');
    } else {
      avatar.classList.add('hidden');
    }
    loginEl.textContent = '@' + user.login;
    banner.classList.remove('hidden');
    document.getElementById('setup-owner').value = user.login;
  } else {
    banner.classList.add('hidden');
  }
  // Reasonable defaults if user hasn't touched these fields yet.
  const repoEl = document.getElementById('setup-repo');
  if (!repoEl.value) repoEl.value = '';
  const branchEl = document.getElementById('setup-branch');
  if (!branchEl.value) branchEl.value = 'main';
}

function showSetupAuthError(msg) {
  const el = document.getElementById('setup-auth-error');
  el.textContent = msg;
  el.classList.remove('hidden');
}

// ─── Event Listeners ──────────────────────────────────────────────────────────

function toggleMask() {
  state.masked = !state.masked;
  document.getElementById('btn-toggle-mask').classList.toggle('masked', state.masked);
  renderAll();
}

function bindEvents() {
  // Mask toggle
  document.getElementById('btn-toggle-mask').addEventListener('click', toggleMask);

  // Screenshot — pure canvas drawing. Reads --shot-* CSS tokens so the
  // exported PNG follows the active theme (Carbon vs InkType).
  document.getElementById('btn-screenshot').addEventListener('click', async () => {
    const btn = document.getElementById('btn-screenshot');
    btn.disabled = true;
    btn.style.opacity = '0.3';
    try {
      const { currentItems, exchangeRates, config, viewingSnapshot } = state;
      if (!config) return;
      const base = config.baseCurrency;
      const isHistorical = !!viewingSnapshot;
      const items = isHistorical ? viewingSnapshot.items : currentItems;

      // Compute values per item
      const unitTable = isHistorical
        ? (viewingSnapshot.customUnits || [])
        : state.customUnits;
      const rows = items.map(item => {
        let valueInBase = item.amount;
        if (isHistorical) {
          valueInBase = item.valueInBase ?? item.amount;
        } else if (exchangeRates) {
          valueInBase = convertToBase(item.amount, item.currency, base, exchangeRates, unitTable);
        }
        return { name: item.assetName, category: item.category || '其他', currency: item.currency, amount: item.amount, valueInBase };
      });
      const total = rows.reduce((s, r) => s + r.valueInBase, 0);

      // Read theme tokens. Canvas2D can't resolve `linear-gradient(...)`
      // or selectors, so each glyph/fill/stroke pulls a flat value
      // from the document root.
      const cs = getComputedStyle(document.documentElement);
      const v = name => cs.getPropertyValue(name).trim();
      const num = (name, fallback) => {
        const n = parseFloat(v(name));
        return Number.isFinite(n) ? n : fallback;
      };
      const T = {
        bg: v('--shot-bg') || '#000',
        cardBg: v('--shot-card-bg') || '#1C1C1E',
        grad1: v('--shot-grad-1'), grad2: v('--shot-grad-2'), grad3: v('--shot-grad-3'),
        border: v('--shot-border'),
        textPrimary: v('--shot-text-primary') || '#FFF',
        textSecondary: v('--shot-text-secondary'),
        textBright: v('--shot-text-bright'),
        textFaint: v('--shot-text-faint'),
        rowSep: v('--shot-row-sep'),
        badgeBg: v('--shot-badge-bg'),
        badgeBorder: v('--shot-badge-border'),
        badgeText: v('--shot-badge-text'),
        positive: v('--shot-positive') || '#30D158',
        negative: v('--shot-negative') || '#FF453A',
        catCash: v('--shot-cat-cash'),
        catStock: v('--shot-cat-stock'),
        catFund: v('--shot-cat-fund'),
        catBond: v('--shot-cat-bond'),
        catProperty: v('--shot-cat-property'),
        catOther: v('--shot-cat-other'),
        radius: num('--shot-radius', 16),
        badgeRadius: num('--shot-badge-radius', 10),
        fontBase: v('--shot-font-base') || '-apple-system, sans-serif',
        fontDisplay: v('--shot-font-display') || '-apple-system, sans-serif',
        fontMono: v('--shot-font-mono') || 'monospace',
      };

      // Canvas setup (2x for retina)
      const S = 2;
      const W = 420 * S;
      const pad = 32 * S;
      const cardPad = 24 * S;
      const rowH = 52 * S;
      const cardGap = 16 * S;
      const radius = T.radius * S;
      const badgeRadius = T.badgeRadius * S;

      // Measure total height
      const topCardH = 140 * S;
      const listHeaderH = 44 * S;
      const listH = listHeaderH + rows.length * rowH + 12 * S;
      const totalH = pad + topCardH + cardGap + listH + cardGap + 28 * S + pad;

      const canvas = document.createElement('canvas');
      canvas.width = W;
      canvas.height = totalH;
      const ctx = canvas.getContext('2d');

      // Webfonts (Fraunces / Inter / JetBrains Mono) load lazily on the
      // page, but the canvas paint is synchronous — without explicit
      // priming it falls back to serif/sans-serif and the PNG looks
      // wrong on first export. Trigger loads, then await fonts.ready.
      const primeSizes = [40, 16, 15, 14, 13, 12, 11];
      const families = [T.fontDisplay, T.fontBase, T.fontMono];
      try {
        await Promise.all(families.flatMap(f =>
          primeSizes.map(s => document.fonts.load(`600 ${s * S}px ${f}`))));
        await document.fonts.ready;
      } catch (_) { /* best-effort; fall through to whatever is loaded */ }

      // Helpers
      const roundRect = (x, y, w, h, r) => {
        const rr = Math.min(r, w / 2, h / 2);
        ctx.beginPath();
        ctx.moveTo(x + rr, y); ctx.lineTo(x + w - rr, y); ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
        ctx.lineTo(x + w, y + h - rr); ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
        ctx.lineTo(x + rr, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
        ctx.lineTo(x, y + rr); ctx.quadraticCurveTo(x, y, x + rr, y);
        ctx.closePath();
      };
      const CAT_HEX = {
        '现金': T.catCash, '股票': T.catStock, '基金': T.catFund,
        '债券': T.catBond, '房产': T.catProperty, '其他': T.catOther,
      };

      // Background
      ctx.fillStyle = T.bg;
      ctx.fillRect(0, 0, W, totalH);

      // ─── Total Card ────────────────────────────────
      let y = pad;
      roundRect(pad, y, W - pad * 2, topCardH, radius);
      // Gradient background
      const grad = ctx.createLinearGradient(pad, y, W - pad, y + topCardH);
      grad.addColorStop(0, T.grad1);
      grad.addColorStop(0.5, T.grad2);
      grad.addColorStop(1, T.grad3);
      ctx.fillStyle = grad;
      ctx.fill();
      // Border
      ctx.strokeStyle = T.border;
      ctx.lineWidth = 1 * S;
      ctx.stroke();

      let tx = pad + cardPad;
      let ty = y + 30 * S;

      // "总资产" label
      ctx.fillStyle = T.textSecondary;
      ctx.font = `500 ${14 * S}px ${T.fontBase}`;
      ctx.textBaseline = 'top';
      ctx.fillText('总资产', tx, ty);
      ty += 26 * S;

      // Total amount — display font (serif under Ink)
      ctx.fillStyle = T.textPrimary;
      ctx.font = `700 ${40 * S}px ${T.fontDisplay}`;
      const totalText = state.masked ? '****' : formatAmountCompact(total, base);
      ctx.fillText(totalText, tx, ty);
      ty += 48 * S;

      // USD + change line
      let metaX = tx;
      // Currency badge
      ctx.font = `600 ${12 * S}px ${T.fontMono}`;
      const badgeText = base;
      const badgeW = ctx.measureText(badgeText).width + 16 * S;
      roundRect(metaX, ty, badgeW, 22 * S, badgeRadius);
      ctx.fillStyle = T.badgeBg;
      ctx.fill();
      ctx.strokeStyle = T.badgeBorder;
      ctx.lineWidth = 1 * S;
      ctx.stroke();
      ctx.fillStyle = T.badgeText;
      ctx.fillText(badgeText, metaX + 8 * S, ty + 5 * S);
      metaX += badgeW + 10 * S;

      // Change text
      if (!isHistorical && state.snapshotIndex.length >= 2) {
        const prev = state.snapshotIndex[state.snapshotIndex.length - 2];
        let prevTotal = prev.totalInBase || 0;
        if (exchangeRates && prev.baseCurrency && prev.baseCurrency !== base) {
          const toExBase = prev.totalInBase / (exchangeRates.rates[prev.baseCurrency] || 1);
          prevTotal = toExBase * (exchangeRates.rates[base] || 1);
        }
        const diff = total - prevTotal;
        const pct = prevTotal > 0 ? ((diff / prevTotal) * 100).toFixed(2) : 0;
        const sign = diff >= 0 ? '+' : '';
        ctx.fillStyle = diff >= 0 ? T.positive : T.negative;
        ctx.font = `600 ${13 * S}px ${T.fontMono}`;
        const changeText = state.masked ? '****' : `${sign}${formatAmountCompact(diff, base)} (${sign}${pct}%)`;
        ctx.fillText(changeText, metaX, ty + 4 * S);
      }

      // ─── Asset List Card ───────────────────────────
      y = pad + topCardH + cardGap;
      roundRect(pad, y, W - pad * 2, listH, radius);
      ctx.fillStyle = T.cardBg;
      ctx.fill();

      // "资产明细" header
      ctx.fillStyle = T.textPrimary;
      ctx.font = `600 ${16 * S}px ${T.fontDisplay}`;
      ctx.fillText('资产明细', pad + cardPad, y + 16 * S);

      // Rows
      let ry = y + listHeaderH;
      rows.forEach((row, i) => {
        const rx = pad + cardPad;
        const rw = W - pad * 2 - cardPad * 2;

        // Separator
        if (i > 0) {
          ctx.strokeStyle = T.rowSep;
          ctx.lineWidth = 1 * S;
          ctx.beginPath();
          ctx.moveTo(rx, ry);
          ctx.lineTo(rx + rw, ry);
          ctx.stroke();
        }

        // Category dot
        const dotR = 5 * S;
        ctx.fillStyle = CAT_HEX[row.category] || T.catOther;
        ctx.beginPath();
        ctx.arc(rx + dotR, ry + rowH / 2, dotR, 0, Math.PI * 2);
        ctx.fill();

        // Name
        ctx.fillStyle = T.textPrimary;
        ctx.font = `500 ${15 * S}px ${T.fontBase}`;
        ctx.textBaseline = 'middle';
        ctx.fillText(row.name, rx + dotR * 2 + 12 * S, ry + rowH / 2);

        // Amount (right aligned, mono)
        ctx.fillStyle = T.textBright;
        ctx.font = `600 ${15 * S}px ${T.fontMono}`;
        const amtText = state.masked ? '****' : formatAmount(row.valueInBase, base);
        const amtW = ctx.measureText(amtText).width;
        ctx.fillText(amtText, rx + rw - amtW, ry + rowH / 2);

        ry += rowH;
      });

      ctx.textBaseline = 'top';

      // ─── Footer ────────────────────────────────────
      y = pad + topCardH + cardGap + listH + cardGap;
      ctx.fillStyle = T.textFaint;
      ctx.font = `400 ${11 * S}px ${T.fontBase}`;
      ctx.textAlign = 'center';
      const dateText = isHistorical ? viewingSnapshot.date : today();
      ctx.fillText(`资产总览 · ${dateText}`, W / 2, y);
      ctx.textAlign = 'left';

      // Export
      canvas.toBlob(async blob => {
        if (navigator.share && navigator.canShare) {
          const file = new File([blob], `assets-${today()}.png`, { type: 'image/png' });
          if (navigator.canShare({ files: [file] })) {
            try { await navigator.share({ files: [file] }); return; } catch (_) { /* cancelled */ }
          }
        }
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `assets-${today()}.png`;
        a.click();
        URL.revokeObjectURL(url);
        showToast('截图已保存');
      }, 'image/png');
    } catch (err) {
      showToast(`截图失败：${err.message}`, 3000);
    } finally {
      btn.disabled = false;
      btn.style.opacity = '';
    }
  });

  // Phase 1: OAuth — full-page redirect; the callback comes back through
  // init() on the next mount via consumeOAuthCallback().
  document.getElementById('btn-oauth-signin').addEventListener('click', async () => {
    document.getElementById('setup-auth-error').classList.add('hidden');
    try {
      await startOAuthFlow();
    } catch (err) {
      showSetupAuthError(err.message || 'OAuth 启动失败');
    }
  });

  // Phase 1: PAT toggle
  document.getElementById('btn-toggle-pat').addEventListener('click', () => {
    const form = document.getElementById('form-setup-pat');
    form.classList.toggle('hidden');
    if (!form.classList.contains('hidden')) {
      document.getElementById('setup-token').focus();
    }
  });

  // Phase 1: PAT continue — validate token via /user, then advance to
  // phase 2 with the user's login pre-filled as the owner.
  document.getElementById('form-setup-pat').addEventListener('submit', async e => {
    e.preventDefault();
    const token = document.getElementById('setup-token').value.trim();
    if (!token) return;
    const errEl = document.getElementById('setup-auth-error');
    const btnText = document.querySelector('#btn-setup-token-continue .btn-text');
    const btnLoading = document.querySelector('#btn-setup-token-continue .btn-loading');
    btnText.classList.add('hidden');
    btnLoading.classList.remove('hidden');
    errEl.classList.add('hidden');
    try {
      const user = await fetchAuthenticatedUser(token);
      showSetupConfigPhase(token, { login: user.login, avatar_url: user.avatar_url });
    } catch (err) {
      showSetupAuthError(err.message || 'Token 无效');
    } finally {
      btnText.classList.remove('hidden');
      btnLoading.classList.add('hidden');
    }
  });

  // Phase 2: back to auth picker
  document.getElementById('btn-setup-back').addEventListener('click', showSetupAuthPhase);

  // Phase 2: save config (token captured in phase 1, lives in setupState)
  document.getElementById('form-setup').addEventListener('submit', async e => {
    e.preventDefault();
    if (!setupState.token) {
      showSetupAuthPhase();
      return;
    }
    const cfg = {
      token: setupState.token,
      owner: document.getElementById('setup-owner').value.trim(),
      repo: document.getElementById('setup-repo').value.trim(),
      branch: document.getElementById('setup-branch').value.trim() || 'main',
      baseCurrency: document.getElementById('setup-currency').value,
    };
    const errEl = document.getElementById('setup-error');
    const btnText = document.querySelector('#btn-setup-save .btn-text');
    const btnLoading = document.querySelector('#btn-setup-save .btn-loading');
    btnText.classList.add('hidden');
    btnLoading.classList.remove('hidden');
    errEl.classList.add('hidden');

    try {
      await githubApi.testConnection(cfg);
      saveConfig(cfg);
      showDashboard();
      await loadData();
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
    } finally {
      btnText.classList.remove('hidden');
      btnLoading.classList.add('hidden');
    }
  });

  // Header buttons
  document.getElementById('btn-settings').addEventListener('click', openSettings);
  document.getElementById('btn-muse').addEventListener('click', async () => {
    if (isNativePlatform()) {
      try { await capPlugin('Browser').open({ url: MUSE_MANAGER }); }
      catch { showToast('无法打开 Muse 管理页'); }
    } else {
      window.open(MUSE_MANAGER, '_blank', 'noopener,noreferrer');
    }
  });
  document.getElementById('btn-refresh').addEventListener('click', async () => {
    showToast('刷新中...');
    await loadData();
  });

  // Chart range buttons
  document.querySelectorAll('.range-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.range-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      state.chartRange = btn.dataset.range;
      renderTrendChart();
    });
  });

  // Save snapshot
  document.getElementById('btn-save-snapshot').addEventListener('click', saveSnapshot);

  // Add item buttons
  document.getElementById('btn-add-item').addEventListener('click', openAddModal);
  document.getElementById('btn-add-first').addEventListener('click', openAddModal);

  // Item modal close
  document.getElementById('btn-close-modal').addEventListener('click', closeModal);
  document.getElementById('item-modal-overlay').addEventListener('click', closeModal);

  // Item modal: live-refresh the amount/quantity UI
  document.getElementById('item-currency').addEventListener('change', refreshItemAmountUi);
  document.getElementById('item-amount').addEventListener('input', refreshItemAmountUi);

  bindBreakdown();

  // Item form submit
  document.getElementById('form-item').addEventListener('submit', e => {
    e.preventDefault();
    const assetId = document.getElementById('item-id').value;
    const data = {
      assetName: document.getElementById('item-name').value.trim(),
      category: document.getElementById('item-category').value,
      currency: document.getElementById('item-currency').value,
      amount: parseFloat(document.getElementById('item-amount').value) || 0,
      notes: document.getElementById('item-notes').value.trim(),
    };
    if (!data.assetName) return;

    const children = editorChildren();
    if (children.some(c => !c.assetName)) return showToast('请填写子项名称');
    data.children = children.length ? children : undefined;
    data.totalMode = children.length ? itemField('total-mode').value : undefined;
    if (children.length) {
      try {
        Object.assign(data, priceForDisplay(data, state.config.baseCurrency, state.exchangeRates, state.customUnits));
      } catch (e) { return showToast(e.message); }
    }
    if (assetId) {
      updateItem(assetId, data);
    } else {
      addItem(data);
    }
    closeModal();
  });

  // Delete item
  document.getElementById('btn-item-delete').addEventListener('click', () => {
    const assetId = document.getElementById('item-id').value;
    if (!assetId) return;
    const suffix = state.currentItems.find(item => item.assetId === assetId)?.children?.length ? '及其全部子项' : '';
    if (confirm(`确定删除「${document.getElementById('item-name').value}」${suffix}？`)) {
      deleteItem(assetId);
      closeModal();
    }
  });

  // Settings close
  document.getElementById('btn-close-settings').addEventListener('click', closeSettings);
  document.getElementById('settings-overlay').addEventListener('click', closeSettings);

  // Force update PWA
  document.getElementById('btn-force-update').addEventListener('click', async () => {
    const statusEl = document.getElementById('update-status');
    statusEl.textContent = '正在更新...';
    statusEl.classList.remove('hidden');
    try {
      if ('serviceWorker' in navigator) {
        const registrations = await navigator.serviceWorker.getRegistrations();
        await Promise.all(registrations.map(r => r.unregister()));
      }
      const keys = await caches.keys();
      await Promise.all(keys.map(k => caches.delete(k)));
      // Drop the local snapshot/index cache so next load pulls fresh from GitHub.
      // Keep STORAGE_KEY (GitHub config) so the user doesn't need to reauth.
      localStorage.removeItem(CACHE_KEY);
      statusEl.textContent = '缓存已清除，正在重新加载...';
      setTimeout(() => location.reload(true), 500);
    } catch (err) {
      statusEl.textContent = `更新失败：${err.message}`;
    }
  });

  // Theme — instant apply, persisted to localStorage independently
  // of the GitHub config (so it survives logout / reauth).
  document.getElementById('settings-theme').addEventListener('change', e => {
    applyTheme(e.target.value);
  });

  // Settings currency change (live update). Fetch rates *first* so
  // that on failure we leave both `state.config.baseCurrency` and
  // `state.exchangeRates` consistent — otherwise the next render
  // would mix a new base with a stale rates table and produce
  // nonsense numbers until a hard reload.
  document.getElementById('settings-currency').addEventListener('change', async e => {
    const newBase = e.target.value;
    if (!state.config || newBase === state.config.baseCurrency) return;
    const prevBase = state.config.baseCurrency;
    try {
      const newRates = await fxApi.fetchRates(newBase);
      state.config.baseCurrency = newBase;
      state.exchangeRates = newRates;
      saveConfig(state.config);
      saveLocalCache(state.currentItems, state.snapshotIndex, newBase, state.customUnits);
      renderAll();
    } catch (err) {
      e.target.value = prevBase;
      showToast('汇率更新失败');
    }
  });

  // Settings: re-OAuth. Same flow as setup phase 1, but the callback
  // path in init() detects an existing config and just rotates the
  // token in place rather than dropping back to setup.
  document.getElementById('btn-oauth-reconnect').addEventListener('click', async () => {
    try {
      await startOAuthFlow();
    } catch (err) {
      const errEl = document.getElementById('settings-error');
      errEl.textContent = err.message || 'OAuth 启动失败';
      errEl.classList.remove('hidden');
    }
  });

  // Settings save (GitHub config)
  document.getElementById('btn-settings-save').addEventListener('click', async () => {
    const cfg = {
      token: document.getElementById('settings-token').value.trim(),
      owner: document.getElementById('settings-owner').value.trim(),
      repo: document.getElementById('settings-repo').value.trim(),
      branch: document.getElementById('settings-branch').value.trim() || 'main',
      baseCurrency: document.getElementById('settings-currency').value,
    };
    const errEl = document.getElementById('settings-error');
    errEl.classList.add('hidden');

    try {
      await githubApi.testConnection(cfg);
      saveConfig(cfg);
      closeSettings();
      showToast('配置已保存，重新加载数据...');
      await loadData();
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
    }
  });

  // Logout — clears local config + cache + any pending OAuth state and
  // drops back to the setup screen. Repo data is untouched (lives on
  // GitHub); the user can re-auth and pick the same repo to recover.
  // We don't try to revoke the GitHub token because that needs the
  // client_secret (which only the Worker has) — the hint links users
  // to GitHub's Applications page if they want to fully revoke.
  document.getElementById('btn-logout').addEventListener('click', () => {
    if (!confirm('确定退出登录？本地保存的 Token 与缓存会被清除，仓库数据不受影响。')) return;
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem(CACHE_KEY);
    sessionStorage.removeItem(OAUTH_STATE_KEY);
    state.config = null;
    state.exchangeRates = null;
    state.snapshotMeta = [];
    state.snapshotIndex = [];
    state.snapshotData = [];
    state.currentItems = [];
    state.savedItems = [];
    state.viewingSnapshot = null;
    state.customUnits = [];
    state.customUnitsSha = null;
    state.isDirty = false;
    closeSettings();
    showSetup();
    showToast('已退出登录');
  });

  // FX tooltip toggle
  document.getElementById('total-date').addEventListener('click', () => {
    const tip = document.getElementById('fx-tooltip');
    if (tip.innerHTML) tip.classList.toggle('hidden');
  });

  // Snapshot view back button
  document.getElementById('btn-snapshot-back').addEventListener('click', exitSnapshotView);

  // Historical snapshot panel & FX fix
  document.getElementById('btn-open-history').addEventListener('click', openHistoryPanel);
  document.getElementById('btn-fix-fx').addEventListener('click', fixHistoricalFx);
  document.getElementById('btn-close-history').addEventListener('click', closeHistoryPanel);
  document.getElementById('history-overlay').addEventListener('click', closeHistoryPanel);
  document.getElementById('btn-history-add-item').addEventListener('click', addHistoryRow);
  document.getElementById('btn-save-history').addEventListener('click', saveHistoricalSnapshot);

  // Snapshot management sub-panel (opens on top of settings)
  document.getElementById('btn-open-snapshots').addEventListener('click', openSnapshotsPanel);
  document.getElementById('btn-close-snapshots').addEventListener('click', closeSnapshotsPanel);
  document.getElementById('snapshots-overlay').addEventListener('click', closeSnapshotsPanel);

  // Custom unit modal
  document.getElementById('btn-add-custom-unit').addEventListener('click', () => openUnitModal(null));
  document.getElementById('btn-close-unit-modal').addEventListener('click', closeUnitModal);
  document.getElementById('unit-modal-overlay').addEventListener('click', closeUnitModal);
  document.getElementById('form-unit').addEventListener('submit', handleSaveCustomUnit);
  document.getElementById('btn-unit-delete').addEventListener('click', handleDeleteCustomUnit);

  // Setup autocomplete
  setupAutocomplete();
}

// ─── Historical Snapshot ─────────────────────────────────────────────────────

let historyItems = []; // temp items for the history panel

function openHistoryPanel() {
  const panel = document.getElementById('panel-history');
  panel.classList.remove('hidden');
  document.getElementById('history-date').value = '';
  document.getElementById('history-error').classList.add('hidden');
  // Pre-populate with current asset list as a starting point
  historyItems = state.currentItems.map(item => ({
    assetName: item.assetName,
    currency: item.currency,
    amount: 0,
  }));
  if (historyItems.length === 0) addHistoryRow();
  renderHistoryItems();
}

function closeHistoryPanel() {
  document.getElementById('panel-history').classList.add('hidden');
}

function addHistoryRow() {
  historyItems.push({ assetName: '', currency: state.config?.baseCurrency || 'CNY', amount: 0 });
  renderHistoryItems();
}

function removeHistoryRow(idx) {
  historyItems.splice(idx, 1);
  renderHistoryItems();
}

function renderHistoryItems() {
  const list = document.getElementById('history-items-list');

  list.innerHTML = historyItems.map((item, i) => {
    const isUnit = isCustomUnitCode(item.currency);
    return `
    <div class="history-item-row">
      <input type="text" placeholder="资产名称" value="${escHtml(item.assetName)}" data-idx="${i}" data-field="assetName">
      <select data-idx="${i}" data-field="currency">
        ${currencyOptionsHtml(item.currency)}
      </select>
      <input type="number" placeholder="${isUnit ? '数量' : '金额'}" step="0.01" min="0" value="${item.amount || ''}" data-idx="${i}" data-field="amount">
      <button type="button" class="btn-remove-row" data-idx="${i}">&times;</button>
    </div>`;
  }).join('');

  // Bind input changes
  list.querySelectorAll('input, select').forEach(el => {
    el.addEventListener('change', () => {
      const idx = parseInt(el.dataset.idx);
      const field = el.dataset.field;
      historyItems[idx][field] = field === 'amount' ? (parseFloat(el.value) || 0) : el.value;
      updateHistoryTotal();
    });
  });

  // Bind remove buttons
  list.querySelectorAll('.btn-remove-row').forEach(btn => {
    btn.addEventListener('click', () => removeHistoryRow(parseInt(btn.dataset.idx)));
  });

  updateHistoryTotal();
}

function updateHistoryTotal() {
  const base = state.config?.baseCurrency || 'CNY';
  let total = 0;
  for (const item of historyItems) {
    total += convertToBase(item.amount, item.currency, base, state.exchangeRates, state.customUnits);
  }
  const el = document.getElementById('history-total');
  const count = historyItems.filter(i => i.assetName && i.amount > 0).length;
  const hasMultiCurrency = new Set(historyItems.map(i => i.currency)).size > 1;
  el.textContent = `共 ${count} 项 · 合计 ${formatAmountCompact(total, base)}` +
    (hasMultiCurrency ? '（保存时将使用历史汇率）' : '');
}

async function saveHistoricalSnapshot() {
  const dateInput = document.getElementById('history-date');
  const btn = document.getElementById('btn-save-history');
  const textEl = document.getElementById('btn-history-text');
  const errEl = document.getElementById('history-error');
  errEl.classList.add('hidden');

  const dateStr = dateInput.value;
  if (!dateStr) { errEl.textContent = '请选择日期'; errEl.classList.remove('hidden'); return; }
  if (dateStr > today()) { errEl.textContent = '不能选择未来日期'; errEl.classList.remove('hidden'); return; }
  if (!state.config) { errEl.textContent = '请先配置 GitHub'; errEl.classList.remove('hidden'); return; }

  // Filter valid items
  const validItems = historyItems.filter(i => i.assetName.trim() && i.amount > 0);
  if (validItems.length === 0) { errEl.textContent = '请至少添加一条资产'; errEl.classList.remove('hidden'); return; }

  if (state.snapshotIndex.some(e => e.date === dateStr)) {
    errEl.textContent = `${dateStr} 已存在快照`;
    errEl.classList.remove('hidden');
    return;
  }

  btn.disabled = true;
  textEl.textContent = '拉取历史汇率...';

  try {
    const base = state.config.baseCurrency;

    // Fetch historical exchange rates for the specified date
    const historicalRates = await fxApi.fetchRates(base, dateStr);

    textEl.textContent = '保存中...';

    const units = state.customUnits || [];
    const processedItems = validItems.map(item => {
      const valueInBase = convertToBase(item.amount, item.currency, base, historicalRates, units);
      const fxRate = item.amount ? valueInBase / item.amount : 1;
      return {
        assetId: uuid(),
        assetName: item.assetName.trim(),
        category: '其他',
        currency: item.currency,
        amount: item.amount,
        notes: '',
        fxRateToBase: fxRate,
        valueInBase,
      };
    });

    const totalInBase = processedItems.reduce((sum, i) => sum + i.valueInBase, 0);
    const usedCodes = new Set(validItems.map(i => i.currency));
    const referencedUnits = units.filter(u => usedCodes.has(u.code))
      .map(u => ({ code: u.code, name: u.name, unitPrice: u.unitPrice, priceCurrency: u.priceCurrency }));
    const snapshot = {
      version: 1,
      id: uuid(),
      snapshotDate: dateStr,
      createdAt: new Date().toISOString(),
      baseCurrency: base,
      fxDate: historicalRates.date,
      items: processedItems,
      customUnits: referencedUnits,
      totalInBase,
    };
    const filename = `${dateStr}_${snapshot.id}.json`;

    await githubApi.saveSnapshot(state.config, snapshot);

    const newEntry = { date: dateStr, totalInBase, baseCurrency: base, filename };
    const updatedIndex = [...state.snapshotIndex, newEntry]
      .sort((a, b) => a.date.localeCompare(b.date));
    await githubApi.saveIndex(state.config, updatedIndex);

    state.snapshotIndex = updatedIndex;
    saveLocalCache(state.currentItems, state.snapshotIndex, state.config.baseCurrency);

    closeHistoryPanel();
    showToast(`历史快照 ${dateStr} 已保存 ✓`);
    renderAll();
  } catch (err) {
    errEl.textContent = `保存失败：${err.message}`;
    errEl.classList.remove('hidden');
    console.error(err);
  } finally {
    btn.disabled = false;
    textEl.textContent = '保存快照';
  }
}

// ─── Custom Units Management ─────────────────────────────────────────────────

function renderCustomUnitsList() {
  const container = document.getElementById('custom-units-list');
  if (!container) return;
  const units = state.customUnits || [];

  if (units.length === 0) {
    container.innerHTML = '<p class="custom-units-empty">暂无自定义单位</p>';
    return;
  }

  container.innerHTML = units.map(u => `
    <div class="custom-unit-row" data-code="${escHtml(u.code)}">
      <div class="custom-unit-info">
        <span class="custom-unit-name">${escHtml(u.name)} <span class="custom-unit-code">${escHtml(u.code)}</span></span>
        <span class="custom-unit-price">1 = ${Number(u.unitPrice).toLocaleString('zh-CN', { maximumFractionDigits: 4 })} ${escHtml(u.priceCurrency)}</span>
      </div>
      <button class="btn-edit-unit" data-code="${escHtml(u.code)}">编辑</button>
    </div>
  `).join('');

  container.querySelectorAll('.btn-edit-unit').forEach(btn => {
    btn.addEventListener('click', () => openUnitModal(btn.dataset.code));
  });
}

function openUnitModal(code) {
  const modal = document.getElementById('modal-unit');
  const sel = document.getElementById('unit-price-currency');
  // Populate price-currency select with real currencies only
  sel.innerHTML = REAL_CURRENCIES.map(c =>
    `<option value="${c}">${c} — ${CURRENCY_NAMES[c] || c}</option>`
  ).join('');

  document.getElementById('unit-error').classList.add('hidden');

  if (code) {
    const unit = findCustomUnit(code);
    if (!unit) return;
    document.getElementById('modal-unit-title').textContent = '编辑自定义单位';
    document.getElementById('unit-original-code').value = unit.code;
    document.getElementById('unit-code').value = unit.code;
    document.getElementById('unit-name').value = unit.name;
    document.getElementById('unit-price').value = unit.unitPrice;
    document.getElementById('unit-price-currency').value = unit.priceCurrency;
    document.getElementById('btn-unit-delete').classList.remove('hidden');
  } else {
    document.getElementById('modal-unit-title').textContent = '添加自定义单位';
    document.getElementById('unit-original-code').value = '';
    document.getElementById('unit-code').value = '';
    document.getElementById('unit-name').value = '';
    document.getElementById('unit-price').value = '';
    document.getElementById('unit-price-currency').value = state.config?.baseCurrency || 'USD';
    document.getElementById('btn-unit-delete').classList.add('hidden');
  }

  modal.classList.remove('hidden');
  setTimeout(() => document.getElementById('unit-code').focus(), 100);
}

function closeUnitModal() {
  document.getElementById('modal-unit').classList.add('hidden');
}

async function persistCustomUnits(units) {
  if (!state.config) throw new Error('请先配置 GitHub');
  const newSha = await githubApi.saveCustomUnits(state.config, units, state.customUnitsSha);
  state.customUnits = units;
  if (newSha) state.customUnitsSha = newSha;
  populateCurrencySelects();
  saveLocalCache(state.currentItems, state.snapshotIndex, state.config.baseCurrency);
}

async function handleSaveCustomUnit(e) {
  e.preventDefault();
  const errEl = document.getElementById('unit-error');
  errEl.classList.add('hidden');

  const originalCode = document.getElementById('unit-original-code').value;
  const code = document.getElementById('unit-code').value.trim().toUpperCase();
  const name = document.getElementById('unit-name').value.trim();
  const unitPrice = parseFloat(document.getElementById('unit-price').value);
  const priceCurrency = document.getElementById('unit-price-currency').value;

  if (!/^[A-Z0-9_]{1,20}$/.test(code)) {
    errEl.textContent = '代码只能包含字母数字下划线（≤20 字符）';
    errEl.classList.remove('hidden');
    return;
  }
  if (REAL_CURRENCIES.includes(code)) {
    errEl.textContent = `代码不能与真实币种 ${code} 冲突`;
    errEl.classList.remove('hidden');
    return;
  }
  if (!(unitPrice > 0)) {
    errEl.textContent = '单价必须大于 0';
    errEl.classList.remove('hidden');
    return;
  }

  const isEdit = !!originalCode;
  const others = (state.customUnits || []).filter(u => u.code !== originalCode);
  if (others.some(u => u.code === code)) {
    errEl.textContent = `已存在相同代码 ${code}`;
    errEl.classList.remove('hidden');
    return;
  }

  const newUnits = [...others, { code, name, unitPrice, priceCurrency }]
    .sort((a, b) => a.code.localeCompare(b.code));

  const btn = document.getElementById('btn-unit-save');
  btn.disabled = true;
  btn.textContent = '保存中...';
  try {
    await persistCustomUnits(newUnits);
    // If renamed, propagate code change to current items.
    if (isEdit && originalCode !== code) {
      let touched = false;
      state.currentItems.flatMap(it => [it, ...(it.children || [])]).forEach(it => {
        if (it.currency === originalCode) { it.currency = code; touched = true; }
      });
      if (touched) markDirty();
    }
    closeUnitModal();
    renderCustomUnitsList();
    renderAll();
    showToast('已保存 ✓');
  } catch (err) {
    errEl.textContent = `保存失败：${err.message}`;
    errEl.classList.remove('hidden');
  } finally {
    btn.disabled = false;
    btn.textContent = '保存';
  }
}

async function handleDeleteCustomUnit() {
  const code = document.getElementById('unit-original-code').value;
  if (!code) return;

  const usedByCurrent = state.currentItems.some(i => i.currency === code || i.children?.some(c => c.currency === code));
  if (usedByCurrent) {
    if (!confirm(`仍有当前资产使用「${code}」。删除后这些资产将无法估值，确定继续？`)) return;
  } else {
    if (!confirm(`删除自定义单位「${code}」？历史快照不受影响。`)) return;
  }

  const newUnits = (state.customUnits || []).filter(u => u.code !== code);
  const btn = document.getElementById('btn-unit-delete');
  btn.disabled = true;
  btn.textContent = '删除中...';
  try {
    await persistCustomUnits(newUnits);
    closeUnitModal();
    renderCustomUnitsList();
    renderAll();
    showToast('已删除 ✓');
  } catch (err) {
    showToast(`删除失败：${err.message}`, 4000);
  } finally {
    btn.disabled = false;
    btn.textContent = '删除此单位';
  }
}

// ─── Snapshot Management ─────────────────────────────────────────────────────

function renderSnapshotManageList() {
  const container = document.getElementById('snapshot-manage-list');
  const index = state.snapshotIndex;
  const base = state.config?.baseCurrency || 'CNY';

  if (!index || index.length === 0) {
    container.innerHTML = '<p class="snapshot-manage-empty">暂无快照</p>';
    return;
  }

  container.innerHTML = index.map((entry, i) => `
    <div class="snapshot-manage-row">
      <div class="snapshot-manage-info">
        <span class="snapshot-manage-date">${escHtml(entry.date)}</span>
        <span class="snapshot-manage-total">${formatAmountCompact(entry.totalInBase, entry.baseCurrency || base)}</span>
      </div>
      <button class="btn-trash" data-idx="${i}" data-filename="${escHtml(entry.filename)}" data-date="${escHtml(entry.date)}">删除</button>
    </div>
  `).join('');

  container.querySelectorAll('.btn-trash').forEach(btn => {
    btn.addEventListener('click', () => handleDeleteSnapshot(btn));
  });
}

async function handleDeleteSnapshot(btn) {
  const filename = btn.dataset.filename;
  const date = btn.dataset.date;
  if (!confirm(`确定删除 ${date} 的快照？\n文件会移至 trash 文件夹`)) return;

  btn.disabled = true;
  btn.textContent = '删除中...';

  try {
    // Get file metadata (need sha and content)
    const meta = await githubApi.getFileMeta(state.config, `snapshots/${filename}`);
    if (!meta) throw new Error('快照文件不存在');

    // Move to trash (copy content, then delete original)
    await githubApi.moveToTrash(state.config, filename, meta.content.replace(/\s/g, ''), meta.sha);

    // Update index
    const updatedIndex = state.snapshotIndex.filter(e => e.filename !== filename);
    await githubApi.saveIndex(state.config, updatedIndex);

    state.snapshotIndex = updatedIndex;
    saveLocalCache(state.currentItems, state.snapshotIndex, state.config.baseCurrency);

    showToast(`快照 ${date} 已移至回收站 ✓`);
    renderSnapshotManageList();
    renderAll();
  } catch (err) {
    showToast(`删除失败：${err.message}`, 4000);
    btn.disabled = false;
    btn.textContent = '删除';
    console.error(err);
  }
}

async function fixHistoricalFx() {
  const btn = document.getElementById('btn-fix-fx');
  const textEl = document.getElementById('btn-fix-fx-text');
  const progressEl = document.getElementById('fix-fx-progress');

  if (!state.config) { showToast('请先配置 GitHub'); return; }
  const index = state.snapshotIndex;
  if (!index || index.length === 0) { showToast('没有快照需要矫正'); return; }
  if (!confirm(`将对 ${index.length} 个快照重新拉取历史汇率并更新，确定继续？`)) return;

  btn.disabled = true;
  progressEl.classList.remove('hidden');
  const updatedIndex = [];

  try {
    for (let i = 0; i < index.length; i++) {
      const entry = index[i];
      progressEl.textContent = `(${i + 1}/${index.length}) 处理 ${entry.date}...`;
      textEl.textContent = `矫正中 ${i + 1}/${index.length}`;

      // 1. Fetch the snapshot file
      const meta = await githubApi.getFileMeta(state.config, `snapshots/${entry.filename}`);
      if (!meta) {
        updatedIndex.push(entry);
        continue;
      }
      const snapshot = JSON.parse(decodeURIComponent(escape(atob(meta.content.replace(/\s/g, '')))));

      // 2. Fetch historical rates for that date
      const base = snapshot.baseCurrency;
      const historicalRates = await fxApi.fetchRates(base, entry.date);

      // 3. Recalculate each item — use the snapshot's embedded customUnits so
      //    custom-unit valuations are recomputed from frozen unit prices + new FX.
      const snapUnits = snapshot.customUnits || [];
      let changed = false;
      for (const item of snapshot.items) {
        const priced = priceForDisplay(item, base, historicalRates, snapUnits);
        if (JSON.stringify(priced) !== JSON.stringify(item)) changed = true;
        Object.assign(item, priced);
      }

      if (changed) {
        snapshot.totalInBase = snapshot.items.reduce((sum, it) => sum + it.valueInBase, 0);
        snapshot.fxDate = historicalRates.date;

        // 4. Update the file on GitHub
        const content = JSON.stringify(snapshot, null, 2);
        await githubApi.updateFile(
          state.config,
          `snapshots/${entry.filename}`,
          content,
          meta.sha,
          `fix-fx: ${entry.date}`
        );

        updatedIndex.push({
          ...entry,
          totalInBase: snapshot.totalInBase,
        });
      } else {
        updatedIndex.push(entry);
      }
    }

    // 5. Update index.json
    progressEl.textContent = '更新 index.json...';
    await githubApi.saveIndex(state.config, updatedIndex);

    state.snapshotIndex = updatedIndex;
    saveLocalCache(state.currentItems, state.snapshotIndex, state.config.baseCurrency);

    progressEl.textContent = '全部完成 ✓';
    showToast('历史汇率矫正完成 ✓');
    renderSnapshotManageList();
    renderAll();
  } catch (err) {
    showToast(`矫正失败：${err.message}`, 4000);
    progressEl.textContent = `出错：${err.message}`;
    console.error(err);
  } finally {
    btn.disabled = false;
    textEl.textContent = '矫正历史汇率';
  }
}

// ─── HTML escaping ────────────────────────────────────────────────────────────

function escHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ─── Init ─────────────────────────────────────────────────────────────────────

// Run a parsed OAuth result: rotate the token in place when a repo is already
// configured, otherwise drop into setup phase 2 with the login pre-filled.
// Shared by the web boot path (init) and the native appUrlOpen path.
async function handleOAuthCallback(oauthResult) {
  if (oauthResult.error) {
    showSetup();
    showSetupAuthError(oauthResult.error);
    return;
  }
  try {
    const user = await fetchAuthenticatedUser(oauthResult.token);
    const existing = loadConfig();
    if (existing && existing.owner && existing.repo) {
      saveConfig({ ...existing, token: oauthResult.token });
      showDashboard();
      showToast('GitHub Token 已更新');
      // Pre-populate from cache so the UI isn't blank while GitHub loads
      const cache = loadLocalCache();
      if (cache) {
        state.currentItems = cache.items.map(i => ({ ...i }));
        state.savedItems = cache.items.map(i => ({ ...i }));
        state.snapshotIndex = cache.snapshotIndex || [];
        state.customUnits = cache.customUnits || [];
        populateCurrencySelects();
        renderAll();
      }
      await loadData();
      return;
    }
    // First-time: jump straight into phase 2 of setup.
    document.getElementById('screen-setup').classList.remove('hidden');
    document.getElementById('screen-dashboard').classList.add('hidden');
    showSetupConfigPhase(oauthResult.token, { login: user.login, avatar_url: user.avatar_url });
  } catch (err) {
    showSetup();
    showSetupAuthError(err.message || 'GitHub 认证失败');
  }
}

// Native only: catch the assetall://oauth#… redirect the Worker sends after
// GitHub consent, and run it through the same handler as the web flow.
function setupNativeOAuth() {
  if (!isNativePlatform()) return;
  const app = capPlugin('App');
  if (!app) return;
  app.addListener('appUrlOpen', async (event) => {
    const url = (event && event.url) || '';
    const hashIdx = url.indexOf('#');
    if (hashIdx === -1) return;
    const result = parseOAuthCallbackFragment(url.slice(hashIdx + 1));
    if (!result) return;
    const browser = capPlugin('Browser');
    if (browser) { try { await browser.close(); } catch { /* already dismissed */ } }
    await handleOAuthCallback(result);
  });
}

// ─── OTA (Capgo, self-hosted via GitHub) ──────────────────────────────────────
// Native only. The baked-in bundle is the floor; on launch we ask the hosted
// version.json whether a newer web bundle exists and, if so, download + stage it
// (it activates on the next cold start, never mid-session). Bundles are GitHub
// Release assets (ota-<version>/bundle.zip) — no Capgo cloud, no zip blobs in git.
const OTA_VERSION_URL = 'https://assets.lfkdsk.org/version.json';
const otaBundleUrl = (v) => `https://github.com/lfkdsk/asset-all/releases/download/ota-${v}/bundle.zip`;

async function runOtaUpdate() {
  if (!isNativePlatform()) return;
  const updater = capPlugin('CapacitorUpdater');
  if (!updater) return;
  try {
    const res = await fetch(OTA_VERSION_URL, { cache: 'no-store' });
    if (!res.ok) return;
    const remote = await res.json();
    const wanted = remote && remote.version;
    if (!wanted) return;
    const cur = await updater.current();
    if (cur && cur.bundle && cur.bundle.version === wanted) return; // already current
    const have = await updater.list();
    const already = have && have.bundles && have.bundles.find(b => b.version === wanted);
    const bundle = already || await updater.download({ url: otaBundleUrl(wanted), version: wanted });
    await updater.set({ id: bundle.id }); // applies on next cold start
  } catch (e) {
    console.warn('OTA update skipped:', e && e.message);
  }
}

async function init() {
  bindEvents();
  await hydrateSecureToken();
  setupNativeOAuth();

  // Native: confirm the running bundle is healthy (Capgo rollback guard) and
  // kick off a background OTA check — fire-and-forget, never blocks the UI.
  if (isNativePlatform()) {
    const updater = capPlugin('CapacitorUpdater');
    if (updater) updater.notifyAppReady().catch(() => {});
    runOtaUpdate();
  }

  // OAuth callback handling. Web: the result arrives as a URL fragment on this
  // boot. Native: it arrives later via appUrlOpen, so this is null there.
  //   1) First-time setup — no existing config; advance to phase 2.
  //   2) Settings → Reconnect — existing config; swap the token in place.
  const oauthResult = consumeOAuthCallback();
  if (oauthResult) {
    await handleOAuthCallback(oauthResult);
    return;
  }

  const config = loadConfig();
  if (!config || !config.token || !config.owner || !config.repo) {
    showSetup();
    return;
  }
  state.config = config;
  showDashboard();

  // Pre-populate from cache so the UI isn't blank while GitHub loads
  const cache = loadLocalCache();
  if (cache) {
    state.currentItems = cache.items.map(i => ({ ...i }));
    state.savedItems = cache.items.map(i => ({ ...i }));
    state.snapshotIndex = cache.snapshotIndex || [];
    state.customUnits = cache.customUnits || [];
    populateCurrencySelects();
    renderAll();
  }

  await loadData();
}

document.addEventListener('DOMContentLoaded', init);

// Register Service Worker for PWA (web only). Inside the native shell the
// assets are served locally and updates arrive via Capgo, so a SW would just
// fight the OTA bundle swap.
if (!isNativePlatform() && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' })
    .then(reg => {
      // Check for updates on every page load
      reg.update();
      // When a new SW is waiting, activate it immediately
      reg.addEventListener('updatefound', () => {
        const newWorker = reg.installing;
        if (!newWorker) return;
        newWorker.addEventListener('statechange', () => {
          if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
            newWorker.postMessage('skipWaiting');
          }
        });
      });
    })
    .catch(err => console.warn('SW registration failed:', err));
  // Reload when a new SW takes control
  navigator.serviceWorker.addEventListener('controllerchange', () => location.reload());
}
