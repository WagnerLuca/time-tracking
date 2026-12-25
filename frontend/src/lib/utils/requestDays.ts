import type { OrgRequestResponse } from '$lib/api';
import { dateKey } from './dateHelpers';

/** The days an open request is about ('YYYY-MM-DD'), so the calendar can mark them; empty for requests without a day. */
export function requestDays(req: Pick<OrgRequestResponse, 'type' | 'requestData'>): string[] {
	if (!req.requestData) return [];
	try {
		// camelCase from the frontend, PascalCase from the backend (manual entries)
		const data = JSON.parse(req.requestData) as { dates?: unknown; startTime?: string; StartTime?: string };
		if (req.type === 'RequestAbsence') return Array.isArray(data.dates) ? data.dates.map((d) => String(d).slice(0, 10)) : [];
		if (req.type === 'EditPastEntry' || req.type === 'AddManualEntry') {
			const start = data.startTime ?? data.StartTime;
			return start ? [dateKey(new Date(start))] : [];
		}
	} catch { /* not JSON: a request without days */ }
	return [];
}
