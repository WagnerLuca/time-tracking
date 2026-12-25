import { describe, expect, it } from 'vitest';
import { bridgeDay, vacationCost, type DayFacts } from './freeDays';
import { parseDateKey } from './dateHelpers';

/** Mon–Fri; Ascension Day on Thursday 14 May 2026, a half holiday on 24 December. */
const facts = (absent: string[] = []): DayFacts => ({
	cost: (d) => {
		const dow = parseDateKey(d).getDay();
		return dow === 0 || dow === 6 || d === '2026-05-14' ? 0 : d === '2026-12-24' ? 0.5 : 1;
	},
	absent: (d) => absent.includes(d)
});

describe('freeDays', () => {
	it('counts working days only, half holidays half, days already off not again', () => {
		expect(vacationCost('2026-05-11', '2026-05-17', facts())).toBe(4);
		expect(vacationCost('2026-12-24', '2026-12-24', facts())).toBe(0.5);
		expect(vacationCost('2026-05-11', '2026-05-12', facts(['2026-05-11']))).toBe(1);
	});

	it('suggests the one day that joins the holiday to the weekend', () => {
		// Wednesday off + Ascension Day: Friday makes it Wed–Sun
		expect(bridgeDay('2026-05-13', '2026-05-13', facts(), 10, '2026-05-01')).toEqual({ from: '2026-05-13', to: '2026-05-15', add: '2026-05-15', free: 5 });
		// Friday off: Mon–Thu is too far, the Monday only adds one day
		expect(bridgeDay('2026-06-12', '2026-06-12', facts(), 10, '2026-05-01')).toBeNull();
	});

	it('stays quiet without enough days left or when the day is over', () => {
		expect(bridgeDay('2026-05-13', '2026-05-13', facts(), 1, '2026-05-01')).toBeNull();
		expect(bridgeDay('2026-05-13', '2026-05-13', facts(), 10, '2026-05-15')).toBeNull();
	});
});
