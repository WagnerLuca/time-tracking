import { describe, expect, it } from 'vitest';
import { absenceSpan, buildMonth, cellText, dayFacts, differenceText, hoursTint, rangeLabel, tintOf, type CalendarData } from './calendarDays';
import { emptyDaysOff } from './daysOff';
import type { AbsenceDayResponse, TimeEntryResponse, WorkScheduleResponse } from '$lib/api';

const WEEK = { weeklyWorkHours: 40, targetMon: 8, targetTue: 8, targetWed: 8, targetThu: 8, targetFri: 8 } as WorkScheduleResponse;
const entry = (day: string, minutes: number, extra: Partial<TimeEntryResponse> = {}) =>
	({ startTime: `${day}T08:00:00`, endTime: `${day}T16:00:00`, netDurationMinutes: minutes, ...extra }) as TimeEntryResponse;
const absence = (id: number, date: string, type = 'Vacation', extra: Partial<AbsenceDayResponse> = {}) => ({ id, date, type, ...extra }) as AbsenceDayResponse;

function data(part: Partial<CalendarData> = {}): CalendarData {
	return { entries: [], schedule: WEEK, periods: [], daysOff: emptyDaysOff(), frozen: new Map(), pending: new Set(), ...part };
}

const TODAY = '2026-11-18';
function cells(d: CalendarData) {
	const days = buildMonth(2026, 10, d, TODAY).flat().filter((x) => x !== null);
	return Object.fromEntries(days.map((x) => [x.key, cellText(x, TODAY)]));
}

describe('calendarDays', () => {
	it('lays the month out in weeks from Monday', () => {
		const weeks = buildMonth(2026, 10, data(), TODAY); // 1 November 2026 is a Sunday
		expect(weeks).toHaveLength(6);
		expect(weeks[0].map((d) => d?.key ?? null)).toEqual([null, null, null, null, null, null, '2026-11-01']);
		expect(weeks[2].find((d) => d?.isToday)).toBeUndefined();
		expect(weeks[3][2]).toMatchObject({ key: TODAY, isToday: true, targetMinutes: 480 });
	});

	it('gives every cell one word: missing end, absence, request, hours, holiday, nothing', () => {
		const off = emptyDaysOff();
		off.vacationDates.add('2026-11-10');
		off.sickDayDates.add('2026-11-11');
		off.otherAbsenceDates.add('2026-11-12');
		off.holidayDates.set('2026-11-17', 'Feiertag im Test');
		const c = cells(data({
			daysOff: off,
			pending: new Set(['2026-11-23']),
			entries: [entry('2026-11-09', 465), entry('2026-11-13', 0, { isFailure: true }), entry('2026-11-16', 60, { isRunning: true })]
		}));
		expect([c['2026-11-09'], c['2026-11-10'], c['2026-11-11'], c['2026-11-12'], c['2026-11-13'], c['2026-11-17'], c['2026-11-23']])
			.toEqual(['7:45', 'Urlaub', 'krank', 'weg', 'Ende fehlt', 'Feiertag', 'Antrag']);
		// A working day without an entry is only a dash, a weekend and the future are empty
		expect([c['2026-11-16'], c['2026-11-14'], c['2026-11-19']]).toEqual(['–', '', '']);
	});

	it('shows a closed month as it was frozen', () => {
		const frozen = new Map([['2026-11-02', { date: '2026-11-02', workedHours: 6.5, targetHours: 7, creditHours: 0, status: null }]]);
		const day = buildMonth(2026, 10, data({ frozen, entries: [entry('2026-11-02', 999)] }), TODAY).flat().find((d) => d?.key === '2026-11-02');
		expect(day).toMatchObject({ workedMinutes: 390, targetMinutes: 420, dayType: null });
	});

	it('colours hours by how far they are from the target', () => {
		const tints = (d: CalendarData) => (key: string) => {
			const day = buildMonth(2026, 10, d, TODAY).flat().find((x) => x?.key === key)!;
			return [hoursTint(day, d, TODAY), differenceText(day, d, TODAY)];
		};
		const off = emptyDaysOff();
		off.holidayDates.set('2026-11-17', '');
		const entries = [['02', 480], ['03', 476], ['04', 474], ['05', 420], ['06', 539], ['09', 540], ['14', 60], ['17', 90], ['18', 60]].map(([d, m]) => entry(`2026-11-${d}`, m as number));
		const at = tints(data({ entries: [...entries, entry('2026-11-10', 0, { isFailure: true })], daysOff: off }));
		expect(at('2026-11-02')).toEqual(['hours-over', 'genau im Soll']);
		expect(at('2026-11-03')).toEqual(['hours-over', '0:04 unter dem Soll']); // a few minutes do not turn it red
		expect(at('2026-11-04')).toEqual(['hours-under', '0:06 unter dem Soll']);
		expect(at('2026-11-05')).toEqual(['hours-under is-strong', '1:00 unter dem Soll']);
		expect(at('2026-11-06')).toEqual(['hours-over', '0:59 über dem Soll']);
		expect(at('2026-11-09')).toEqual(['hours-over is-strong', '1:00 über dem Soll']);
		expect(at('2026-11-14')).toEqual(['hours-over is-strong', '1:00 über dem Soll']); // Saturday: everything is on top
		expect(at('2026-11-17')[0]).toBe('hours-over is-strong');
		// No hours, a missing end, today and people without a schedule have nothing to compare
		for (const key of ['2026-11-11', '2026-11-10', TODAY]) expect(at(key)).toEqual(['', '']);
		expect(tints(data({ entries, schedule: null }))('2026-11-02')).toEqual(['', '']);
	});

	it('knows what a vacation day costs', () => {
		const off = emptyDaysOff();
		off.holidayDates.set('2026-12-24', '').set('2026-12-25', '');
		off.halfDayHolidays.add('2026-12-24');
		const f = dayFacts(data({ daysOff: off }));
		expect(['2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26'].map(f.cost)).toEqual([1, 0.5, 0, 0]);
		// Without a schedule Monday to Friday count
		expect(['2026-12-23', '2026-12-26'].map(dayFacts(data({ schedule: null })).cost)).toEqual([1, 0]);
	});

	it('joins an absence over the weekend, not over a working day or another kind', () => {
		const list = [absence(1, '2026-11-05'), absence(2, '2026-11-06'), absence(3, '2026-11-09'), absence(4, '2026-11-11'), absence(5, '2026-11-04', 'SickDay')];
		const d = data({ daysOff: { ...emptyDaysOff(), absences: list } });
		expect(absenceSpan(list[1], d).map((a) => a.id)).toEqual([1, 2, 3]);
		expect(absenceSpan(list[3], d).map((a) => a.id)).toEqual([4]);
	});

	it('names a day or a range', () => {
		expect(rangeLabel(TODAY, '')).toBe('Mittwoch, 18. November');
		expect(rangeLabel(TODAY, '2026-12-02')).toBe('18. November bis 2. Dezember');
	});
});

describe('hours the server compared to their target', () => {
	it('are tinted like the own calendar, without a comparison not at all', () => {
		expect([null, undefined].map((d) => tintOf(d, 480))).toEqual(['', '']);
		expect([-61, -59, -5, 0, 60].map((d) => tintOf(d, 480))).toEqual(['hours-under is-strong', 'hours-under', 'hours-over', 'hours-over', 'hours-over is-strong']);
	});
});
