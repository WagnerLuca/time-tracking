import { describe, expect, it } from 'vitest';
import type { AbsenceDayResponse, OrgChartResponse } from '$lib/api';
import { awayToday, teamGroups } from './team';

const person = (userId: number, firstName: string, groups: [number, boolean][] | null) => ({
	userId, firstName, lastName: 'X', role: 'Member', groups: groups?.map(([groupId, isLead]) => ({ groupId, isLead })) ?? null
});
const chart: OrgChartResponse = {
	organizationName: 'Acme',
	groups: [{ id: 1, name: 'Service' }, { id: 2, name: 'Küche' }, { id: 3, name: 'Leer' }],
	people: [person(1, 'Tom', [[1, false]]), person(2, 'Zoe', [[1, true], [2, false]]), person(3, 'Anna', []), person(4, 'Ben', null)]
};

describe('teamGroups', () => {
	it('sorts groups by name, leads first, and people without a group last', () => {
		expect(teamGroups(chart).map((g) => [g.name, g.people.map((p) => p.firstName)])).toEqual([
			['Küche', ['Zoe']],
			['Service', ['Zoe', 'Tom']],
			['', ['Anna', 'Ben']]
		]);
	});
	it('puts the own groups first', () => {
		expect(teamGroups(chart, '', 1).map((g) => g.name)).toEqual(['Service', 'Küche', '']);
	});
	it('leaves out groups without a match', () => {
		expect(teamGroups(chart, ' tom ').map((g) => g.name)).toEqual(['Service']);
	});
});

describe('awayToday', () => {
	const day = (userId: number, date: string): AbsenceDayResponse => ({ id: 1, userId, date, type: 'Vacation' }) as AbsenceDayResponse;
	it('follows the absence over a weekend but not over a working day', () => {
		// 2026-11-19 is a Thursday
		const list = [day(1, '2026-11-19'), day(1, '2026-11-20'), day(1, '2026-11-23'), day(1, '2026-11-25'), day(2, '2026-11-20')];
		const away = awayToday(list, '2026-11-19');
		expect(away.get(1)?.until).toBe('2026-11-23');
		expect(away.has(2)).toBe(false);
	});
});
