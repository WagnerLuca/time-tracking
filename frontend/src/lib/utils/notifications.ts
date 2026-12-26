import { dateKey } from './dateHelpers';

/** Notification types the bell shows (the request decisions are shown via the user-notifications request list). */
export const DECISION_TYPES = ['RequestAccepted', 'RequestDeclined'];

interface NotificationLike {
	type?: string | null;
	message?: string | null;
	relatedEntityId?: number | null;
}

/** The first dd.MM.yyyy date in a notification message as YYYY-MM-DD. */
function messageDate(message?: string | null): string | null {
	const m = message?.match(/(\d{2})\.(\d{2})\.(\d{4})/);
	return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
}

/**
 * A CoreHoursViolation notice: its day, when it is about someone else (`relatedEntityId` is the
 * affected member) their name from the message ("Tom Weber did not keep … on 03.03.2026 …"), and
 * whether the day was only checked later by the catch-up ("… (checked late).").
 */
export function coreHoursNotice(
	n: NotificationLike,
	currentUserId: number | null | undefined
): { date: string | null; name: string | null; late: boolean } {
	const own = n.relatedEntityId == null || n.relatedEntityId === currentUserId;
	return {
		date: messageDate(n.message),
		name: own ? null : (n.message?.match(/^(.+?) did not keep the core working hours/)?.[1] ?? null),
		late: n.message?.includes('(checked late)') ?? false
	};
}

/**
 * Where a notification leads. FailureEntry carries the entry id (`relatedEntityId`); the day
 * comes from that entry when it is still among the open failures, else from the start time
 * in the message ("… started 30.09.2026 08:00 …", org-local). A TimerReminder is about the
 * running timer, so it leads to the start page. A CoreHoursViolation leads to the day on
 * the start page for the member themselves, to the member's page (in `orgSlug(organizationId)`) for admins.
 */
/**
 * A VacationExpiry notice's figures, read from the server's sentence
 * ("5 vacation days left, 3 lapse after 31.03.2027 unless taken."); null when it does not match.
 */
export function vacationExpiryNotice(message: string | null | undefined): { left: number; lapsing: number; date: string } | null {
	const m = /^([\d.]+) vacation days left, ([\d.]+) lapse after (\d{2})\.(\d{2})\.(\d{4})/.exec(message ?? '');
	return m ? { left: Number(m[1]), lapsing: Number(m[2]), date: `${m[5]}-${m[4]}-${m[3]}` } : null;
}

export function notificationTarget(
	n: NotificationLike & { organizationId?: number | null },
	entries: { id?: number; startTime?: string }[],
	currentUserId?: number | null,
	orgSlug?: (orgId: number) => string | null | undefined
): { href: string | null; date: string | null } {
	if (n.type === 'TimerReminder') return { href: '/', date: null };
	if (n.type === 'CoreHoursViolation') {
		const date = messageDate(n.message);
		const slug = n.organizationId != null ? orgSlug?.(n.organizationId) : null;
		if (n.relatedEntityId != null && n.relatedEntityId !== currentUserId)
			return { href: slug ? `/organizations/${slug}/members/${n.relatedEntityId}` : null, date };
		return { href: date ? `/?date=${date}` : '/', date };
	}
	if (n.type !== 'FailureEntry') return { href: null, date: null };
	const id = n.relatedEntityId ?? null;
	const entry = id != null ? entries.find((e) => e.id === id) : undefined;
	const date = entry?.startTime ? dateKey(new Date(entry.startTime)) : messageDate(n.message);
	if (!date) return { href: '/', date: null };
	return { href: id != null ? `/?date=${date}&entry=${id}` : `/?date=${date}`, date };
}

/** Unread notifications the bell lists: request decisions are left out (they show as requests). */
export function bellNotifications<T extends NotificationLike & { isRead?: boolean }>(items: T[]): T[] {
	return items.filter((n) => !n.isRead && !DECISION_TYPES.includes(n.type ?? ''));
}

/** Decision notifications belonging to the given request ids (marked read together with the request). */
export function decisionNotificationIds(items: (NotificationLike & { id?: number; isRead?: boolean })[], requestIds: number[]): number[] {
	return items
		.filter((n) => !n.isRead && DECISION_TYPES.includes(n.type ?? '') && n.relatedEntityId != null && requestIds.includes(n.relatedEntityId))
		.map((n) => n.id!)
		.filter((id) => id != null);
}

/**
 * Notices for the inbox: unread, no request decisions (they show as requests), and no FailureEntry notice — the inbox
 * lists the open entry itself, and once that is corrected or deleted nothing is left to do. Only when the open entries
 * could not be loaded (null) the notice stands in for them.
 */
export function inboxNotices<T extends NotificationLike & { isRead?: boolean }>(items: T[], openFailureIds: (number | undefined)[] | null): T[] {
	return bellNotifications(items).filter((n) => !(n.type === 'FailureEntry' && n.relatedEntityId != null && openFailureIds));
}

/** Unread FailureEntry notices whose entry has been corrected or deleted meanwhile. */
export function settledFailureNotices(items: (NotificationLike & { id?: number })[], openFailureIds: (number | undefined)[]): number[] {
	return items.filter((n) => n.type === 'FailureEntry' && n.id != null && n.relatedEntityId != null && !openFailureIds.includes(n.relatedEntityId)).map((n) => n.id!);
}

/** The caller's own requests that still wait for a decision, newest first. */
export function openOwnRequests<T extends { status?: string | null; createdAt?: string | null }>(items: T[]): T[] {
	return items.filter((r) => r.status === 'Pending').sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
}
