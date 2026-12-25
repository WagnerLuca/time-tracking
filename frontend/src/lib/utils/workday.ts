import type { PauseRuleResponse, TimeEntryResponse } from '$lib/api';
import { addDays, dateKey } from './dateHelpers';

/**
 * Today's clock: the net time worked so far and when the day's target is reached. The server decides the automatic
 * pauses when a timer stops (backend `PauseRules.ApplyAsync`); this mirrors its rule for the timer that still runs,
 * so the clock does not jump back at the stop. Balances always come from the server.
 */
export interface PauseSettings {
	auto: boolean;
	rules: Pick<PauseRuleResponse, 'minHours' | 'pauseMinutes'>[];
}

const MIN_GAP = 15;
const MAX_SEARCH = 24 * 60;

/** Backend `PauseRules.RequiredPauseMinutes`: the largest pause of the exceeded rules, never more than the time beyond a threshold. */
export function requiredPause(rules: PauseSettings['rules'], workMinutes: number): number {
	let required = 0;
	for (const r of rules) {
		const over = workMinutes - (r.minHours ?? 0) * 60;
		if (over > 0) required = Math.max(required, Math.min(r.pauseMinutes ?? 0, Math.floor(over + 1e-6)));
	}
	return required;
}

type DayEntry = Pick<TimeEntryResponse, 'startTime' | 'endTime' | 'isRunning' | 'isFailure' | 'pauseDurationMinutes'>;

/** Net minutes of a day's entries at `nowMs` (the running one counts up to then; failure entries count nothing). */
export function netMinutes(entries: DayEntry[], pauses: PauseSettings, nowMs: number): number {
	const spans = entries
		.filter((e) => e.startTime && !e.isFailure && (e.isRunning || e.endTime))
		.map((e) => ({ start: Date.parse(e.startTime!), end: e.isRunning ? nowMs : Date.parse(e.endTime!), pause: e.pauseDurationMinutes ?? 0 }))
		.filter((s) => s.end > s.start)
		.sort((a, b) => a.start - b.start);
	const gross = spans.reduce((sum, s) => sum + (s.end - s.start) / 60_000, 0);
	const taken = spans.reduce((sum, s) => sum + s.pause, 0);
	if (!pauses.auto) return Math.max(0, gross - taken);

	let gaps = 0;
	let covered = spans[0]?.end ?? 0;
	for (const s of spans.slice(1)) {
		const gap = (s.start - covered) / 60_000;
		if (gap >= MIN_GAP) gaps += gap;
		covered = Math.max(covered, s.end);
	}
	// Pauses already on finished entries stay; only what the day still lacks is added
	const missing = Math.max(0, requiredPause(pauses.rules, gross) - Math.floor(gaps) - taken);
	return Math.max(0, gross - taken - missing);
}

/** When the running day reaches `needed` net minutes: null when it already has, or not within a day. */
export function finishTime(entries: DayEntry[], pauses: PauseSettings, needed: number, nowMs: number): Date | null {
	if (needed <= 0 || netMinutes(entries, pauses, nowMs) >= needed) return null;
	for (let m = 1; m <= MAX_SEARCH; m++) {
		const at = nowMs + m * 60_000;
		if (netMinutes(entries, pauses, at) >= needed) return new Date(at);
	}
	return null;
}

/** `day` ('YYYY-MM-DD') + 'HH:MM' as a datetime-local value; '' without a time. */
export function atTime(day: string, time: string): string {
	return day && time ? `${day}T${time}` : '';
}

/** The end of an entry that starts at `start` (datetime-local): a time before the start is on the next day. */
export function endAfter(start: string, time: string): string {
	const day = start.slice(0, 10);
	if (!day || !time) return '';
	return atTime(time < start.slice(11, 16) ? dateKey(addDays(day, 1)) : day, time);
}
