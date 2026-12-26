import type { AbsenceDayResponse, OrganizationDetailResponse, OrgChartPersonResponse, OrgChartResponse, TeamMemberResponse } from '$lib/api';
import { absenceName } from './calendarDays';
import { addDays, dateKey } from './dateHelpers';
import { formatDateShort, formatTime } from './formatters';
import { t } from '$lib/i18n';

/** The team page shows a search field above this many people. */
export const TEAM_SEARCH_THRESHOLD = 12;

export interface TeamGroup {
	/** null: people without a group (or whose groups are not visible). */
	id: number | null;
	name: string;
	people: OrgChartPersonResponse[];
}

const fullName = (p: { firstName?: string | null; lastName?: string | null }) => `${p.firstName ?? ''} ${p.lastName ?? ''}`.trim();

/**
 * The people of an organization by group (the groups of `me` first, then by name; leads first, then by name). Somebody in two groups appears in both;
 * people without a visible group come last. `query` keeps the people whose name contains it.
 */
export function teamGroups(chart: OrgChartResponse, query = '', me?: number): TeamGroup[] {
	const q = query.trim().toLocaleLowerCase();
	const people = (chart.people ?? []).filter((p) => fullName(p).toLocaleLowerCase().includes(q));
	const lead = (p: OrgChartPersonResponse, id: number | null) => p.groups?.some((g) => g.groupId === id && g.isLead) ?? false;
	const sorted = (list: OrgChartPersonResponse[], id: number | null) =>
		list.sort((a, b) => Number(lead(b, id)) - Number(lead(a, id)) || fullName(a).localeCompare(fullName(b)));
	const own = new Set(chart.people?.find((p) => p.userId === me)?.groups?.map((g) => g.groupId));
	const groups: TeamGroup[] = (chart.groups ?? [])
		.map((g) => ({ id: g.id!, name: g.name ?? '', people: sorted(people.filter((p) => p.groups?.some((m) => m.groupId === g.id)), g.id!) }))
		.sort((a, b) => Number(own.has(b.id!)) - Number(own.has(a.id!)) || a.name.localeCompare(b.name));
	groups.push({ id: null, name: '', people: sorted(people.filter((p) => !p.groups?.length), null) });
	return groups.filter((g) => g.people.length > 0);
}

/**
 * Everyone who is away today, with the last day of that absence: the days after today belong to it as long as only a
 * weekend lies in between.
 */
export function awayToday(absences: AbsenceDayResponse[], today: string): Map<number, { absence: AbsenceDayResponse; until: string }> {
	const days = new Map<number, Set<string>>();
	for (const a of absences) {
		if (!days.has(a.userId!)) days.set(a.userId!, new Set());
		days.get(a.userId!)!.add(a.date!);
	}
	const result = new Map<number, { absence: AbsenceDayResponse; until: string }>();
	for (const absence of absences) {
		if (absence.date !== today || result.has(absence.userId!)) continue;
		const own = days.get(absence.userId!)!;
		let until = today;
		for (let d = addDays(today, 1); own.has(dateKey(d)) || d.getDay() === 0 || d.getDay() === 6; d = addDays(d, 1)) if (own.has(dateKey(d))) until = dateKey(d);
		result.set(absence.userId!, { absence, until });
	}
	return result;
}

/** "da seit 08:02", "Urlaub bis 5. Jan.", "nicht eingestempelt"; '' when the caller may not see it. */
export function statusText(p: { userId?: number; present?: boolean | null; presentSince?: string | null }, away: ReturnType<typeof awayToday>, today = dateKey(new Date())): string {
	if (p.present) return p.presentSince ? t('team.since', { time: formatTime(p.presentSince) }) : t('team.present');
	const off = away.get(p.userId!);
	if (off) return off.until === today ? t('team.awayToday', { what: absenceName(off.absence) }) : t('team.awayUntil', { what: absenceName(off.absence), date: formatDateShort(off.until) });
	return p.present === false ? t('team.absent') : '';
}

/**
 * The people on the start page of `me`: those of the groups they lead, by name. Org admins get
 * everyone from the overview, so for them the groups (inherited memberships included) decide too.
 */
export function ledPeople(members: TeamMemberResponse[], org: Pick<OrganizationDetailResponse, 'members'> | null, me: number | undefined): TeamMemberResponse[] {
	const led = ledGroupIds(org, me);
	const inLed = new Set(org?.members?.filter((m) => m.groups?.some((g) => led.has(g.groupId!))).map((m) => m.id));
	return members
		.filter((m) => m.userId !== me && (inLed.has(m.userId!) || m.groupIds?.some((id) => led.has(id))))
		.sort((a, b) => fullName(a).localeCompare(fullName(b)));
}

/** The groups `me` is an admin of. */
export function ledGroupIds(org: Pick<OrganizationDetailResponse, 'members'> | null, me: number | undefined): Set<number> {
	return new Set(org?.members?.find((m) => m.id === me)?.groups?.filter((g) => g.isGroupAdmin).map((g) => g.groupId!));
}
