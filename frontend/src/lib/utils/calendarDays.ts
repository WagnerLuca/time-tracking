import type { AbsenceDayResponse, FrozenDayResponse, TimeEntryResponse, WorkScheduleResponse } from '$lib/api';
import { frozenDayLabel, frozenDayType } from './closedPeriods';
import { addDays, dateKey, parseDateKey } from './dateHelpers';
import type { DaysOffData } from './daysOff';
import { absenceTypeLabel, formatDate, formatHm } from './formatters';
import type { DayFacts } from './freeDays';
import { getAbsenceCredit, getDayTarget, getDayType, getDayTypeLabel } from './scheduleHelpers';
import { t } from '$lib/i18n';

/** What the month calendar knows about a person; one object, so every helper looks at the same data. */
export interface CalendarData {
	entries: TimeEntryResponse[];
	schedule: WorkScheduleResponse | null;
	periods: WorkScheduleResponse[];
	daysOff: DaysOffData;
	/** Days of closed months as frozen when they were closed (issue #81). */
	frozen: Map<string, FrozenDayResponse>;
	/** Days of open requests. */
	pending: Set<string>;
}

export interface CalendarDay {
	key: string;
	date: Date;
	isToday: boolean;
	isWeekend: boolean;
	workedMinutes: number;
	creditedMinutes: number;
	targetMinutes: number;
	/** A timer on this day was stopped automatically and still needs its real end. */
	hasFailure: boolean;
	dayType: 'holiday' | 'sick' | 'vacation' | 'other-absence' | null;
	dayTypeLabel: string;
	pending: boolean;
}

export function buildDay(date: Date, data: CalendarData, today: string): CalendarDay {
	const { daysOff: off, schedule, periods } = data;
	const key = dateKey(date);
	const entries = data.entries.filter((e) => e.startTime && !e.isRunning && dateKey(new Date(e.startTime)) === key);
	const frozen = data.frozen.get(key);
	const worked = frozen ? Math.round((frozen.workedHours ?? 0) * 60) : entries.reduce((s, e) => s + (e.netDurationMinutes ?? e.durationMinutes ?? 0), 0);
	return {
		key,
		date,
		isToday: key === today,
		isWeekend: date.getDay() === 0 || date.getDay() === 6,
		workedMinutes: worked,
		creditedMinutes: frozen ? (frozen.creditHours ?? 0) * 60
			: getAbsenceCredit(date, schedule, off.holidayDates, off.sickDayDates, off.vacationDates, off.otherAbsenceDates, periods, off.halfDayAbsences, off.halfDayHolidays,
				{ noCredit: off.customNoCreditDates, topUp: off.customTopUpDates }, worked),
		targetMinutes: frozen ? (frozen.targetHours ?? 0) * 60 : getDayTarget(date, schedule, off.holidayDates, periods, off.halfDayHolidays),
		hasFailure: entries.some((e) => e.isFailure),
		dayType: frozen ? frozenDayType(frozen) : getDayType(key, off.holidayDates, off.sickDayDates, off.vacationDates, off.otherAbsenceDates, off.halfDayHolidays),
		dayTypeLabel: frozen ? frozenDayLabel(frozen) : getDayTypeLabel(key, off.holidayDates, off.sickDayDates, off.vacationDates, off.otherAbsenceDates, off.halfDayHolidays, off.halfDayAbsences, off.customTypeDates),
		pending: data.pending.has(key)
	};
}

/** The month in weeks from Monday; null = a day of a neighbouring month. */
export function buildMonth(year: number, month: number, data: CalendarData, today = dateKey(new Date())): (CalendarDay | null)[][] {
	const first = new Date(year, month, 1);
	const weeks: (CalendarDay | null)[][] = [];
	for (let monday = addDays(first, -((first.getDay() + 6) % 7)); monday < new Date(year, month + 1, 1); monday = addDays(monday, 7)) {
		weeks.push(Array.from({ length: 7 }, (_, i) => {
			const date = addDays(monday, i);
			return date.getMonth() === month ? buildDay(date, data, today) : null;
		}));
	}
	return weeks;
}

/** The one thing a cell says besides its number. */
export function cellText(day: CalendarDay, today: string): string {
	if (day.hasFailure) return t('calendar.cell.missingEnd');
	if (day.dayType && day.dayType !== 'holiday') {
		if (day.dayType === 'vacation') return t('calendar.cell.vacation');
		return day.dayType === 'sick' ? t('calendar.cell.sick') : t('calendar.cell.other');
	}
	if (day.pending) return t('calendar.cell.request');
	if (day.workedMinutes > 0) return formatHm(day.workedMinutes);
	if (day.dayType === 'holiday') return t('calendar.cell.holiday');
	return day.targetMinutes > 0 && day.key < today ? '–' : '';
}

/** Shorter by up to this many minutes still counts as reached. */
const TARGET_TOLERANCE = 5;

/**
 * How a finished day's hours compare to its target: minutes over (+) or under (−), credits for half days off included.
 * Null when there is nothing to compare: no hours, today (still going), a missing end, or no known work schedule.
 */
export function targetDifference(day: CalendarDay, data: CalendarData, today: string): number | null {
	if (day.workedMinutes <= 0 || day.key >= today || day.hasFailure) return null;
	const planned = data.frozen.has(day.key) || [...data.periods, ...(data.schedule ? [data.schedule] : [])].some((p) => (p.weeklyWorkHours ?? 0) > 0);
	return planned ? Math.round(day.workedMinutes + day.creditedMinutes - day.targetMinutes) : null;
}

/** The colour of hours that are `diff` minutes off their target: soft green or red, stronger from an eighth of the target (one hour of eight). */
export function tintOf(diff: number | null | undefined, targetMinutes: number): string {
	if (diff == null) return '';
	const strong = Math.abs(diff) >= targetMinutes / 8 ? ' is-strong' : '';
	return (diff >= -TARGET_TOLERANCE ? 'hours-over' : 'hours-under') + strong;
}
export const hoursTint = (day: CalendarDay, data: CalendarData, today: string): string => tintOf(targetDifference(day, data, today), day.targetMinutes);

/** "0:50 unter dem Soll"; '' when there is nothing to compare. */
export function differenceOf(diff: number | null | undefined): string {
	if (diff == null) return '';
	if (diff === 0) return t('calendar.target.met');
	return t(diff > 0 ? 'calendar.target.over' : 'calendar.target.under', { time: formatHm(Math.abs(diff)) });
}
export const differenceText = (day: CalendarDay, data: CalendarData, today: string): string => differenceOf(targetDifference(day, data, today));

/** What a vacation on a day would cost the person; without a work schedule Monday to Friday count. */
export function dayFacts(data: CalendarData): DayFacts {
	const { daysOff: off, schedule, periods } = data;
	const planned = [...periods, ...(schedule ? [schedule] : [])].some((p) => (p.weeklyWorkHours ?? 0) > 0);
	return {
		absent: (d) => off.sickDayDates.has(d) || off.vacationDates.has(d) || off.otherAbsenceDates.has(d),
		cost: (d) => {
			const date = parseDateKey(d);
			const works = planned ? getDayTarget(date, schedule, new Set(), periods) > 0 : date.getDay() % 6 !== 0;
			if (!works) return 0;
			return off.holidayDates.has(d) ? (off.halfDayHolidays.has(d) ? 0.5 : 0) : 1;
		}
	};
}

const kindOf = (a: AbsenceDayResponse) => `${a.type}|${a.customTypeId ?? ''}|${a.isHalfDay ?? false}`;

/** The run of equal absences around `a` (weekends and holidays in between do not end it), oldest first. */
export function absenceSpan(a: AbsenceDayResponse, data: CalendarData): AbsenceDayResponse[] {
	const facts = dayFacts(data);
	const same = new Map(data.daysOff.absences.filter((x) => kindOf(x) === kindOf(a)).map((x) => [x.date!, x]));
	const walk = (step: number) => {
		const out: AbsenceDayResponse[] = [];
		for (let d = addDays(a.date!, step), quiet = 0; quiet < 7; d = addDays(d, step)) {
			const hit = same.get(dateKey(d));
			if (hit) {
				out.push(hit);
				quiet = 0;
			} else if (facts.cost(dateKey(d)) > 0) break;
			else quiet++;
		}
		return out;
	};
	return [...walk(-1).reverse(), a, ...walk(1)];
}

export const absenceName = (a: AbsenceDayResponse) => (a.customTypeName ?? absenceTypeLabel(a.type)) + (a.isHalfDay ? ` ${t('format.dayType.halfDay')}` : '');

/** "Mittwoch, 18. November" or "18. November bis 2. Dezember". */
export function rangeLabel(from: string, to: string): string {
	if (!to || to === from) return formatDate(from, { weekday: 'long', day: 'numeric', month: 'long' });
	const short = (d: string) => formatDate(d, { day: 'numeric', month: 'long' });
	return t('calendar.range', { from: short(from), to: short(to) });
}
