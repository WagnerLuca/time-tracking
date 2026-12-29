import { expect, test } from '@playwright/test';
import { API, apiToken, login, openLine } from './helpers';

const SLUG = 'mueller-software';

test('team calendar: hours against the target for those who may see them, own colours, arrows that stay put', async ({ page, request }) => {
	const headers = { Authorization: `Bearer ${await apiToken(request, 'max.mueller@example.com')}` };
	await request.put(`${API}/organizations/${SLUG}/settings`, { headers, data: { memberTimeEntryVisibility: true } });
	await page.setViewportSize({ width: 1440, height: 900 });
	await login(page, 'max.mueller@example.com');
	await page.goto(`/organizations/${SLUG}/absences`);

	// The arrows are at the same place in every month
	const next = page.getByRole('button', { name: 'Nächster Monat' });
	const place = (await next.boundingBox())!.x;
	for (let i = 0; i < 4; i++) {
		await page.getByRole('button', { name: 'Vorheriger Monat' }).click();
		expect((await next.boundingBox())!.x).toBe(place);
	}
	await page.getByRole('button', { name: 'Heute', exact: true }).click();
	await page.getByRole('button', { name: 'Vorheriger Monat' }).click();

	// Worked days only when asked for, tinted; remembered
	await expect(page.getByTestId('month-hours')).toHaveCount(0);
	await page.getByTestId('show-hours').check();
	const under = page.locator('[data-testid="month-hours"]:is(.hours-over, .hours-under)').first();
	await expect(under).toHaveText(/^\d+:\d{2}$/);
	await expect(under).toHaveAttribute('title', /^\d+:\d{2}, .*Soll/);
	const date = (await under.getAttribute('data-date'))!;
	const column = await page.locator(`.team-days [data-day="${date}"]`).boundingBox();
	await page.mouse.click(column!.x + column!.width / 2, column!.y + 3);
	await expect(page.getByTestId('day-hours')).toContainText(/\d+:\d{2}/);
	await page.keyboard.press('Escape');
	await expect(page.getByTestId('day-details').getByRole('heading')).toHaveText('Ganzer Monat');
	await expect(page.getByTestId('day-hours')).toHaveCount(0);
	await page.reload();
	await expect(page.getByTestId('show-hours')).toBeChecked();
	expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

	// A member who may not see hours is not offered them
	await page.evaluate(() => localStorage.clear());
	await login(page, 'tom.weber@example.com');
	await page.goto(`/organizations/${SLUG}/absences`);
	await expect(page.getByTestId('month-view')).toBeVisible();
	await expect(page.getByTestId('show-hours')).toHaveCount(0);
});

test('Firma: the kinds of absence and what they do to the hours', async ({ page, request }) => {
	const headers = { Authorization: `Bearer ${await apiToken(request, 'max.mueller@example.com')}` };
	const name = `E2E Messe ${Date.now()}`;
	await login(page, 'max.mueller@example.com');
	await page.goto(`/organizations/${SLUG}`);
	const line = page.getByTestId('line-absence-types');
	await expect(line).toContainText('Urlaub, krank, Sonstiges');
	await openLine(page, 'absence-types');
	await line.getByRole('button', { name: 'Art hinzufügen' }).click();
	await line.getByLabel('Name').fill(name);
	await line.getByLabel('Umgang mit Stunden', { exact: true }).selectOption({ label: 'Volles Soll gutschreiben' });
	await line.locator('form').getByRole('button', { name: 'Art hinzufügen' }).click();
	const mode = line.getByLabel(`Umgang mit Stunden für ${name}`);
	await expect(mode).toHaveValue('2');
	await mode.selectOption({ label: 'Stunden unverändert lassen' });
	const stored = async () => ((await (await request.get(`${API}/organizations/${SLUG}/absence-types`, { headers })).json()) as { id: number; name: string; creditMode: string }[]).find((x) => x.name === name);
	await expect.poll(async () => (await stored())?.creditMode).toBe('None');
	await request.delete(`${API}/organizations/${SLUG}/absence-types/${(await stored())!.id}`, { headers });
});
