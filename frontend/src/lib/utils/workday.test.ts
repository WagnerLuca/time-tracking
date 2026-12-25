import { describe, expect, it } from 'vitest';
import { atTime, endAfter, finishTime, netMinutes, requiredPause } from './workday';

const rules = [{ minHours: 6, pauseMinutes: 30 }, { minHours: 9, pauseMinutes: 45 }];
const auto = { auto: true, rules };
const at = (time: string) => Date.parse(`2026-11-18T${time}:00+01:00`);
const iso = (time: string) => new Date(at(time)).toISOString();
const running = (start: string) => ({ startTime: iso(start), isRunning: true });
const done = (start: string, end: string, pause = 0) => ({ startTime: iso(start), endTime: iso(end), pauseDurationMinutes: pause });

describe('workday', () => {
	it('asks for the largest pause, never more than the time beyond the threshold', () => {
		expect([360, 375, 480, 550, 600].map((m) => requiredPause(rules, m))).toEqual([0, 15, 30, 30, 45]);
		expect(requiredPause([], 600)).toBe(0);
	});

	it('nets the running day like the server will at the stop', () => {
		expect(netMinutes([running('08:00')], auto, at('12:00'))).toBe(240);
		expect(netMinutes([running('08:00')], auto, at('16:30'))).toBe(480);
		// A lunch gap of 45 minutes already counts as the break; a gap under 15 minutes does not
		expect(netMinutes([done('08:00', '12:00'), running('12:45')], auto, at('16:45'))).toBe(480);
		expect(netMinutes([done('08:00', '12:00'), running('12:10')], auto, at('16:10'))).toBe(450);
		// A stored pause is kept, not added on top
		expect(netMinutes([done('08:00', '15:00', 30), running('15:00')], auto, at('16:00'))).toBe(450);
	});

	it('counts stored pauses only without automatic pauses, and no failure entries', () => {
		const off = { auto: false, rules };
		expect(netMinutes([done('08:00', '12:00', 20), running('12:00')], off, at('17:00'))).toBe(520);
		expect(netMinutes([{ ...done('08:00', '23:00'), isFailure: true }], auto, at('17:00'))).toBe(0);
		expect(netMinutes([], auto, at('17:00'))).toBe(0);
	});

	it('finds the time the target is reached, pause included', () => {
		expect(finishTime([running('08:05')], auto, 480, at('10:00'))?.getTime()).toBe(at('16:35'));
		expect(finishTime([running('08:05')], auto, 0, at('10:00'))).toBeNull();
		expect(finishTime([running('08:05')], auto, 60, at('10:00'))).toBeNull();
		expect(finishTime([], auto, 60, at('10:00'))).toBeNull();
	});

	it('builds the end of an entry on its day or the next', () => {
		expect(atTime('2026-11-18', '08:00')).toBe('2026-11-18T08:00');
		expect(endAfter('2026-11-18T08:00', '16:30')).toBe('2026-11-18T16:30');
		expect(endAfter('2026-11-30T22:00', '06:00')).toBe('2026-12-01T06:00');
		expect(endAfter('2026-11-18T08:00', '08:00')).toBe('2026-11-18T08:00');
		expect([atTime('', '08:00'), endAfter('', '08:00'), endAfter('2026-11-18T08:00', '')]).toEqual(['', '', '']);
	});
});
