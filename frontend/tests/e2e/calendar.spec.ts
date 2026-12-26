import { expect, test } from '@playwright/test';
import { API, apiToken, clockOnce, futureWorkday, login, removeAbsences } from './helpers';

/** The calendar on the start page: a click opens the day below its week, a second one closes it. */
test('calendar: a click opens the day with its entries', async ({ page }) => {
	const note = `E2E Kalender ${Date.now()}`;
	await login(page, 'tom.weber@example.com');
	await clockOnce(page, note);

	const today = page.locator('[aria-current="date"]');
	const other = page.locator('[data-day]:not([aria-current])').first();
	const details = page.getByTestId('day-details');

	await other.click();
	await expect(details).toBeVisible();
	await expect(details.getByText(note)).toHaveCount(0);

	await today.click();
	await expect(today).toHaveAttribute('aria-expanded', 'true');
	await expect(details).toHaveCount(1); // one open day at a time
	// The day's only entry is open right away, several are listed
	await expect(async () => {
		if (await details.getByTestId('entry-form').isVisible()) await expect(details.getByLabel('Notiz')).toHaveValue(note, { timeout: 500 });
		else await expect(details.getByText(note)).toBeVisible({ timeout: 500 });
	}).toPass({ timeout: 10_000 });
	await expect(page.getByRole('dialog')).toHaveCount(0);

	await page.keyboard.press('Escape');
	await expect(details).toHaveCount(0);
	await expect(today).toBeFocused();
	await page.keyboard.press('ArrowLeft');
	await expect(today).not.toBeFocused();
});

/** Dragging over days asks for all of them at once; the request can be withdrawn on the day. */
test('calendar: drag over days to ask for vacation, withdraw it on the day', async ({ page, request }) => {
	const EMAIL = 'tom.weber@example.com';
	// Monday to Wednesday of a week far ahead
	const start = new Date(futureWorkday(2034));
	start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
	if (start.getDate() > 25) start.setDate(start.getDate() - 7);
	const key = (n: number) => {
		const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + n);
		return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
	};
	for (const n of [0, 1, 2]) await removeAbsences(request, EMAIL, key(n));

	await login(page, EMAIL);
	await page.goto(`/?date=${key(0)}`);
	const cell = (n: number) => page.locator(`[data-day="${key(n)}"]`);
	await expect(page.getByTestId('day-details')).toBeVisible();
	await page.getByTestId('day-details').getByRole('button', { name: 'Schließen' }).click();
	await cell(0).hover();
	await page.mouse.down();
	await cell(1).hover();
	await cell(2).hover();
	await page.mouse.up();

	const form = page.getByTestId('absence-form');
	await expect(form.getByLabel('Bis einschließlich')).toHaveValue(key(2));
	await expect(page.getByTestId('absence-cost')).toContainText('3 Urlaubstage');
	await form.getByRole('button', { name: 'Beantragen' }).click();
	await expect(page.getByTestId('day-details')).toHaveCount(0);
	await expect(cell(1)).toContainText('Antrag');

	await cell(1).click();
	await page.getByTestId('day-details').getByRole('button', { name: 'Zurückziehen' }).click();
	await expect(page.getByText('Antrag zurückgezogen.')).toBeVisible();
	await expect(cell(1)).not.toContainText('Antrag');
	const mine = await request.get(`${API}/organizations/my-requests?limit=5`, { headers: { Authorization: `Bearer ${await apiToken(request, EMAIL)}` } });
	expect(mine.ok()).toBeTruthy();
});

test('calendar: the month name shows the year, a month leads back; the balance is drawn up to yesterday', async ({ page }) => {
	await login(page, 'tom.weber@example.com');
	const trend = page.getByTestId('balance-trend');
	await expect(trend).toBeVisible();
	await expect(trend).toContainText('Stand gestern');

	await page.getByRole('button', { name: /ganzes Jahr zeigen/ }).click();
	await expect(page.getByTestId('year-view')).toBeVisible();
	await page.getByTestId('year-view').getByRole('button', { name: 'Januar' }).click();
	await expect(page.getByTestId('year-view')).toHaveCount(0);
	await expect(page.locator('[data-day$="-01-15"]')).toBeVisible();
});

test('calendar: hours are coloured by how far the day is from its target', async ({ page }) => {
	await login(page, 'tom.weber@example.com');
	const hours = page.locator('.cell small:is(.hours-over, .hours-under)');
	// the first days of a month may have no hours yet
	await expect(page.locator('.cell').first()).toBeVisible();
	await page.getByRole('button', { name: 'Vorheriger Monat' }).click();
	await expect(hours.first()).toBeVisible();
	// the drawn colours, not the classes: every level has its own
	const colours = await hours.first().evaluate((cell) =>
		['hours-over', 'hours-over is-strong', 'hours-under', 'hours-under is-strong'].map((level) => {
			const copy = cell.cloneNode(true) as HTMLElement;
			copy.className = level;
			cell.after(copy);
			const colour = getComputedStyle(copy).backgroundColor;
			copy.remove();
			return colour;
		})
	);
	expect(new Set(colours).size).toBe(4);
});
