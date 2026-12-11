// Where a customer came from, for GoKwik's checkout (initCheckout fields ad_source,
// landing_page and origin_referrer), so GoKwik's dashboard and abandoned-cart data show
// which campaign brought each order.
//
// Saved in this browser when a visit starts. A visit that arrives with utm_ parameters
// replaces what was saved before (the latest campaign wins); a visit without them keeps
// the saved campaign, or, when nothing is saved yet, saves its own landing page. Saved
// details are dropped after 30 days.

const KEY = 'kak-attribution';
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'];

function storage() {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function read(now) {
  try {
    const saved = JSON.parse(storage()?.getItem(KEY) ?? 'null');
    if (!saved || typeof saved !== 'object' || !(now - Number(saved.at) < MAX_AGE_MS)) return null;
    return saved;
  } catch {
    return null;
  }
}

// The referring page, only when it is another site (moving around our own pages is not
// a source).
function outsideReferrer(referrer, host) {
  try {
    const url = new URL(referrer);
    return /^https?:$/.test(url.protocol) && url.host !== host ? url.href.slice(0, 500) : '';
  } catch {
    return '';
  }
}

// Runs once when the site starts (main.jsx), before the router changes the address.
export function captureAttribution({ location = window.location, referrer = document.referrer, now = Date.now() } = {}) {
  try {
    const params = new URLSearchParams(location.search);
    const utm = {};
    for (const key of UTM_KEYS) {
      const value = (params.get(key) ?? '').trim().slice(0, 200);
      if (value) utm[key] = value;
    }
    const hasUtm = Object.keys(utm).length > 0;
    if (!hasUtm && read(now)) return;
    const entry = { utm, landing: location.href.slice(0, 500), referrer: outsideReferrer(referrer, location.host), at: now };
    storage()?.setItem(KEY, JSON.stringify(entry));
  } catch {
    // no storage (private mode, blocked): checkout simply goes without these details
  }
}

// The fields for GoKwik's initCheckout, leaving out any that are empty.
export function checkoutAttribution(now = Date.now()) {
  const saved = read(now);
  if (!saved) return {};
  const utm = Object.entries(saved.utm ?? {}).filter(([key, value]) => UTM_KEYS.includes(key) && typeof value === 'string' && value);
  const out = {};
  if (utm.length) out.ad_source = `?${utm.map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join('&')}`;
  if (typeof saved.landing === 'string' && saved.landing) out.landing_page = saved.landing;
  if (typeof saved.referrer === 'string' && saved.referrer) out.origin_referrer = saved.referrer;
  return out;
}
