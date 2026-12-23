import { afterEach, describe, expect, it } from 'vitest';
import { locale } from '$lib/stores/locale.svelte';
import { axisTicks, labelIndexes, lineSegments } from './charts';
import { averageActive, formatMs, formatRate, serverErrorRate, sortEndpoints } from './operations';

afterEach(() => locale.set('de'));

describe('charts', () => {
	it('axis ticks are round, start at 0 and cover the maximum', () => {
		expect(axisTicks(0)).toEqual([0, 1]);
		expect(axisTicks(3)).toEqual([0, 1, 2, 3]);
		expect(axisTicks(14)).toEqual([0, 5, 10, 15]);
		expect(axisTicks(100)).toEqual([0, 25, 50, 75, 100]);
		expect(axisTicks(1234)).toEqual([0, 500, 1000, 1500]);
		expect(axisTicks(0.35)).toEqual([0, 0.1, 0.2, 0.3, 0.4]);
		for (const max of [1, 7, 23, 99, 101, 4999, 87654]) expect(axisTicks(max).at(-1)).toBeGreaterThanOrEqual(max);
	});
	it('labels only what fits, always the last point', () => {
		expect(labelIndexes(5, 1000, 50)).toEqual([0, 1, 2, 3, 4]);
		expect(labelIndexes(24, 300, 50)).toEqual([3, 7, 11, 15, 19, 23]);
		expect(labelIndexes(90, 20, 50)).toEqual([89]);
		expect(labelIndexes(0, 300, 50)).toEqual([]);
	});
	it('gaps interrupt a line', () => {
		expect(lineSegments([1, 2, null, 0, null, null, 5, 6])).toEqual([[0, 1], [3], [6, 7]]);
		expect(lineSegments([null])).toEqual([]);
	});
});

describe('operations', () => {
	it('formats durations and rates in the UI language', () => {
		expect([formatMs(null), formatMs(7.25), formatMs(240.4), formatMs(1340)]).toEqual(['–', '7,3 ms', '240 ms', '1,3 s']);
		expect([formatRate(null), formatRate(0), formatRate(0.0123), formatRate(0.000001)].map((s) => s.replace(/\u00a0/g, ' '))).toEqual(['–', '0 %', '1,23 %', '< 0,01 %']);
		locale.set('en');
		expect(formatMs(1340)).toBe('1.3 s');
	});
	it('counts only server errors as failures', () => {
		expect(serverErrorRate({ requests: 200, clientErrors: 50, serverErrors: 2 })).toBe(0.01);
		expect(serverErrorRate({ requests: 0 })).toBeNull();
		expect(serverErrorRate(null)).toBeNull();
	});
	it('sorts and searches endpoints without touching the list', () => {
		const list = [
			{ method: 'GET', route: 'organizations/{slug}', p95: 10, requests: 9 },
			{ method: 'POST', route: 'Auth/login', p95: 300, requests: 1 },
			{ method: 'GET', route: 'Auth/me', p95: null, requests: 50 }
		];
		expect(sortEndpoints(list, 'p95').map((e) => e.route)).toEqual(['Auth/login', 'organizations/{slug}', 'Auth/me']);
		expect(sortEndpoints(list, 'requests')[0].route).toBe('Auth/me');
		expect(sortEndpoints(list, 'p95', 'get  auth').map((e) => e.route)).toEqual(['Auth/me']);
		expect(list[0].route).toBe('organizations/{slug}');
	});
	it('averages the shown days only', () => {
		expect(averageActive([{ activeMembers: 6 }, { activeMembers: null }, { activeMembers: 9 }])).toBe(7.5);
		expect(averageActive([{ activeMembers: null }])).toBeNull();
	});
});
