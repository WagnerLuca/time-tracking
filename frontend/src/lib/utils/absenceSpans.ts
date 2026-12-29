import type { AbsenceDayResponse, OrgRequestResponse } from '$lib/api';
import { addDays, dateKey } from './dateHelpers';
import { requestDays } from './requestDays';

/** Days off of one person that belong together: same kind, at most a weekend in between. */
export interface AbsenceSpan {
	userId: number;
	userName: string;
	type: string;
	customTypeName: string | null;
	from: string;
	to: string;
	/** Days that are entered (a weekend in between does not count). */
	days: number;
	isHalfDay: boolean;
	note: string;
	ids: number[];
}

export function buildAbsenceSpans(absences: AbsenceDayResponse[]): AbsenceSpan[] {
	const kind = (a: AbsenceDayResponse) => (a.customTypeId ? `c${a.customTypeId}` : (a.type ?? ''));
	const sorted = [...absences].sort((a, b) =>
		(a.userId ?? 0) - (b.userId ?? 0) || kind(a).localeCompare(kind(b)) || (a.date ?? '').localeCompare(b.date ?? ''));
	const spans: AbsenceSpan[] = [];
	let previous: AbsenceDayResponse | null = null;
	for (const a of sorted) {
		const date = a.date ?? '';
		const current = spans[spans.length - 1];
		if (previous && previous.userId === a.userId && kind(previous) === kind(a) && date > current.to && date <= dateKey(addDays(current.to, 3))) {
			current.to = date;
			current.days++;
			current.ids.push(a.id ?? 0);
			current.note ||= a.note ?? '';
		} else {
			spans.push({
				userId: a.userId ?? 0,
				userName: `${a.userFirstName ?? ''} ${a.userLastName ?? ''}`.trim(),
				type: a.type ?? '',
				customTypeName: a.customTypeName ?? null,
				from: date,
				to: date,
				days: 1,
				isHalfDay: a.isHalfDay ?? false,
				note: a.note ?? '',
				ids: [a.id ?? 0]
			});
		}
		previous = a;
	}
	return spans.sort((a, b) => a.from.localeCompare(b.from) || a.userName.localeCompare(b.userName));
}

/** A bar on a person's line of the month. */
export interface MonthBar {
	from: string;
	to: string;
	/** First and last day of the month it covers (1-based). */
	start: number;
	end: number;
	kind: 'vacation' | 'sick' | 'other' | 'pending';
	half: boolean;
	/** The absence; null for a request. */
	span: AbsenceSpan | null;
}

/** The bars of every person in a month ('YYYY-MM'): what is entered, and what is asked for. */
export function monthBars(month: string, spans: AbsenceSpan[], requests: OrgRequestResponse[] = []): Map<number, MonthBar[]> {
	const last = new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate();
	const bars = new Map<number, MonthBar[]>();
	const add = (userId: number, from: string, to: string, rest: Pick<MonthBar, 'kind' | 'half' | 'span'>) => {
		if (to.slice(0, 7) < month || from.slice(0, 7) > month) return;
		const bar = { from, to, start: from < month ? 1 : Number(from.slice(8)), end: to.slice(0, 7) > month ? last : Number(to.slice(8)), ...rest };
		bars.set(userId, [...(bars.get(userId) ?? []), bar]);
	};
	for (const span of spans) add(span.userId, span.from, span.to, { kind: span.type === 'Vacation' ? 'vacation' : span.type === 'SickDay' ? 'sick' : 'other', half: span.isHalfDay && span.days === 1, span });
	for (const r of requests) {
		if (r.type !== 'RequestAbsence' || r.userId == null) continue;
		const days = requestDays(r).sort();
		if (days.length > 0) add(r.userId, days[0], days[days.length - 1], { kind: 'pending', half: false, span: null });
	}
	return bars;
}
