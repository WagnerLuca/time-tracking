import { absenceDayApi, requestsApi } from '$lib/apiClient';
import type { AbsenceType, RequestType } from '$lib/api';
import { daysBetween } from './dateHelpers';

const RequestAbsence = 6 as RequestType;

export interface AbsenceForm {
	from: string;
	/** Inclusive; empty = one day. */
	to: string;
	/** '0' sick, '1' vacation, '2' other, 'c{id}' an organization's own type. */
	type: string;
	halfDay: boolean;
	note: string;
}

export function parseAbsenceType(value: string): { type: AbsenceType; customTypeId?: number } {
	if (value.startsWith('c')) return { type: 2 as AbsenceType, customTypeId: parseInt(value.slice(1), 10) };
	return { type: parseInt(value, 10) as AbsenceType };
}

/**
 * Saves an absence for a range of days in one call (the server keeps the person's working days; all or nothing) — or sends
 * it as a request. Returns the number of requested days, 0 when it was saved.
 */
export async function saveAbsence(slug: string, form: AbsenceForm, how: { userId: number; isAdmin: boolean; request: boolean }): Promise<number> {
	const { type, customTypeId } = parseAbsenceType(form.type);
	const note = form.note.trim() || undefined;
	const to = form.to || form.from;
	if (how.request) {
		const dates = daysBetween(form.from, to);
		await requestsApi.apiV1OrganizationsSlugRequestsPost(slug, {
			type: RequestAbsence,
			message: note,
			requestData: JSON.stringify({ dates, type, customTypeId, isHalfDay: form.halfDay, note })
		});
		return dates.length;
	}
	const range = { from: form.from, to, type, customTypeId, isHalfDay: form.halfDay, note };
	if (how.isAdmin) await absenceDayApi.apiV1OrganizationsSlugAbsencesAdminRangePost(slug, { ...range, userId: how.userId });
	else await absenceDayApi.apiV1OrganizationsSlugAbsencesRangePost(slug, range);
	return 0;
}
