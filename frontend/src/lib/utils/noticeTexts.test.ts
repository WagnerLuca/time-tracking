import { describe, expect, it } from 'vitest';
import { t } from '$lib/i18n';
import { noticeTarget, noticeText, noticeTitle } from './noticeTexts';

describe('notice texts', () => {
	it('names known notices in the user’s language and keeps unknown ones', () => {
		expect(noticeTitle({ type: 'TimerReminder', title: 'Timer' })).toBe(t('nav.notifications.reminderTitle'));
		expect(noticeTitle({ type: 'Somethingnew', title: 'New' } as never)).toBe('New');
		expect(noticeText({ type: 'Somethingnew', message: 'Text' } as never, null, 1)).toBe('Text');
	});
	it('says which day an auto-stopped timer belongs to', () => {
		expect(noticeText({ type: 'FailureEntry', message: '', relatedEntityId: 3 }, '2026-10-14', 1)).toBe(t('nav.notifications.failureStarted', { date: '14.10.2026' }));
		expect(noticeText({ type: 'FailureEntry', message: '', relatedEntityId: 3 }, null, 1)).toBe(t('nav.notifications.failureCorrect'));
	});
	it('names the organization whose rules changed', () => {
		expect(noticeText({ type: 'SettingsChanged', message: 'The rules for "Acme" have been updated by an administrator.', relatedEntityId: null }, null, 1)).toBe('Die Regeln von „Acme“ wurden geändert.');
	});
	it('leads to the changed rules of the right organization', () => {
		const n = { type: 'SettingsChanged', message: '', relatedEntityId: null, organizationId: 2 } as const;
		expect(noticeTarget(n, [], 1, (id) => (id === 2 ? 'acme' : null)).href).toBe('/organizations/acme/settings');
		expect(noticeTarget(n, [], 1, () => null).href).toBeNull();
	});
});
