import { expect, test } from '@playwright/test';
import { login, openLine } from './helpers';

/** Response times (operators) and usage (owner). The response times are mocked: the server writes them once a minute. */
const point = (i: number) => ({
	start: new Date(Date.UTC(2026, 4, 4, i)).toISOString(), requests: i === 3 ? 0 : 100 + i, clientErrors: 1, serverErrors: 0,
	p50: i === 3 ? null : 12, p95: i === 3 ? null : 180 + i * 10, maxMs: 900
});
const endpoint = (method: string, route: string, p95: number, requests: number) => ({ method, route, p95, p50: p95 / 4, maxMs: p95 * 2, requests, clientErrors: 0, serverErrors: 0, sqlPerRequest: 3 });

test('response times: operators see the figures and narrow them to one endpoint', async ({ page }) => {
	const asked: URL[] = [];
	await page.route('**/api/v1/operations/response-times*', (route) => {
		asked.push(new URL(route.request().url()));
		return route.fulfill({ json: {
			from: point(0).start, interval: 'hour', recording: true, sqlCounted: true,
			total: { requests: 2676, clientErrors: 24, serverErrors: 3, p50: 12, p95: 1234, maxMs: 2400, sqlPerRequest: 3 },
			points: Array.from({ length: 24 }, (_, i) => point(i)),
			endpoints: [endpoint('GET', 'organizations/{slug}/team-overview', 1234, 40), endpoint('POST', 'Auth/login', 320, 900), endpoint('*', '(unknown)', 1, 5)]
		} });
	});
	await login(page, 'max.mueller@example.com');
	await page.getByRole('button', { name: 'Benutzermenü' }).click();
	await page.getByRole('menuitem', { name: 'Antwortzeiten' }).click();
	await expect(page).toHaveURL(/\/operations$/);

	await expect(page.getByTestId('response-figures')).toContainText('1,2 s');
	await openLine(page, 'endpoints');
	const rows = page.getByTestId('endpoints').locator('tbody tr');
	await expect(rows).toHaveCount(3);
	await expect(rows.first()).toContainText('team-overview');
	await page.getByLabel('Sortieren nach').selectOption({ label: 'Meiste Anfragen' });
	await expect(rows.first()).toContainText('Auth/login');

	// The chart reads out with the keyboard and has every value as a table
	const chart = page.getByTestId('chart-times');
	await chart.getByRole('img').focus();
	await page.keyboard.press('End');
	await expect(chart.locator('[aria-live]')).toContainText('p95 410 ms');
	await chart.getByText('Als Tabelle').click();
	await expect(chart.locator('tbody tr')).toHaveCount(24);
	await expect(chart.locator('tbody tr').nth(3)).toContainText('keine Anfragen');

	await page.getByRole('button', { name: 'POST Auth/login' }).click();
	await expect(page.getByTestId('only-endpoint')).toContainText('Nur POST Auth/login');
	await expect.poll(() => asked.at(-1)?.searchParams.get('route')).toBe('Auth/login');
	await page.getByRole('button', { name: '7 Tage' }).click();
	await expect.poll(() => asked.at(-1)?.searchParams.get('days')).toBe('7');
});

test('response times: nobody else gets in', async ({ page }) => {
	await login(page, 'anna.schmidt@example.com');
	await page.getByRole('button', { name: 'Benutzermenü' }).click();
	await expect(page.getByRole('menuitem', { name: 'Einstellungen' })).toBeVisible();
	await expect(page.getByRole('menuitem', { name: 'Antwortzeiten' })).toHaveCount(0);
	await page.goto('/operations');
	await expect(page.getByRole('alert')).toContainText('nur für die Betreiber');
});

test('usage: the owner sees counts per day, admins have no such tab', async ({ page }) => {
	await login(page, 'max.mueller@example.com');
	await page.goto('/organizations/mueller-software');
	await page.getByRole('link', { name: 'Nutzung' }).click();
	await expect(page.getByTestId('usage-figures')).toContainText('von 14');
	const active = page.getByTestId('chart-active');
	await active.getByText('Als Tabelle').click();
	await expect(active.locator('tbody tr')).toHaveCount(30);
	await expect(active.locator('tbody')).toContainText('unter 5, ausgeblendet'); // the weekends
	await page.getByRole('button', { name: '7 Tage' }).click();
	await expect(active.locator('tbody tr')).toHaveCount(7);
	await page.setViewportSize({ width: 360, height: 740 });
	// The chart follows the new width one frame later
	await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

	await login(page, 'anna.schmidt@example.com');
	await page.goto('/organizations/mueller-software');
	await expect(page.getByTestId('line-export')).toBeVisible();
	await expect(page.getByRole('link', { name: 'Nutzung' })).toHaveCount(0);
	await page.goto('/organizations/mueller-software/usage');
	await expect(page.getByRole('alert')).toContainText('nur der Inhaber');
});
