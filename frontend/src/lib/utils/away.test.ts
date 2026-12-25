import { beforeEach, describe, expect, it, vi } from 'vitest';
import { awayColleagues, shortNames } from './away';
import type { OrganizationDetailResponse } from '$lib/api';

const api = vi.hoisted(() => ({ absenceDayApi: { apiV1OrganizationsSlugAbsencesGet: vi.fn() } }));
vi.mock('$lib/apiClient', () => api);
beforeEach(() => void vi.clearAllMocks());

const person = (id: number, firstName: string, groups: number[], sees = true) =>
	({ id, firstName, groups: groups.map((groupId) => ({ groupId })), visibleInfo: sees ? ['Vacation'] : [] });
const org = { members: [person(1, 'Ich', [1]), person(2, 'Anna', [1]), person(3, 'Tom', [2]), person(4, 'Lisa', [1], false)] } as unknown as OrganizationDetailResponse;

describe('away', () => {
	it('names the colleagues of the own groups whose vacation is visible', async () => {
		api.absenceDayApi.apiV1OrganizationsSlugAbsencesGet.mockResolvedValue({ data: { items: [{ userId: 1 }, { userId: 2 }, { userId: 3 }, { userId: 4 }] } });
		expect(await awayColleagues('acme', org, 1, '2026-11-02', '2026-11-03', false)).toEqual(['Anna']);
		expect(await awayColleagues('acme', org, 1, '2026-11-02', '2026-11-03', true)).toEqual(['Anna', 'Lisa']);
		// Tom is alone in group 2: nobody to name, and nothing is claimed
		expect(await awayColleagues('acme', org, 3, '2026-11-02', '2026-11-03', false)).toBeNull();
		expect(api.absenceDayApi.apiV1OrganizationsSlugAbsencesGet).toHaveBeenCalledTimes(2);
	});

	it('shortens long lists', () => {
		const more = (names: string, count: number) => `${names} +${count}`;
		expect([shortNames(['A', 'B'], more), shortNames(['A', 'B', 'C', 'D'], more), shortNames(['A', 'B', 'C', 'D', 'E'], more)]).toEqual(['A, B', 'A, B, C, D', 'A, B, C +2']);
	});
});
