import { expect, test } from '@playwright/test';
import { API, apiToken, login } from './helpers';

const SLUG = 'mueller-software';

/** An admin changes a rule: the member reads what changed and by whom, on the start page, above the rules and in the history. */
test('a changed rule is announced with name and values, a technical one is only in the admins’ history', async ({ page, request }) => {
	const headers = { Authorization: `Bearer ${await apiToken(request, 'anna.schmidt@example.com')}` };
	const settings = async (data: object) => expect((await request.put(`${API}/organizations/${SLUG}/settings`, { headers, data })).ok()).toBeTruthy();
	const org = await (await request.get(`${API}/organizations/${SLUG}`, { headers })).json();
	const scan = 61 + (Date.now() % 500);
	const text = 'Resturlaub, der ins nächste Jahr geht: alle Tage → 7 Tage';
	await settings({ clearVacationCarryOverMaxDays: true });
	try {
		await settings({ vacationCarryOverMaxDays: 7, terminalDoubleScanSeconds: scan });

		await login(page, 'tom.weber@example.com');
		const box = page.getByTestId('need-box');
		for (let i = 0; i < 15 && !(await box.innerText()).includes(text); i++) await box.getByRole('button', { name: /weitere/ }).click();
		await expect(box).toContainText('Anna Schmidt hat Regeln geändert');
		await expect(box).toContainText(text);
		await expect(box).not.toContainText('Terminal');

		// "Ansehen" leads to the rules: the latest changes above, the history folded away at the very end
		await box.getByRole('link', { name: 'Ansehen' }).click();
		await expect(page.getByTestId('recent-changes')).toContainText(text);
		await expect(page.getByTestId('recent-changes')).toContainText('von Anna Schmidt');
		await expect(page.getByTestId('rule-history')).toHaveCount(0);
		await page.getByTestId('line-changes').getByRole('button').first().click();
		await expect(page.getByTestId('rule-change').filter({ hasText: text }).last()).toBeVisible();
		await expect(page.getByTestId('rule-history')).not.toContainText('Terminal');

		// Admins find the same history at the end of the company's settings, technical rules included
		await login(page, 'max.mueller@example.com');
		await page.goto(`/organizations/${SLUG}`);
		await page.getByTestId('line-changes').getByRole('button').first().click();
		await expect(page.getByTestId('rule-history')).toContainText(`→ ${scan} Sekunden`);
		await page.setViewportSize({ width: 360, height: 740 });
		expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
	} finally {
		await settings(org.vacationCarryOverMaxDays == null ? { clearVacationCarryOverMaxDays: true } : { vacationCarryOverMaxDays: org.vacationCarryOverMaxDays });
		await settings({ terminalDoubleScanSeconds: 60 });
	}
});
