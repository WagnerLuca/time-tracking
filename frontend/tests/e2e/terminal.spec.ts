import { expect, test } from '@playwright/test';
import { API, apiToken, login, openLine } from './helpers';

/**
 * Terminal enrolment: the owner creates a key, a terminal scans an unknown card (simulated
 * with an API request), the owner assigns it to Tom from "Unbekannte Karten", the next scan
 * punches Tom, and the entry shows its terminal source in Tom's history.
 */
test('terminal: unknown card is assigned from the list and then punches', async ({ page, request }) => {
	test.setTimeout(150_000);
	const stamp = Date.now();
	const terminal = `E2E Tor ${stamp}`;
	const card = `E2E:${stamp.toString(16).toUpperCase()}`;
	const hint = card.replace(':', '').slice(-4);
	// Tom's own timer must not be running (the scan below then starts one), and is stopped again at the end
	const tomToken = await apiToken(request, 'tom.weber@example.com');
	const stopTom = () =>
		request.post(`${API}/TimeTracking/stop`, {
			headers: { Authorization: `Bearer ${tomToken}` },
			data: {}
		});
	await stopTom();

	await login(page, 'max.mueller@example.com');
	await page.goto('/organizations/mueller-software/terminal');
	await openLine(page, 'new-terminal');
	await page.getByPlaceholder('Name, z. B. Scanner Eingang').fill(terminal);
	await page.getByRole('button', { name: 'Schlüssel erstellen' }).click();
	const key = (await page.locator('code.select-all').textContent())?.trim() ?? '';
	expect(key).toMatch(/^tt_/);

	const punch = (badgeId: string) =>
		request.post(`${API}/terminal/punch`, {
			headers: { 'X-Api-Key': key },
			data: { badgeId }
		});
	const unknown = await punch(card);
	expect(unknown.status()).toBe(404);
	expect((await unknown.json()).code).toBe('terminal.unknownCard');

	await page.reload();
	const item = page.getByTestId('unknown-cards').locator('li', { hasText: `…${hint}` });
	await expect(item).toContainText(terminal);
	await item.getByRole('button', { name: 'Mitglied zuordnen' }).click();
	await item.getByRole('combobox').selectOption({ label: 'Tom Weber' });
	await item.getByRole('button', { name: 'Mitglied zuordnen' }).click();
	await expect(page.getByText('Karte zugeordnet.')).toBeVisible();
	await expect(page.getByTestId('unknown-cards').locator('li', { hasText: `…${hint}` })).toHaveCount(0);

	const ok = await punch(card.toLowerCase());
	try {
		expect(ok.status(), await ok.text()).toBe(200);
		const body = await ok.json();
		expect(body.action).toBe('Started');
		await openLine(page, 'punches');
		await page.getByRole('button', { name: 'Aktualisieren' }).click();
		await expect(page.getByTestId('punch-log').locator('tr', { hasText: terminal }).first()).toBeVisible();

		// A refused scan names its reason
		const refused = await request.post(`${API}/terminal/punch`, {
			headers: { 'X-Api-Key': key },
			data: { badgeId: card, scannedAt: '2020-01-01T08:00:00Z' }
		});
		expect((await refused.json()).code).toBe('terminal.scannedAtOutOfRange');
		await page.getByRole('button', { name: 'Aktualisieren' }).click();
		await expect(page.getByTestId('punch-log').locator('tr', { hasText: terminal }).first()).toContainText('Offline-Fensters');

		// Tom's history: the entry carries the terminal's name. After the rest of the suite the owner is
		// near the per-user rate limit, so this checks as Tom; one retry lands in the next limiter window.
		const day = await page.evaluate((iso: string) => {
			const d = new Date(iso);
			return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
		}, body.entry.startTime);
		await login(page, 'tom.weber@example.com');
		await expect(async () => {
			await page.goto(`/?date=${day}`);
			await expect(page.getByTestId('day-details').getByText(`Terminal ${terminal}`).first()).toBeVisible({ timeout: 5_000 });
		}).toPass({ timeout: 100_000, intervals: [65_000] });
	} finally {
		// Never leave Tom's timer running for the other specs
		await stopTom();
	}
});

/** Terminal rules: the owner changes the double-scan window in the Terminal section; out-of-range values are refused. */
test('terminal: rules are organization settings edited in the terminal section', async ({ page, request }) => {
	const token = await apiToken(request, 'max.mueller@example.com');
	const headers = { Authorization: `Bearer ${token}` };
	await login(page, 'max.mueller@example.com');
	await page.goto('/organizations/mueller-software/terminal');
	await openLine(page, 'terminal-rules');
	const rules = page.getByTestId('terminal-rules');
	const field = rules.getByLabel('Doppel-Scan-Fenster');

	await field.fill('4');
	await rules.getByRole('button', { name: 'Speichern' }).click();
	await expect(field).toHaveAttribute('aria-invalid', 'true');

	await field.fill('90');
	await rules.getByRole('button', { name: 'Speichern' }).click();
	await expect(page.getByText('Terminal-Regeln gespeichert.')).toBeVisible();
	const org = await (await request.get(`${API}/Organizations/mueller-software`, { headers })).json();
	expect(org.terminalDoubleScanSeconds).toBe(90);

	// Back to the default for other specs
	expect((await request.put(`${API}/Organizations/mueller-software/settings`, { headers, data: { terminalDoubleScanSeconds: 60 } })).ok()).toBeTruthy();
});

/** Card setup: the owner switches a terminal, two new cards appear with their numbers, one is assigned; nothing is booked. */
test('terminal: card setup lists new cards with the number the terminal shows', async ({ page, request }) => {
	const stamp = Date.now();
	const name = `E2E Anlernen ${stamp}`;
	const token = await apiToken(request, 'max.mueller@example.com');
	const headers = { Authorization: `Bearer ${token}` };
	const keys = `${API}/organizations/mueller-software/api-keys`;
	const { id, key } = await (await request.post(keys, { headers, data: { name } })).json();
	const terminal = { 'X-Api-Key': key };
	const state = async () => (await (await request.get(`${API}/terminal/state`, { headers: terminal })).json()).cardSetup;
	const scan = (n: number) =>
		request.post(`${API}/terminal/card-setup`, { headers: terminal, data: { badgeId: `${stamp.toString(16)}0${n}` } });

	try {
		await login(page, 'max.mueller@example.com');
		await page.goto('/organizations/mueller-software/terminal');
		const row = page.getByTestId('terminal-row').filter({ hasText: name });
		await expect(row.getByRole('button', { name: 'Karten anlernen' })).toBeDisabled();
		expect(await state()).toBe(false); // the terminal reports in
		await page.reload();
		await row.getByRole('button', { name: 'Karten anlernen' }).click();

		const setup = page.getByTestId('card-setup');
		await expect(setup).toContainText('Das Terminal schaltet gleich um');
		expect(await state()).toBe(true);
		await expect(setup).toContainText('Bereit.');
		expect((await (await scan(1)).json()).number).toBe(1);
		expect((await (await scan(2)).json()).number).toBe(2);

		const first = setup.getByRole('listitem').filter({ hasText: 'Karte 1' });
		await first.getByRole('combobox').selectOption({ label: 'Tom Weber' });
		await expect(setup.getByRole('listitem')).toHaveCount(2);
		await first.getByRole('button', { name: 'Zuordnen' }).click();
		await expect(first).toContainText('zugeordnet');
		await expect(first).toContainText('Tom Weber');

		// Still there after a reload; finishing hands the terminal back
		await page.reload();
		await expect(setup.getByRole('listitem')).toHaveCount(2);
		await page.setViewportSize({ width: 360, height: 800 });
		expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
		await page.screenshot({ path: 'test-results/card-setup-360.png', fullPage: true });
		await page.setViewportSize({ width: 1280, height: 900 });
		await page.screenshot({ path: 'test-results/card-setup-1280.png', fullPage: true });
		await setup.getByRole('button', { name: 'Fertig' }).click();
		await expect(setup).toHaveCount(0);
		expect(await state()).toBe(false);
		await expect(page.getByTestId('unknown-cards').locator('li', { hasText: `${stamp.toString(16)}02`.slice(-4).toUpperCase() })).toHaveCount(1);
	} finally {
		await request.delete(`${keys}/${id}`, { headers });
	}
});

/** What the device tells about itself is behind the info button; the list shows only the Wi-Fi symbol and a failed reader. */
test('terminal: the info button shows firmware and address, the list only signal and a failed reader', async ({ page, request }) => {
	const name = `E2E Angaben ${Date.now()}`;
	const token = await apiToken(request, 'max.mueller@example.com');
	const headers = { Authorization: `Bearer ${token}` };
	const keys = `${API}/organizations/mueller-software/api-keys`;
	const { id, key } = await (await request.post(keys, { headers, data: { name } })).json();
	try {
		const report = await request.post(`${API}/terminal/info`, {
			headers: { 'X-Api-Key': key },
			data: {
				device: 'eingang', firmwareVersion: '0.4.0', firmwareBuiltAt: '2026-12-28T10:00:00Z', ipAddress: '192.168.1.40',
				macAddress: 'AA:BB:CC:DD:EE:FF', wifiName: 'W'.repeat(32), wifiSignal: -61, uptimeSeconds: 3600,
				restartReason: 'Brownout', waitingScans: 2, readerOk: false
			}
		});
		expect(report.status()).toBe(200);
		await login(page, 'max.mueller@example.com');
		await page.goto('/organizations/mueller-software/terminal');
		const row = page.getByTestId('terminal-row').filter({ hasText: name });
		await expect(row.getByText('Der Kartenleser antwortet nicht.').first()).toBeVisible();
		await expect(row.getByRole('img', { name: 'WLAN-Signal: gut (-61 dBm)' })).toBeVisible();
		await expect(row.getByText('192.168.1.40')).toHaveCount(0);
		await page.screenshot({ path: 'test-results/terminal-list-1280.png', fullPage: true });
		await row.getByRole('button', { name: 'Angaben und Einstellungen des Geräts' }).click();
		const popup = page.getByRole('dialog', { name, exact: true });
		await expect(popup.getByText('192.168.1.40')).toBeVisible();
		await expect(popup.getByRole('definition').filter({ hasText: 'gut (-61 dBm)' })).toBeVisible();
		await expect(popup.getByText('Spannung zu niedrig')).toBeVisible();
		await page.screenshot({ path: 'test-results/terminal-info-1280.png' });
		await page.setViewportSize({ width: 360, height: 800 });
		expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
		await page.screenshot({ path: 'test-results/terminal-info-360.png' });
	} finally {
		await request.delete(`${keys}/${id}`, { headers });
	}
});

/** Settings per terminal: saved in the app, handed to the terminal with its next question; so is a restart. */
test('terminal: settings and a restart reach the terminal', async ({ page, request }) => {
	const name = `E2E Fernsteuerung ${Date.now()}`;
	const token = await apiToken(request, 'max.mueller@example.com');
	const headers = { Authorization: `Bearer ${token}` };
	const keys = `${API}/organizations/mueller-software/api-keys`;
	const { id, key } = await (await request.post(keys, { headers, data: { name } })).json();
	const terminal = { 'X-Api-Key': key };
	const state = async () => (await request.get(`${API}/terminal/state`, { headers: terminal })).json();
	try {
		await request.post(`${API}/terminal/info`, { headers: terminal, data: { firmwareVersion: '0.5.0', remoteSettings: true } });
		await login(page, 'max.mueller@example.com');
		await page.goto('/organizations/mueller-software/terminal');
		const row = page.getByTestId('terminal-row').filter({ hasText: name });
		await row.getByRole('button', { name: 'Angaben und Einstellungen des Geräts' }).click();
		const popup = page.getByRole('dialog', { name, exact: true });
		const settings = popup.getByTestId('terminal-settings');
		await settings.getByLabel('Helligkeit', { exact: false }).first().fill('20');
		await expect(settings.getByText('20 %')).toHaveCount(2); // the idle brightness follows
		await settings.getByLabel('Abdunkeln nach').selectOption({ label: '5 Minuten' });
		await settings.getByLabel('Sprache').selectOption({ label: 'English' });
		await settings.getByLabel('Nach einer Karte suchen').selectOption({ label: 'alle 2 Sekunden' });
		await settings.getByLabel('Töne beim Stempeln').uncheck();
		await page.screenshot({ path: 'test-results/terminal-settings-1280.png' });
		await page.setViewportSize({ width: 360, height: 800 });
		expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
		await page.screenshot({ path: 'test-results/terminal-settings-360.png' });
		await settings.getByRole('button', { name: 'Speichern' }).click();
		await expect(page.getByText('Das Terminal übernimmt es in wenigen Sekunden.')).toBeVisible();
		await expect(popup).toHaveCount(0); // closed, so the confirmation is not behind it
		expect((await state()).settings).toEqual({ brightness: 20, dimmedBrightness: 20, dimAfterSeconds: 300, sound: false, language: 'en', cardCheckMs: 2000 });
		expect((await state()).restartId).toBeNull();

		await row.getByRole('button', { name: 'Angaben und Einstellungen des Geräts' }).click();
		await expect(settings.getByLabel('Sprache')).toHaveValue('en');
		await settings.getByRole('button', { name: 'Neu starten' }).click();
		await page.getByRole('dialog', { name: 'neu starten?' }).getByRole('button', { name: 'Neu starten' }).click();
		await expect(page.getByText('Das Terminal startet gleich neu.')).toBeVisible();
		expect((await state()).restartId).toBeGreaterThan(0);
	} finally {
		await request.delete(`${keys}/${id}`, { headers });
	}
});
