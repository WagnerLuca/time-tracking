import { addDays, dateKey, daysBetween } from './dateHelpers';

/**
 * What a planned vacation costs and the one extra day that would make it much longer (a bridge day). Only a preview
 * for the form: the server counts the real days.
 */
export interface DayFacts {
	/** Vacation days this day would cost: 1, 0.5 (half holiday) or 0 (weekend, holiday, no working day). */
	cost: (day: string) => number;
	/** Already off for the person: vacation or any other absence. */
	absent: (day: string) => boolean;
}

export function vacationCost(from: string, to: string, facts: DayFacts): number {
	return daysBetween(from, to).reduce((sum, d) => sum + (facts.absent(d) ? 0 : facts.cost(d)), 0);
}

export interface BridgeDay {
	from: string;
	to: string;
	/** The extra day. */
	add: string;
	/** Consecutive free days with it. */
	free: number;
}

const next = (day: string, n: number) => dateKey(addDays(day, n));
/** Never walk further than this from the planned days. */
const REACH = 30;

/** Extending the plan by one day is worth a hint when it yields at least three more free days in a row. */
export function bridgeDay(from: string, to: string, facts: DayFacts, left: number, today: string): BridgeDay | null {
	const free = (d: string, a: string, b: string) => (d >= a && d <= b) || facts.absent(d) || facts.cost(d) < 1;
	const stretch = (a: string, b: string): [string, string] => {
		let x = a;
		let y = b;
		for (let i = 0; i < REACH && free(next(x, -1), a, b); i++) x = next(x, -1);
		for (let i = 0; i < REACH && free(next(y, 1), a, b); i++) y = next(y, 1);
		return [x, y];
	};
	const length = ([x, y]: [string, string]) => daysBetween(x, y).length;

	const now = stretch(from, to);
	let best: (BridgeDay & { gain: number }) | null = null;
	for (const add of [next(now[1], 1), next(now[0], -1)]) {
		if (add <= today) continue;
		const a = add < from ? add : from;
		const b = add > to ? add : to;
		if (vacationCost(a, b, facts) > left) continue;
		const total = length(stretch(a, b));
		const gain = total - length(now);
		if (gain >= 3 && (!best || gain > best.gain)) best = { from: a, to: b, add, free: total, gain };
	}
	return best && { from: best.from, to: best.to, add: best.add, free: best.free };
}
