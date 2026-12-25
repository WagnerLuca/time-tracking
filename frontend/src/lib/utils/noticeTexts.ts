import type { NotificationResponse } from '$lib/api';
import { t } from '$lib/i18n';
import { formatDate, formatNumber } from './formatters';
import { coreHoursNotice, notificationTarget, vacationExpiryNotice } from './notifications';

/** A notice in the user's language (the server's texts are English): shared by the inbox and the start page. */
export function noticeTitle(n: Pick<NotificationResponse, 'type' | 'title'>): string {
	switch (n.type) {
		case 'FailureEntry': return t('nav.notifications.failureTitle');
		case 'TimerReminder': return t('nav.notifications.reminderTitle');
		case 'SettingsChanged': return t('nav.notifications.settingsTitle');
		case 'CoreHoursViolation': return t('nav.notifications.coreHoursTitle');
		case 'VacationExpiry': return t('nav.notifications.vacationExpiryTitle');
		default: return n.title ?? '';
	}
}

export function noticeText(n: Pick<NotificationResponse, 'type' | 'message' | 'relatedEntityId'>, date: string | null, userId: number | null | undefined): string {
	if (n.type === 'FailureEntry') return date ? t('nav.notifications.failureStarted', { date: formatDate(date) }) : t('nav.notifications.failureCorrect');
	if (n.type === 'TimerReminder') return t('nav.notifications.reminderText');
	if (n.type === 'SettingsChanged') {
		const name = n.message?.match(/"(.+)"/)?.[1];
		if (name) return t('nav.notifications.settingsText', { name });
	}
	if (n.type === 'CoreHoursViolation') {
		const { date: day, name, late } = coreHoursNotice(n, userId);
		const d = day ? formatDate(day) : '';
		const text = name ? t('nav.notifications.coreHoursOther', { name, date: d }) : t('nav.notifications.coreHoursOwn', { date: d });
		return late ? `${text} ${t('nav.notifications.coreHoursLate')}` : text;
	}
	if (n.type === 'VacationExpiry') {
		const v = vacationExpiryNotice(n.message);
		if (v) return t('nav.notifications.vacationExpiryText', { left: formatNumber(v.left), lapsing: formatNumber(v.lapsing), date: formatDate(v.date) });
	}
	return n.message ?? '';
}

export function noticeTarget(
	n: Pick<NotificationResponse, 'type' | 'message' | 'relatedEntityId' | 'organizationId'>,
	failures: { id?: number; startTime?: string }[],
	userId: number | null | undefined,
	orgSlug: (orgId: number) => string | null | undefined
): { href: string | null; date: string | null } {
	if (n.type === 'SettingsChanged') {
		const slug = n.organizationId != null ? orgSlug(n.organizationId) : null;
		return { href: slug ? `/organizations/${slug}/settings` : null, date: null };
	}
	return notificationTarget(n, failures, userId, orgSlug);
}
