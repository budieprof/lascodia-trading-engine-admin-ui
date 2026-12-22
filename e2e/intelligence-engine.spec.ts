import { expect, test } from '@playwright/test';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { signIn } from './support/console-session';
import { AREA, PI } from './support/pi-engine';

// The isolated TestServer alone authenticates to a throwaway PostgreSQL database.
// Only named policy operations are allowed. The other console calls use the normal shell fixture.
const folder = process.env['STUDIO_BROWSER_EXCHANGE'];
if (folder) {
  test('create and reload a policy through the integrated editor and ASP.NET', async ({ page }) => {
    const ready = join(folder, 'ready');
    const { policy } = JSON.parse(readFileSync(ready, 'utf8')) as { policy: string };
    let sequence = 0;
    let savedId: number | undefined;
    const send = (route: string, body?: unknown) => {
      const path = join(folder, 'request-' + ++sequence);
      writeFileSync(path + '.tmp', JSON.stringify({ route, body }), { flag: 'wx' });
      renameSync(path + '.tmp', path);
      return join(folder, 'reply-' + sequence);
    };
    await signIn(page);
    await page.route(
      (url) => url.href.startsWith(PI + '/policies'),
      async (route) => {
        const request = route.request();
        const key = request.method() + ' ' + request.url().slice(PI.length);
        const operations = new Map([
          ['POST /policies/validate', 'validate'],
          ['POST /policies', 'save'],
          ['GET /policies/schema', 'schema'],
        ]);
        if (savedId !== undefined) {
          operations.set('GET /policies/' + savedId, 'read');
          operations.set('GET /policies/' + savedId + '/revisions', 'revisions');
        }
        const operation = operations.get(key);
        if (!operation) throw new Error('Unexpected policy operation ' + key);
        const reply = send(
          operation,
          request.method() === 'POST' ? request.postDataJSON() : undefined,
        );
        await expect.poll(() => existsSync(reply), { timeout: 30_000 }).toBe(true);
        const response = JSON.parse(readFileSync(reply, 'utf8')) as {
          status: number;
          body: string;
        };
        if (operation === 'save') {
          savedId = JSON.parse(response.body).data.policyId;
          expect(savedId).toBeGreaterThan(0);
        }
        await route.fulfill({ ...response, contentType: 'application/json' });
      },
    );
    try {
      await page.goto(AREA + '/policies/new', { waitUntil: 'commit' });
      const source = page.getByTestId('pi-pol-source');
      await source.fill(policy, { timeout: 30_000 });
      await page.getByTestId('pi-pol-save').click({ timeout: 30_000 });
      const dialog = page.getByTestId('rs-reason-dialog');
      await dialog.getByTestId('rs-reason').fill('Isolated authoring check');
      await dialog.getByTestId('rs-reason-confirm').click();
      await expect(page).toHaveURL(/\/policies\/\d+$/, { timeout: 30_000 });
      await expect(page.getByTestId('pi-rev-table')).toContainText('v1', { timeout: 20_000 });
      await page.reload({ waitUntil: 'commit' });
      await expect(source).toHaveValue(policy, { timeout: 20_000 });
    } finally {
      send('done');
    }
  });
}
