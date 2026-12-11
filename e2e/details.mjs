// Browser checks for delivery details and "Order confirmed": logging in and browsing never
// ask for anything; checkout asks for the name, mobile and address, the order opens the
// "Order confirmed" page, and the details are saved on the customer's account so the
// next checkout and My Account start from them. Also the refund of a cancelled order.
// Builds the store into e2e/shots/details-build (gitignored), serves it with the real
// security headers and clicks through in Chrome. Supabase is fake-supabase.mjs (the real
// schema.sql in PGlite).
// Run: node e2e/details.mjs      Screenshots go to e2e/shots/.

import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { createBackend, fetchPublicBooks, handleAuth, handleRest, USERS } from './fake-supabase.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const SHOTS = path.join(ROOT, 'e2e', 'shots');
const VITE = path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
fs.mkdirSync(SHOTS, { recursive: true });

const results = [];
const check = (name, ok, detail = '') => {
  results.push(Boolean(ok));
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  -> ${String(detail).slice(0, 300)}`}`);
};
const section = (title) => console.log(`\n-- ${title}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': 'content-range, range' };

const PORT = 5208;
const BASE = `http://localhost:${PORT}`;
console.log('Building the store…');
const outDir = path.join(SHOTS, 'details-build');
const built = spawnSync(process.execPath, [VITE, 'build', '--outDir', outDir, '--emptyOutDir'], { cwd: ROOT, encoding: 'utf8' });
if (built.status !== 0) {
  console.error(built.stdout, built.stderr);
  process.exit(1);
}
const preview = spawn(process.execPath, [VITE, 'preview', '--outDir', outDir, '--port', String(PORT), '--strictPort'], { cwd: ROOT, stdio: 'ignore' });
for (let i = 0; i < 50; i++) {
  try {
    await fetch(BASE);
    break;
  } catch {
    await sleep(200);
  }
}

// Two new customers who signed up with only a name (no mobile or address yet).
const NEW = {
  'new1@example.com': '33333333-3333-4333-8333-333333333333',
  'new2@example.com': '44444444-4444-4444-8444-444444444444',
  'new3@example.com': '55555555-5555-4555-8555-555555555555',
};
const db = await createBackend({ schemaPath: path.join(ROOT, 'supabase', 'schema.sql'), books: await fetchPublicBooks(path.join(ROOT, '.env.local')) });
// Added after the fake backend has given its own accounts saved details.
for (const [email, id] of Object.entries(NEW)) {
  USERS[email] = { id, password: 'new-pass-1', meta: { full_name: 'Meera Joshi' } };
  await db.query('insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)', [id, email, USERS[email].meta]);
}
const row = async (id) => (await db.query('select full_name, phone, address, city, state, pincode from public.users where id = $1', [id])).rows[0];

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });
async function newPage({ width = 1280, height = 900 } = {}) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width, height });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/Failed to load resource|DevTools/.test(m.text())) errors.push(m.text());
  });
  await page.setRequestInterception(true);
  page.on('request', async (req) => {
    const url = new URL(req.url());
    if (!url.hostname.endsWith('.supabase.co')) return req.continue();
    if (req.method() === 'OPTIONS') return req.respond({ status: 204, headers: CORS });
    if (url.pathname.startsWith('/functions/v1/')) return req.respond({ status: 200, headers: { ...CORS, 'content-type': 'application/json' }, body: '{"ok":true,"data":{"deliverable":true,"cod":true}}' });
    const input = { method: req.method(), url, headers: req.headers(), body: req.postData() };
    const r = url.pathname.startsWith('/auth/v1/') ? handleAuth(input) : await handleRest(db, input);
    return req.respond({ status: r.status, headers: { ...CORS, 'content-type': 'application/json', ...(r.headers || {}) }, body: r.body ?? '' });
  });
  return { page, ctx, errors };
}
const goto = (page, p) => page.goto(`${BASE}${p}`, { waitUntil: 'domcontentloaded' });
const waitFor = (page, fn, ms = 8000, ...args) => page.waitForFunction(fn, { timeout: ms }, ...args).then(() => true).catch(() => false);
const waitSel = (page, sel, ms = 10000) => page.waitForSelector(sel, { timeout: ms }).then(() => true).catch(() => false);
const at = (page, p, ms = 10000) => waitFor(page, (want) => location.pathname === want, ms, p);
const value = (page, sel) => page.$eval(sel, (e) => e.value);
async function typeInto(page, selector, text) {
  await page.$eval(selector, (e) => e.select?.());
  await page.keyboard.press('Backspace');
  await page.type(selector, text);
}
async function logIn(page, email, password, from = '/sign-in') {
  await goto(page, from);
  await waitSel(page, '#email');
  await typeInto(page, '#email', email);
  await typeInto(page, '#password', password);
  await page.click('button[type=submit]');
}
async function fillDetails(page) {
  await typeInto(page, '#ship-phone', '9812300001');
  await typeInto(page, '#ship-address', '22 Fateh Sagar Road, Near Moti Magri');
  await typeInto(page, '#ship-city', 'Udaipur');
  await page.select('#ship-state', 'Rajasthan');
  await typeInto(page, '#ship-pincode', '313004');
}

const firstBook = async () => (await db.query('select id::text from public.books where is_visible and stock_quantity > 2 order by id limit 1')).rows[0].id;
async function addToCart(page, book) {
  await goto(page, `/books/${book}`);
  await waitFor(page, (b) => location.pathname === `/books/${b}` && [...document.querySelectorAll('main button')].some((x) => /Add to cart/.test(x.textContent)), 10000, book);
  await page.$$eval('main button', (bs) => bs.find((x) => /Add to cart/.test(x.textContent)).click());
  await waitFor(page, () => /[1-9]/.test(document.querySelector('.cart-button')?.textContent ?? ''), 5000);
}

try {
  section('A new customer logs in and shops');
  {
    const { page, ctx, errors } = await newPage();
    const id = NEW['new1@example.com'];
    await logIn(page, 'new1@example.com', 'new-pass-1');
    check('logging in goes to the store, with no details form', await at(page, '/'));
    await sleep(800);
    check('...and stays there', await page.evaluate(() => location.pathname === '/'));
    const book = await firstBook();
    await addToCart(page, book);
    check('other store pages open without asking for details', await page.evaluate((b) => location.pathname === `/books/${b}`, book));
    check('...and nothing is saved yet', (await row(id)).city === null);
    await goto(page, '/checkout');
    check('checkout asks for the details on the checkout page itself', (await waitFor(page, () => location.pathname === '/checkout' && !!document.querySelector('#ship-name'), 10000)));
    check('...with the name from sign-up already filled in', (await value(page, '#ship-name')) === 'Meera Joshi');
    await page.screenshot({ path: path.join(SHOTS, 'details-new-1280.png'), fullPage: true });
    const placeOrder = () => page.$$eval('button[type=submit]', (bs) => bs.find((b) => /Place order/.test(b.textContent)).click());
    await placeOrder();
    check('ordering with the mobile missing is refused', (await waitFor(page, () => /valid 10-digit mobile/.test(document.body.innerText))) && (await page.evaluate(() => document.activeElement?.id)) === 'ship-phone');
    check('...and nothing is saved', (await row(id)).city === null);
    await fillDetails(page);
    await sleep(600);
    await placeOrder();
    check('placing the order opens "Order confirmed"', await waitFor(page, () => /^\/orders\/[0-9a-f-]{36}\/confirmed$/.test(location.pathname), 15000));
    const shots = [[300, 'drop'], [1250, 'close'], [2400, 'travel'], [4200, 'done']];
    let waited = 0;
    for (const [at_, name] of shots) {
      await sleep(at_ - waited);
      waited = at_;
      await page.screenshot({ path: path.join(SHOTS, `order-confirmed-${name}-1280.png`) });
    }
    check('...with the packing scene', await page.evaluate(() => !!document.querySelector('svg.oc-scene .oc-parcel') && !!document.querySelector('svg.oc-scene .oc-check')));
    check('...the heading Order confirmed', await waitFor(page, () => document.querySelector('h1')?.textContent === 'Order confirmed' && getComputedStyle(document.querySelector('.oc-copy')).opacity === '1', 6000));
    check('...and what to pay on delivery, the order number and where it goes', await waitFor(page, () => /Your book is being packed\. Pay ₹[\d,]+ in cash when it arrives\./.test(document.body.innerText) && /KB-\d+/.test(document.querySelector('.oc-facts')?.innerText ?? '') && /Meera Joshi, Udaipur 313004/.test(document.querySelector('.oc-facts')?.innerText ?? '')));
    check('the order is saved as confirmed', (await db.query(`select status from public.orders where user_id = $1 order by created_at desc limit 1`, [id])).rows[0]?.status === 'confirmed');
    await sleep(500);
    const saved = await row(id);
    check('the details given at checkout are saved on their own account', JSON.stringify(saved) === JSON.stringify({ full_name: 'Meera Joshi', phone: '9812300001', address: '22 Fateh Sagar Road, Near Moti Magri', city: 'Udaipur', state: 'Rajasthan', pincode: '313004' }), JSON.stringify(saved));
    await page.$$eval('a', (as) => as.find((a) => a.textContent === 'View order').click());
    check('View order opens the order, shown as Order confirmed', await waitFor(page, () => /^\/orders\/[0-9a-f-]{36}$/.test(location.pathname) && document.querySelector('.page-head .status')?.textContent.trim() === 'Order confirmed', 10000));
    await goto(page, '/account');
    check('My Account shows them, without asking again', (await at(page, '/account')) && (await waitFor(page, () => /22 Fateh Sagar Road, Near Moti Magri, Udaipur, Rajasthan 313004/.test(document.body.innerText))));
    check('no script errors', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  section('The same customer next time');
  {
    const { page, ctx, errors } = await newPage();
    await logIn(page, 'new1@example.com', 'new-pass-1');
    check('logging in again goes straight to the store', await at(page, '/'));
    await addToCart(page, await firstBook());
    await goto(page, '/checkout');
    check('next time checkout starts from the saved details', await waitFor(page, () => location.pathname === '/checkout' && document.querySelector('#ship-city')?.value === 'Udaipur' && document.querySelector('#ship-phone')?.value === '9812300001' && /22 Fateh Sagar Road/.test(document.querySelector('#ship-address')?.value ?? ''), 10000));
    await goto(page, '/account');
    await waitFor(page, () => [...document.querySelectorAll('button')].some((b) => b.textContent === 'Edit'));
    await page.$$eval('button', (bs) => bs.find((b) => b.textContent === 'Edit').click());
    await waitSel(page, '#acc-city');
    check('My Account edit starts from the saved city, state and PIN code', JSON.stringify(await page.evaluate(() => ['#acc-city', '#acc-state', '#acc-pincode'].map((s) => document.querySelector(s).value))) === JSON.stringify(['Udaipur', 'Rajasthan', '313004']));
    await typeInto(page, '#acc-pincode', '12');
    await page.$$eval('button[type=submit]', (bs) => bs.find((b) => /Save details/.test(b.textContent)).click());
    check('an incomplete PIN code is refused on My Account too', await waitFor(page, () => /valid 6-digit PIN/.test(document.body.innerText)));
    await typeInto(page, '#acc-pincode', '313001');
    await page.$$eval('button[type=submit]', (bs) => bs.find((b) => /Save details/.test(b.textContent)).click());
    check('a changed PIN code is saved', await waitFor(page, () => /Udaipur, Rajasthan 313001/.test(document.body.innerText)));
    check('...on the account', (await row(NEW['new1@example.com'])).pincode === '313001');
    check('no script errors', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  section('A returning customer with saved details');
  {
    const { page, ctx, errors } = await newPage();
    await logIn(page, 'reader@example.com', 'reader-pass-1');
    check('logs in to the store', await at(page, '/'));
    await goto(page, '/details');
    check('the old "Your details" address opens My Account', await at(page, '/account'));
    check('no script errors', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  section('An address changed at checkout is kept for next time');
  {
    const { page, ctx, errors } = await newPage();
    const id = NEW['new3@example.com'];
    await db.query(`update public.users set phone = '9812300003', address = '5 Old Address Lane', city = 'Jaipur', state = 'Rajasthan', pincode = '302001' where id = $1`, [id]);
    await logIn(page, 'new3@example.com', 'new-pass-1');
    await at(page, '/');
    await addToCart(page, await firstBook());
    await goto(page, '/checkout');
    check('checkout starts from the saved address', await waitFor(page, () => location.pathname === '/checkout' && document.querySelector('#ship-city')?.value === 'Jaipur', 10000));
    await typeInto(page, '#ship-address', '9 New Road, Shastri Circle');
    await typeInto(page, '#ship-city', 'Udaipur');
    await typeInto(page, '#ship-pincode', '313001');
    await sleep(600);
    await page.$$eval('button[type=submit]', (bs) => bs.find((b) => /Place order/.test(b.textContent)).click());
    check('the order is placed', await waitFor(page, () => /^\/orders\/[0-9a-f-]{36}\/confirmed$/.test(location.pathname), 15000));
    await sleep(800);
    const saved = await row(id);
    check('...and the new address is saved on the account', saved.address === '9 New Road, Shastri Circle' && saved.city === 'Udaipur' && saved.pincode === '313001', JSON.stringify(saved));

    section('Cancelling a prepaid order: the refund');
    const orderId = await page.evaluate(() => location.pathname.split('/')[2]);
    await goto(page, `/orders/${orderId}`);
    // Made into an order paid online through GoKwik, as the GoKwik checkout saves one.
    await db.query(`update public.orders set status = 'paid', payment_method = 'online', amount_paid = total where id = $1`, [orderId]);
    await db.query(`insert into public.order_payments (order_id, environment, method, payment_id) values ($1, 'production', 'prepaid', 'KWIKTEST01')`, [orderId]);
    const paid = Number((await db.query('select amount_paid from public.orders where id = $1', [orderId])).rows[0].amount_paid);
    const rupees = `₹${paid.toLocaleString('en-IN')}`;
    await page.reload({ waitUntil: 'domcontentloaded' });
    check('a paid order shows as Paid', await waitFor(page, () => document.querySelector('.page-head .status')?.textContent.trim() === 'Paid', 10000));
    await page.$$eval('button', (bs) => bs.find((b) => b.textContent === 'Cancel order').click());
    check('the cancel question says the money paid online will be refunded', await waitFor(page, (r) => document.body.innerText.includes(`Cancel this order? ${r} paid online will be refunded`), 5000, rupees));
    await page.$$eval('button', (bs) => bs.find((b) => b.textContent === 'Yes, cancel order').click());
    check('cancelling confirms the refund has been initiated', await waitFor(page, (r) => document.body.innerText.includes(`Order cancelled. Your refund of ${r} has been initiated`), 10000, rupees));
    check('...and the order page shows Refund initiated with the amount', await waitFor(page, (r) => /Refund initiated/.test(document.querySelector('.refund-status')?.innerText ?? '') && document.querySelector('.refund-status').innerText.includes(r) && /Initiated/.test(document.querySelector('.refund-facts')?.innerText ?? ''), 10000, rupees));
    check('GoKwik is asked for the refund', (await db.query(`select refund_status from public.order_payments where order_id = $1`, [orderId])).rows[0].refund_status === 'requested');
    await page.screenshot({ path: path.join(SHOTS, 'refund-initiated-1280.png'), fullPage: true });

    await db.query(`update public.order_payments set refund_status = 'pending' where order_id = $1`, [orderId]);
    await page.reload({ waitUntil: 'domcontentloaded' });
    check('while the bank processes it: Refund in progress', await waitFor(page, () => /Refund in progress/.test(document.querySelector('.refund-status')?.innerText ?? '') && /With your bank/.test(document.querySelector('.refund-facts')?.innerText ?? ''), 10000));

    await db.query(`update public.order_payments set refund_status = 'failed' where order_id = $1`, [orderId]);
    await page.reload({ waitUntil: 'domcontentloaded' });
    check('a failed refund says it is delayed and how to reach the shop', await waitFor(page, () => /Refund delayed/.test(document.querySelector('.refund-status')?.innerText ?? '') && !!document.querySelector('.refund-status a[href^="tel:"]') && !!document.querySelector('.refund-status a[href^="mailto:"]'), 10000));

    await db.query(`update public.order_payments set refund_status = 'successful', refunded_amount = $2 where order_id = $1`, [orderId, paid]);
    await db.query(`insert into public.payment_events (event, payment_id, order_id, amount) values ('refund.successful', 'KWIKTEST01', $1, $2)`, [orderId, paid]);
    await page.reload({ waitUntil: 'domcontentloaded' });
    check('once GoKwik reports it: Refunded, with the amount and the date', await waitFor(page, (r) => /Refunded/.test(document.querySelector('.refund-status .payment-option-title')?.textContent ?? '') && document.querySelector('.refund-status').innerText.includes(`${r} was refunded to the account you paid from on `), 10000, rupees));
    await page.screenshot({ path: path.join(SHOTS, 'refund-done-1280.png'), fullPage: true });
    check('no script errors', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  section('"Order confirmed" on a phone, with reduced motion');
  {
    const { page, ctx, errors } = await newPage({ width: 375, height: 760 });
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
    await logIn(page, 'new2@example.com', 'new-pass-1');
    await at(page, '/');
    await addToCart(page, await firstBook());
    await goto(page, '/checkout');
    await waitSel(page, '#ship-name');
    await fillDetails(page);
    await sleep(600);
    await page.$$eval('button[type=submit]', (bs) => bs.find((b) => /Place order/.test(b.textContent)).click());
    check('the order opens "Order confirmed"', await waitFor(page, () => /\/confirmed$/.test(location.pathname) && !!document.querySelector('.oc-summary'), 15000));
    check('with reduced motion the finished picture shows at once', await page.evaluate(() => getComputedStyle(document.querySelector('.oc-copy')).opacity === '1' && getComputedStyle(document.querySelector('.oc-parcel')).animationName === 'none' && getComputedStyle(document.querySelector('.oc-check')).animationName === 'none'));
    check('at 375px: no sideways scrolling', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    await page.screenshot({ path: path.join(SHOTS, 'order-confirmed-375.png'), fullPage: true });
    await goto(page, `/orders/${await page.evaluate(() => location.pathname.split('/')[2])}/confirmed`);
    check('the page can be opened again from its address', await waitFor(page, () => document.querySelector('h1')?.textContent === 'Order confirmed', 10000));
    check('no script errors', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }
} finally {
  await browser.close();
  preview.kill();
}

const passed = results.filter(Boolean).length;
console.log(`\n${passed}/${results.length} checks passed`);
process.exit(passed === results.length ? 0 : 1);
