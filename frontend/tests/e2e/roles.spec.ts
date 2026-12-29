import { expect, test, type Page } from '@playwright/test';
import { API, apiToken, futureWorkday, login, openFromMenu, removeAbsences } from './helpers';

/**
 * One walk per role through its main tasks: "Ich" and "Team" for everyone, "Firma" for those who run it,
 * the one open task on the start page, everything else in the menu behind the initials.
 */
const SLUG = 'mueller-software';
const topNav = (page: Page) => page.getByRole('navigation', { name: 'Menü' });

async function noHorizontalScroll(page: Page) {
	expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
}

test('member: clock by keyboard, forgotten day, team, own company, requests, phone', async ({ page, request }) => {
	await request.post(`${API}/TimeTracking/stop`, { headers: { Authorization: `Bearer ${await apiToken(request, 'tom.weber@example.com')}` }, data: {} });
	await login(page, 'tom.weber@example.com');

	await expect(topNav(page).getByRole('link', { name: /^Ich/ })).toBeVisible();
	await expect(topNav(page).getByRole('link', { name: 'Team', exact: true })).toBeVisible();
	await expect(topNav(page).getByRole('link', { name: 'Firma' })).toHaveCount(0);

	// Clock in and out with the keyboard only
	const button = page.getByTestId('clock-button');
	await expect(button).toBeEnabled();
	for (const next of ['Ausstempeln', 'Einstempeln']) {
		await button.focus();
		await page.keyboard.press('Enter');
		await expect(button).toHaveText(next);
	}

	// Forgotten day: one click opens the form of that day, right in the calendar
	await page.getByRole('button', { name: 'Vorheriger Monat' }).click();
	await page.locator('[data-day$="-15"]').click();
	await expect(page.getByTestId('day-details').getByRole('group', { name: 'Was war an dem Tag?' })).toBeVisible();

	// Old links still lead to the day
	await page.goto(`/history?date=${new Date().getFullYear() + 1}-02-03`);
	await expect(page).toHaveURL(/\/\?date=/);
	await expect(page.getByTestId('absence-form')).toBeVisible();

	// Who is here, and the team calendar
	await topNav(page).getByRole('link', { name: 'Team', exact: true }).click();
	await expect(page.getByTestId('team-person').first()).toBeVisible();
	await page.getByRole('navigation', { name: 'Team' }).getByRole('link', { name: 'Kalender' }).click();
	await expect(page).toHaveURL(/\/absences$/);
	// Today is chosen at first; the same day again shows the whole month
	const chosen = page.getByTestId('day-details').getByRole('heading');
	const now = new Date();
	await expect(chosen).toHaveText(new RegExp(` ${now.getDate()}\\. `));
	await page.locator('[data-day-button][aria-pressed="true"]').click();
	await expect(chosen).toHaveText('Ganzer Monat');
	const tenth = page.locator('[data-day-button$="-10"]');
	await tenth.click();
	await expect(chosen).toHaveText(/ 10\. /);
	await tenth.press('ArrowRight');
	await page.keyboard.press('Enter');
	await expect(page.locator('[data-day-button$="-11"]')).toHaveAttribute('aria-pressed', 'true');
	const before = await chosen.innerText();
	await page.getByRole('button', { name: 'Nächster Tag' }).click();
	await expect(chosen).not.toHaveText(before);
	await page.getByRole('button', { name: 'Alle Personen zeigen' }).click();
	await expect(page.locator('[data-testid^="month-row-"]').filter({ hasText: 'Tom Weber' })).toBeVisible();

	// What applies to me, in plain language
	await openFromMenu(page, 'Meine Firma');
	await page.getByTestId('line-my-rules').getByRole('button').first().click();
	await page.getByRole('link', { name: 'Alle Regeln der Firma' }).click();
	await expect(page.getByTestId('applied-editPastEntriesMode')).toContainText(/Erlaubt|Genehmigung erforderlich|Deaktiviert/);

	await openFromMenu(page, /Anfragen/);
	await expect(page.getByRole('heading', { name: 'Anfragen & Hinweise' })).toBeVisible();

	// Phone: the same three places, nothing scrolls sideways
	await page.setViewportSize({ width: 390, height: 844 });
	for (const path of ['/', '/team', `/organizations/${SLUG}`]) {
		await page.goto(path);
		await page.waitForLoadState('networkidle');
		await noHorizontalScroll(page);
	}
});

test('group lead: sees the team and decides a request on the start page', async ({ page, request }) => {
	const stamp = Date.now();
	const date = futureWorkday(2031, stamp);
	const note = `E2E Lead ${stamp}`;
	await removeAbsences(request, 'lukas.hartmann@example.com', date);
	// Lukas (DevOps only) asks for a day off: it goes to the DevOps lead, Niklas
	const created = await request.post(`${API}/organizations/${SLUG}/requests`, {
		headers: { Authorization: `Bearer ${await apiToken(request, 'lukas.hartmann@example.com')}` },
		data: { type: 6, message: note, requestData: JSON.stringify({ dates: [date], type: 1, isHalfDay: false, note }) }
	});
	expect(created.ok(), await created.text()).toBeTruthy();

	try {
		await login(page, 'niklas.hoffmann@example.com');
		// Other things may wait too: go through them until it is this one
		const box = page.getByTestId('need-box');
		await expect(box).toBeVisible();
		for (let i = 0; i < 20 && !(await box.innerText()).includes(note); i++) await box.getByRole('button', { name: /^Noch / }).click();
		await expect(box).toContainText('Lukas möchte frei');
		await box.getByRole('button', { name: 'Genehmigen' }).click();
		await expect(page.getByText('Antrag von Lukas Hartmann angenommen.')).toBeVisible();
		await expect(page.getByText(note)).toHaveCount(0);

		await topNav(page).getByRole('link', { name: 'Team', exact: true }).click();
		await expect(page.getByTestId('team-group').first()).toContainText('Lukas Hartmann'); // the own group comes first
	} finally {
		await removeAbsences(request, 'lukas.hartmann@example.com', date);
	}
});

test('admin: every part of the company in one place, usual rules changed on the spot', async ({ page }) => {
	await login(page, 'anna.schmidt@example.com');
	const open = () => topNav(page).getByRole('link', { name: 'Firma' }).click();
	await open();
	const line = (id: string) => page.getByTestId(`line-${id}`);

	// A line says what is set, unfolds and saves at once
	const pauses = line('pauses');
	await expect(pauses).toContainText('werden automatisch abgezogen');
	await pauses.getByRole('button').first().click();
	const toggle = pauses.getByRole('switch');
	await toggle.click();
	await expect(pauses).toContainText('trägt jeder selbst ein');
	await toggle.click();
	await expect(pauses).toContainText('werden automatisch abgezogen');

	const visit = async (id: string, check: () => Promise<void>) => {
		await line(id).getByRole('link').click();
		await check();
		await page.getByRole('link', { name: 'Mueller Software GmbH' }).click(); // back to the lines
		await expect(page.getByTestId('company-settings')).toBeVisible();
	};
	await visit('people', () => expect(page.getByTestId('line-invite')).toBeVisible());
	await visit('groups', () => expect(page.getByTestId('group-node').first()).toBeVisible());
	await visit('terminals', () => expect(page.getByTestId('line-new-terminal')).toBeVisible());
	await visit('export', () => expect(page.getByTestId('line-payroll')).toBeVisible());
	await visit('general', () => expect(page.getByRole('heading', { name: 'Allgemein' })).toBeVisible());

	// Rare settings are one step further
	await line('visibility').getByRole('button').first().click();
	await line('visibility').getByRole('link', { name: 'Einzeln festlegen' }).click();
	await expect(page.getByTestId('visibility-settings')).toBeInViewport();
});
