import { absenceDayApi } from '$lib/apiClient';
import type { OrganizationDetailResponse } from '$lib/api';
import { addDays, dateKey } from './dateHelpers';
import { fetchAllPages } from './pagination';
import { awayToday } from './team';
import { canSee } from './visibility';

/**
 * First names of the colleagues who are away between two days: the people of the person's groups (everybody for a person
 * without a group). null when the caller sees nobody's vacation, so "nobody" is never claimed without knowing.
 */
export async function awayColleagues(
	slug: string,
	org: Pick<OrganizationDetailResponse, 'members'> | null | undefined,
	userId: number | null | undefined,
	from: string,
	to: string,
	isAdmin: boolean
): Promise<string[] | null> {
	const members = org?.members ?? [];
	const groups = new Set((members.find((m) => m.id === userId)?.groups ?? []).map((g) => g.groupId));
	const mates = members.filter((m) => m.id !== userId && (groups.size === 0 || m.groups?.some((g) => groups.has(g.groupId))) && (isAdmin || canSee(m, 'Vacation')));
	if (mates.length === 0) return null;
	const list = await fetchAllPages((limit, offset) => absenceDayApi.apiV1OrganizationsSlugAbsencesGet(slug, undefined, from, to, limit, offset).then((r) => r.data));
	const ids = new Set(list.map((a) => a.userId));
	return mates.filter((m) => ids.has(m.id)).map((m) => m.firstName ?? '');
}

/** "Anna, Tom" or "Anna, Tom, Lisa und 4 weitere" — `more` builds the second form. */
export function shortNames(names: string[], more: (names: string, count: number) => string, max = 3): string {
	return names.length > max + 1 ? more(names.slice(0, max).join(', '), names.length - max) : names.join(', ');
}

/** Everyone the caller may see being away today, and until when (looks 60 days ahead). */
export async function loadAwayToday(slug: string): Promise<ReturnType<typeof awayToday>> {
	const today = new Date();
	const list = await fetchAllPages((limit, offset) => absenceDayApi.apiV1OrganizationsSlugAbsencesGet(slug, undefined, dateKey(today), dateKey(addDays(today, 60)), limit, offset).then((r) => r.data));
	return awayToday(list, dateKey(today));
}
