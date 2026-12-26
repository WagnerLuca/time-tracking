import { expect, test } from '@playwright/test';
import { clockOnce } from './helpers';

/**
 * Smoke test against the running dev stack (see playwright.config.ts):
 * log in as the seeded member, start and stop a timer, find the entry in the calendar.
 */
test('login, start + stop timer, entry shows up in the calendar', async ({ page }) => {
	const note = `E2E ${Date.now()}`;

	await page.goto('/login');
	// client-only app: wait until Svelte has mounted before typing
	await page.waitForLoadState('networkidle');
	await page.locator('input[type="email"]').fill('tom.weber@example.com');
	await page.locator('input[type="password"]').fill('Password123');
	await page.locator('form button[type="submit"]').click();
	await expect(page).not.toHaveURL(/\/login/, { timeout: 15_000 });

	// Tom may belong to several orgs: pick the first one if asked
	if (page.url().includes('/select-org')) {
		await page.locator('main button').first().click();
	}

	await clockOnce(page, note);

	// Today in the calendar below lists it (a day with a single entry opens that entry's editor at once)
	await page.locator('[aria-current="date"]').click();
	const details = page.getByTestId('day-details');
	await expect(details).toBeVisible({ timeout: 15_000 });
	await expect
		.poll(async () => (await details.innerText()).includes(note) || (await details.getByLabel('Notiz').evaluateAll((f, n) => f.some((i) => (i as HTMLInputElement).value === n), note)))
		.toBe(true);
});
