// Invoked by RecommendationListDetailAndLateActionShareTheWatchBoundary in the engine.
// The parent owns a TestServer and a disposable database. Only JSON travels over stdio.
// No HTTP listener, bearer token, or fallback to a running engine is needed.
import { createInterface } from 'node:readline';
import { resolve } from 'node:path';
import { existsSync, statSync } from 'node:fs';
import { chromium, expect } from '@playwright/test';
import { signIn } from './support/console-session.ts';

const [id, ageText] = process.argv.slice(2);
const age = Number(ageText);
if (!/^\d+$/.test(id) || ![47, 48, 50, 72].includes(age)) throw Error('Expected fixture id and age');
const input = createInterface({ input: process.stdin });
const lines = input[Symbol.asyncIterator]();
let ready = Promise.resolve();
function api(operation, body) {
  ready = ready.then(async () => {
    process.stdout.write(JSON.stringify({ operation, body }) + '\n');
    const reply = await lines.next();
    if (reply.done) throw Error('TestServer closed the pipe');
    return JSON.parse(reply.value);
  });
  return ready;
}

const root = resolve('dist/lascodia-admin/browser');
const origin = 'http://console.test';
const prefix = 'http://localhost:5081/api/v1/lascodia-trading-engine/trade-recommendation/';
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ serviceWorkers: 'block' });
  page.setDefaultTimeout(10000);
  await page.route('**/*', (route) => route.abort());
  await page.routeWebSocket(/.*/, (socket) => socket.close());
  await page.route(origin + '/**', (route) => {
    const file = resolve(root, '.' + new URL(route.request().url()).pathname);
    if (file.startsWith(root + '/') && existsSync(file) && statSync(file).isFile())
      return route.fulfill({ path: file });
    return route.request().isNavigationRequest()
      ? route.fulfill({ path: resolve(root, 'index.html') })
      : route.abort();
  });
  await signIn(page);
  await page.route(prefix + 'paged', async (route) => {
    const json = await api('list', route.request().postData());
    await route.fulfill({ json });
  });
  let reads = 0;
  await page.route(prefix + id + '/detail', async (route) => {
    const json = await api('detail');
    // Hold the watch-bearing response until the simultaneous write requests finish.
    if (++reads === 1 && age >= 48) await api('disarm');
    await route.fulfill({ json });
  });
  await page.route(prefix + id + '/file', async (route) => {
    expect(route.request().method()).toBe('POST');
    expect(age).toBe(47);
    await route.fulfill({ json: await api('file') });
  });
  await page.goto(origin + '/trade-recommendations');
  const card = page.locator('a.card[href$="/trade-recommendations/' + id + '"]');
  await expect(card.locator('app-rec-expiry-chip .xc')).toBeVisible();
  await expect(card.locator('.xc--ended')).toHaveCount(age === 72 ? 1 : 0);
  await card.click();
  const expiry = page.locator('app-rec-expiry');
  const file = page.getByRole('button', { name: 'File now', exact: true });
  if (age < 48) {
    await expect(expiry).toContainText('Manual filing closes');
    await file.click();
    const dialog = page.getByRole('dialog', { name: 'File this card now' });
    await dialog.getByRole('button', { name: 'File now', exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText(/no live price to confirm/).first()).toBeVisible();
  } else {
    await expect(expiry).toContainText(age < 72 ? 'Manual filing closed' : 'Expired');
    await expect(file).toHaveCount(0);
    await page.reload();
    await expect(expiry).toContainText('Expired');
    await expect(file).toHaveCount(0);
    expect(reads).toBeGreaterThanOrEqual(2);
  }
  await api('done');
} finally {
  input.close();
  await browser.close();
}
