import { type Request, expect, test } from '@playwright/test';

import { signIn } from './support/console-session';

/**
 * The assistant's approval cards keep the page's safeguards (assistant-modules, engine AssistantTypedConfirmation, D13),
 * against a mocked engine: `signIn` answers every call to the engine origin (nothing reaches a real engine, even with
 * :5081 tunnelled to production), and this spec answers the thread and the resolve.
 *   - a campaign-cancel card shows the typed word CANCEL and the reason field; Confirm stays disabled until both are
 *     given, then the resolve carries `typedConfirmation` and `reason`;
 *   - a card the access layer answered reads "Sent for approval", not Failed.
 */

const ENGINE = 'http://localhost:5081/api/v1/lascodia-trading-engine';
const ANCHOR = 4242;
const ok = <T>(data: T) => ({ status: true, data, message: 'Successful', responseCode: '00' });

const card = (status: string) => ({
  id: 9001,
  llmInvocationId: ANCHOR,
  role: 'ActionProposal',
  content: '',
  toolName: 'call_endpoint',
  toolArgsJson: JSON.stringify({
    operationId: 'StrategyDiscoveryCampaign_Cancel',
    route: { campaignId: 12 },
    summary: 'Cancel campaign 12 (it duplicates campaign 9).',
    method: 'POST',
    path: '/api/v1/lascodia-trading-engine/strategy-discovery/campaigns/12/cancel',
    preflight: { verdict: 'wouldSucceedWithWarnings', label: 'checked: would succeed, with 1 warning(s)', warnings: [] },
    confirmation: {
      word: 'CANCEL',
      why: 'It cancels the campaign: its attempts stop and it cannot be resumed.',
      reasonRequired: true,
      reasonMin: 5,
    },
  }),
  toolResultJson: null,
  actionStatus: status,
  createdAtUtc: '2026-12-25T10:00:00Z',
});

const question = {
  id: 9000,
  llmInvocationId: ANCHOR,
  role: 'User',
  content: 'Cancel campaign 12 — it duplicates campaign 9.',
  createdAtUtc: '2026-12-25T09:59:00Z',
};

test('a campaign-cancel card waits for CANCEL and the operator reason, then sends both', async ({ page }) => {
  const resolves: Request[] = [];
  await signIn(page);
  await page.route(`${ENGINE}/market-data/analyze/${ANCHOR}/follow-up**`, (route) =>
    route.fulfill({ json: ok([question, card('Pending')]) }),
  );
  await page.route(`${ENGINE}/market-data/analyze/follow-up/9001/resolve**`, (route) => {
    resolves.push(route.request());
    return route.fulfill({ json: ok([question, card('SentForApproval')]) });
  });

  await page.goto(`/conversations?conversation=${ANCHOR}`);
  const word = page.getByTestId('card-typed-word');
  await expect(word).toBeVisible();
  await expect(word).toContainText('CANCEL');
  const confirm = page.getByRole('button', { name: 'Confirm & run' });
  await expect(confirm).toBeDisabled();

  await word.getByTestId('typed-confirm').fill('CANCEL');
  await expect(confirm).toBeDisabled(); // the reason is still missing
  await page.getByTestId('card-reason').locator('textarea').fill('It duplicates campaign 9');
  await expect(confirm).toBeEnabled();
  await page.screenshot({ path: 'test-results/assistant-card-confirmation-pending.png', fullPage: false });

  await confirm.click();
  await expect.poll(() => resolves.length).toBe(1);
  const body = resolves[0].postDataJSON() as Record<string, unknown>;
  expect(body['typedConfirmation']).toBe('CANCEL');
  expect(body['reason']).toBe('It duplicates campaign 9');
  expect(resolves[0].url()).toContain('confirm=true');

  // The access layer recorded an approval request: the card says so and offers nothing more.
  await expect(page.getByText('Sent for approval').first()).toBeVisible();
  await expect(page.getByTestId('card-typed-word')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/assistant-card-confirmation-sent.png', fullPage: false });
});
