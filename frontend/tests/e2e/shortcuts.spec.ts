import { expect, test } from '@playwright/test';
import { API, apiToken, futureWorkday, login, openFromMenu, removeAbsences } from './helpers';

/** The short ways from the start page: vacation with two dates, own hours and rules, a lead's team. */
const SLUG = 'mueller-software';

test('vacation: both dates are chosen right on the start page', async ({ page, request }) => {
	const from = futureWorkday(2033);
	await removeAbsences(request, 'tom.weber@example.com', from);
	await login(page, 'tom.weber@example.com');
	const link = page.getByRole('button', { name: 'Urlaub beantragen' });
	await link.click();
	const panel = page.getByTestId('day-details');
	await expect(panel.getByLabel('Von')).toBeFocused();

	// Typed like a person does: the year passes through 0002, 0020, 0203 without moving the calendar there
	const note = `E2E Woche ${Date.now()}`;
	await panel.getByLabel('Notiz').fill(note);
	await panel.getByLabel('Von').fill('0002-03-01');
	await expect(panel).toHaveCount(1);
	await panel.getByLabel('Von').fill(from);
	await expect(page.locator(`[data-day="${from}"]`)).toBeVisible(); // the calendar follows
	await expect(panel.getByLabel('Bis')).toHaveValue(from);
	await expect(panel.getByLabel('Notiz')).toHaveValue(note);
	await panel.getByRole('button', { name: 'Beantragen' }).click();
	await expect(page.getByText('Abwesenheitsantrag für 1 Tag zur Genehmigung gesendet.')).toBeVisible();
	await expect(panel).toHaveCount(0);

	await page.locator(`[data-day="${from}"]`).click();
	await page.getByTestId('day-details').getByRole('button', { name: /zurückziehen/i }).click();
	await expect(page.getByText('Antrag zurückgezogen.')).toBeVisible();
});

test('menu: own hours and the rules that apply', async ({ page }) => {
	await login(page, 'tom.weber@example.com');
	await openFromMenu(page, 'Meine Stunden laden');
	await expect(page.getByTestId('line-csv').getByRole('button').first()).toHaveAttribute('aria-expanded', 'true');
	await openFromMenu(page, 'Meine Regeln');
	await expect(page.getByTestId('applied-editPastEntriesMode')).toBeVisible();
});

test('a lead sees who is at work and, with the right, the balances beside the month; not on a phone, members never', async ({ page, request }) => {
	const headers = { Authorization: `Bearer ${await apiToken(request, 'max.mueller@example.com')}` };
	const org = await (await request.get(`${API}/organizations/${SLUG}`, { headers })).json();
	const id = (email: string) => org.members.find((m: { email: string }) => m.email === email).id as number;
	const laura = { Authorization: `Bearer ${await apiToken(request, 'laura.becker@example.com')}` };
	await request.post(`${API}/TimeTracking/stop`, { headers: laura, data: {} }); // a leftover timer
	const group = await (await request.post(`${API}/organizations/${SLUG}/groups`, { headers, data: { name: `E2E Leitung ${Date.now()}` } })).json();
	try {
		for (const [email, role] of [['laura.becker@example.com', 'Member'], ['niklas.hoffmann@example.com', 'Admin']])
			expect((await request.post(`${API}/organizations/${SLUG}/groups/${group.id}/members`, { headers, data: { userId: id(email), role } })).ok()).toBeTruthy();

		await login(page, 'niklas.hoffmann@example.com');
		const team = page.getByTestId('my-team');
		const row = team.getByRole('link', { name: /^Laura Becker/ });
		// Without "Alle Zeiteinträge sehen": only whether she is here
		await expect(row.getByTestId('my-team-status')).toHaveText('nicht eingestempelt');
		await expect(row.getByTestId('my-team-balance')).toHaveCount(0);
		await request.post(`${API}/TimeTracking/start`, { headers: laura, data: { organizationId: org.id } });
		await page.reload();
		await expect(row.getByTestId('my-team-status')).toHaveText(/^da seit \d{2}:\d{2}$/);

		await request.put(`${API}/organizations/${SLUG}/groups/${group.id}/permissions`, { headers, data: { groupAdminCanViewAllTimeEntries: true } });
		await page.reload();
		await expect(row.getByTestId('my-team-balance')).toHaveText(/^Saldo:\s*[+−]?\d+:\d{2}$/);
		await expect(team.getByRole('link', { name: /Jana Meyer/ })).toHaveCount(0); // not led
		expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
		expect(await team.getByRole('list').evaluate((l) => l.scrollWidth - l.clientWidth)).toBe(0); // no sideways scrollbar
		await page.setViewportSize({ width: 390, height: 844 });
		await expect(team).toHaveCount(0);
		await page.setViewportSize({ width: 1280, height: 800 });
		await row.click();
		await expect(page).toHaveURL(new RegExp(`/members/${id('laura.becker@example.com')}$`));
	} finally {
		await request.post(`${API}/TimeTracking/stop`, { headers: laura, data: {} });
		await request.delete(`${API}/organizations/${SLUG}/groups/${group.id}`, { headers });
	}
	await page.evaluate(() => localStorage.clear());
	await login(page, 'tom.weber@example.com');
	await expect(page.getByTestId('week-hours')).toHaveText(/^Diese Woche \d+:\d{2} von \d+:\d{2}$/);
	await expect(page.getByTestId('my-team')).toHaveCount(0);
});

test('a corrected end leaves nothing to do behind', async ({ page, request }) => {
	const headers = { Authorization: `Bearer ${await apiToken(request, 'tom.weber@example.com')}` };
	await login(page, 'tom.weber@example.com');
	const failures = (await (await request.get(`${API}/TimeTracking/failures`, { headers })).json()) as { id: number; startTime: string }[];
	for (const f of failures) {
		const end = new Date(Date.parse(f.startTime) + 60 * 60_000).toISOString();
		expect((await request.put(`${API}/TimeTracking/${f.id}`, { headers, data: { endTime: end } })).ok()).toBeTruthy();
	}
	await page.reload();
	await expect(page.getByTestId('week-hours')).toBeVisible();
	await expect(page.getByText('Timer automatisch gestoppt')).toHaveCount(0);
	await expect.poll(async () => ((await (await request.get(`${API}/Notifications?unreadOnly=true&limit=50`, { headers })).json()).items as { type: string }[]).filter((n) => n.type === 'FailureEntry').length).toBe(0);
});
