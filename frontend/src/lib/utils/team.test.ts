import { describe, expect, it } from 'vitest';
import type { AbsenceDayResponse, OrgChartResponse } from '$lib/api';
import { awayToday, ledGroupIds, ledPeople, statusText, teamGroups } from './team';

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

describe('ledPeople', () => {
	const g = (groupId: number, isGroupAdmin = false) => ({ groupId, isGroupAdmin, name: null });
	const org = { members: [
		{ id: 1, groups: [g(1, true), g(2)] },
		{ id: 2, groups: [g(1)] },
		{ id: 3, groups: [g(2)] },
		{ id: 4, groups: [g(5), g(1)] } // in a sub-group: the parent is listed as inherited
	] } as Parameters<typeof ledPeople>[1];
	const row = (userId: number, firstName: string, balanceHours: number | null, groupIds: number[]) => ({ userId, firstName, lastName: 'X', balanceHours, groupIds });

	it('keeps the led groups with their sub-groups, by name', () => {
		expect([...ledGroupIds(org, 1)]).toEqual([1]);
		expect(ledPeople([row(2, 'Tom', 1, [1]), row(3, 'Zoe', 2, [2]), row(4, 'Anna', -3, [5])], org, 1).map((p) => p.firstName)).toEqual(['Anna', 'Tom']);
	});
	it('keeps people whose balance is hidden, and shows nothing to people who lead nobody', () => {
		expect(ledPeople([row(2, 'Tom', null, [1])], org, 1)).toHaveLength(1);
		expect(ledPeople([row(2, 'Tom', 1, [1])], org, 3)).toEqual([]);
		expect(ledGroupIds(null, 1).size).toBe(0);
	});
});

describe('statusText', () => {
	const day = '2026-12-28';
	const off = awayToday([{ userId: 1, date: day, type: 'SickDay' }, { userId: 2, date: day, type: 'Vacation' }, { userId: 2, date: '2026-12-29', type: 'Vacation' }] as AbsenceDayResponse[], day);
	it('says at work, away or not clocked in, and nothing when it is hidden', () => {
		expect(statusText({ userId: 1, present: true, presentSince: '2026-12-28T07:02:00Z' }, off, day)).toBe('da seit 08:02');
		expect(statusText({ userId: 1, present: false }, off, day)).toBe('Krankheitstag, nur heute');
		expect(statusText({ userId: 2, present: null }, off, day)).toMatch(/^Urlaub bis 29\./);
		expect(statusText({ userId: 3, present: false }, off, day)).toBe('nicht eingestempelt');
		expect(statusText({ userId: 3, present: null }, off, day)).toBe('');
	});
});
