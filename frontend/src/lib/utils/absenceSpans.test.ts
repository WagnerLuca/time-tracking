import { describe, expect, it } from 'vitest';
import type { AbsenceDayResponse, OrgRequestResponse } from '$lib/api';
import { buildAbsenceSpans, monthBars } from './absenceSpans';

let id = 0;
const day = (userId: number, date: string, more: Partial<AbsenceDayResponse> = {}): AbsenceDayResponse =>
	({ id: ++id, userId, date, type: 'Vacation', userFirstName: `P${userId}`, userLastName: 'X', ...more });

describe('absence spans', () => {
	it('joins days over a weekend, not over a gap, another kind or another person', () => {
		const spans = buildAbsenceSpans([
			day(1, '2026-10-05'), day(1, '2026-10-01'), day(1, '2026-10-02', { note: 'Meer' }),
			day(1, '2026-10-12'), day(1, '2026-10-06', { type: 'SickDay' }), day(2, '2026-10-06')
		]);
		expect(spans.map((s) => [s.userId, s.type, s.from, s.to, s.days])).toEqual([
			[1, 'Vacation', '2026-10-01', '2026-10-05', 3],
			[1, 'SickDay', '2026-10-06', '2026-10-06', 1],
			[2, 'Vacation', '2026-10-06', '2026-10-06', 1],
			[1, 'Vacation', '2026-10-12', '2026-10-12', 1]
		]);
		expect(spans[0].note).toBe('Meer');
		expect(spans[0].ids).toHaveLength(3);
	});

	it('keeps two half days of the same date and custom types apart', () => {
		const half = { isHalfDay: true };
		expect(buildAbsenceSpans([day(1, '2026-10-01', half), day(1, '2026-10-01', half)])).toHaveLength(2);
		expect(buildAbsenceSpans([day(1, '2026-10-01', { type: 'Other' }), day(1, '2026-10-02', { type: 'Other', customTypeId: 7, customTypeName: 'Schule' })])).toHaveLength(2);
	});

	it('cuts the bars at the month and adds what is asked for', () => {
		const spans = buildAbsenceSpans([
			day(1, '2026-10-30'), day(1, '2026-11-02'), day(2, '2026-11-30', { type: 'SickDay', isHalfDay: true }), day(3, '2026-12-01'), day(5, '2026-11-10', { type: 'Other', customTypeName: 'Dienstreise' })
		]);
		const request = (data: unknown, type = 'RequestAbsence') => ({ id: 1, userId: 4, type, requestData: JSON.stringify(data) }) as OrgRequestResponse;
		const bars = monthBars('2026-11', spans, [request({ dates: ['2026-11-27', '2026-12-03'] }), request({ startTime: '2026-11-03T08:00:00' }, 'EditPastEntry'), request({ dates: [] })]);
		expect([...bars.keys()].sort()).toEqual([1, 2, 4, 5]);
		expect(bars.get(5)).toMatchObject([{ start: 10, end: 10, kind: 'other' }]);
		expect(bars.get(1)).toMatchObject([{ start: 1, end: 2, kind: 'vacation', half: false }]);
		expect(bars.get(2)).toMatchObject([{ start: 30, end: 30, kind: 'sick', half: true }]);
		expect(bars.get(4)).toMatchObject([{ start: 27, end: 30, kind: 'pending', span: null }]);
	});
});
