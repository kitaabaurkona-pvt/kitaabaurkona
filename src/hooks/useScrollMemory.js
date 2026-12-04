import { useEffect, useLayoutEffect, useRef } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';

// Remembers how far down each page in the history was scrolled. Going back (or
// forward) returns to that exact spot; opening a new page starts at the top. Changing
// filters on the same page (which replaces the address) keeps the place.
//
// Positions are kept per history entry for this tab (sessionStorage), so they also
// survive a reload. An entry is its history key and its page: every page opened by typing
// its address (or from another site) gets the same key ("default"), so the key alone
// would carry one page's position over to the next. Pages draw from cached data (useAsync keys), so the content is
// already the right height when the position is restored; if it is still growing, the
// restore keeps trying for a moment and stops as soon as the visitor scrolls themselves.

const STORAGE_KEY = 'kitaab_scroll_v2';
const MAX_ENTRIES = 60;
const positions = new Map();
// How each entry was reached, for "Continue shopping" on the cart page.
const arrivals = new Map();
// The page on screen in the store layout (null while it is not mounted, e.g. on sign-in).
let shownPath = null;

try {
  const saved = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? '[]');
  if (Array.isArray(saved)) {
    for (const [key, y] of saved.slice(-MAX_ENTRIES)) {
      if (typeof key === 'string' && Number.isFinite(y) && y >= 0) positions.set(key, y);
    }
  }
} catch {
  // Storage can be unavailable; positions are then remembered for this page load only.
}

function persist() {
  while (positions.size > MAX_ENTRIES) positions.delete(positions.keys().next().value);
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify([...positions]));
  } catch {
    // ignore
  }
}

function record(key, y) {
  positions.delete(key);
  positions.set(key, Math.max(0, Math.round(y)));
}

const scrollToY = (y) => window.scrollTo({ top: y, left: 0, behavior: 'instant' });

// After the position is reached it is held a little longer, while loading placeholders
// (.skeleton) are still on the page, and again each time the page changes height: on a
// reload the book list replaces its placeholders about a second later, and the browser's
// scroll anchoring would otherwise carry the page along with it. Anchoring is paused
// meanwhile. Any scroll, tap or key press by the visitor ends the hold at once.
const HOLD_MS = 400;
const GIVE_UP_MS = 5000;
const loading = () => document.querySelector('.skeleton') !== null;

function restore(y) {
  let stopped = false;
  let frame = 0;
  let reached = null;
  const started = performance.now();
  const root = document.documentElement;
  let height = root.scrollHeight;
  const anchoring = root.style.overflowAnchor;
  root.style.overflowAnchor = 'none';
  const inputs = ['wheel', 'touchstart', 'keydown', 'pointerdown'];
  const stop = () => {
    if (stopped) return;
    stopped = true;
    cancelAnimationFrame(frame);
    root.style.overflowAnchor = anchoring;
    inputs.forEach((name) => window.removeEventListener(name, stop));
  };
  inputs.forEach((name) => window.addEventListener(name, stop, { passive: true }));
  const attempt = () => {
    if (stopped) return;
    const max = Math.max(0, root.scrollHeight - window.innerHeight);
    const target = Math.min(y, max);
    if (Math.abs(window.scrollY - target) >= 1) scrollToY(target);
    const now = performance.now();
    if (root.scrollHeight !== height || loading()) {
      height = root.scrollHeight;
      reached = null;
    }
    if (reached === null && max >= y) reached = now;
    if ((reached !== null && now - reached > HOLD_MS) || now - started > GIVE_UP_MS) stop();
    else frame = requestAnimationFrame(attempt);
  };
  attempt();
  return stop;
}

// The page the current entry was opened from, when it was opened with a normal link
// (so the browser's previous entry is that page). Null otherwise.
export function previousPage(key) {
  return arrivals.get(key) ?? null;
}

export function useScrollMemory() {
  const { key, pathname } = useLocation();
  const type = useNavigationType();
  const entry = `${key} ${pathname}`;
  const current = useRef(entry);

  // Noted while rendering (the layout renders before the page inside it), so the cart
  // page can already read it. Writing it again on a second render changes nothing.
  if (type === 'PUSH' && shownPath && shownPath !== pathname && !arrivals.has(key)) {
    arrivals.set(key, shownPath);
    while (arrivals.size > MAX_ENTRIES) arrivals.delete(arrivals.keys().next().value);
  }

  useLayoutEffect(() => {
    if ('scrollRestoration' in window.history) window.history.scrollRestoration = 'manual';
    return () => {
      shownPath = null;
    };
  }, []);

  // Place the page: back/forward restores, a new page starts at the top.
  useLayoutEffect(() => {
    const from = shownPath;
    current.current = entry;
    shownPath = pathname;
    if (type === 'POP' && positions.has(entry)) return restore(positions.get(entry));
    if (type === 'REPLACE' && from === pathname) return undefined;
    if (from !== pathname || type === 'PUSH') scrollToY(0);
    return undefined;
  }, [entry, pathname, type]);

  // Note the position of this entry as the visitor scrolls.
  useEffect(() => {
    // A scroll caused by the next page replacing this one is not this page's position.
    const onScroll = () => {
      if (current.current === entry) record(entry, window.scrollY);
    };
    const onHide = () => {
      if (current.current === entry) record(entry, window.scrollY);
      persist();
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('pagehide', onHide);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('pagehide', onHide);
      persist();
    };
  }, [entry]);
}
