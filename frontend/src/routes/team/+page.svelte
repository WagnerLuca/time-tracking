<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { absenceDayApi, organizationsApi } from '$lib/apiClient';
	import type { AbsenceDayResponse, OrgChartPersonResponse, OrgChartResponse, TeamMemberResponse } from '$lib/api';
	import { auth } from '$lib/stores/auth.svelte';
	import { orgContext } from '$lib/stores/orgContext.svelte';
	import { absenceName } from '$lib/utils/calendarDays';
	import { addDays, dateKey } from '$lib/utils/dateHelpers';
	import { extractErrorMessage } from '$lib/utils/errorHandler';
	import { formatDateShort, formatHmSigned, formatTime, getInitials } from '$lib/utils/formatters';
	import { isOrgAdmin } from '$lib/utils/orgRules';
	import { fetchAllPages } from '$lib/utils/pagination';
	import { awayToday, TEAM_SEARCH_THRESHOLD, teamGroups } from '$lib/utils/team';
	import Skeleton from '$lib/components/Skeleton.svelte';
	import TeamTabs from '$lib/components/TeamTabs.svelte';
	import { t } from '$lib/i18n';

	/** Who is here today, by group. Leads and admins also see balances and what is unclear. */
	let chart = $state<OrgChartResponse | null>(null);
	let absences = $state<AbsenceDayResponse[]>([]);
	/** Balance and open points of the people the caller leads; empty for everyone else. */
	let led = $state(new Map<number, TeamMemberResponse>());
	let error = $state('');
	let query = $state('');

	const slug = $derived(orgContext.selectedOrgSlug);
	const isAdmin = $derived(isOrgAdmin(orgContext.selectedOrg?.role));
	const groups = $derived(chart ? teamGroups(chart, query, auth.user?.id) : []);
	const away = $derived(awayToday(absences, dateKey(new Date())));
	const oneList = $derived(groups.length === 1 && groups[0].id === null);

	let loadedAt = 0;
	async function load(s: string) {
		loadedAt = Date.now();
		const today = new Date();
		const [people, days, overview] = await Promise.allSettled([
			organizationsApi.apiV1OrganizationsSlugOrgChartGet(s),
			fetchAllPages((limit, offset) => absenceDayApi.apiV1OrganizationsSlugAbsencesGet(s, undefined, dateKey(today), dateKey(addDays(today, 60)), limit, offset).then((r) => r.data)),
			organizationsApi.apiV1OrganizationsSlugTeamOverviewGet(s)
		]);
		if (s !== slug) return;
		if (people.status === 'fulfilled') {
			chart = people.value.data;
			error = '';
		} else error = extractErrorMessage(people.reason, t('team.loadFailed'));
		absences = days.status === 'fulfilled' ? days.value : [];
		led = new Map(overview.status === 'fulfilled' ? (overview.value.data.members ?? []).map((m) => [m.userId!, m]) : []); // 403: leads nobody
	}

	$effect(() => {
		const s = slug;
		const loading = orgContext.loading;
		untrack(() => {
			chart = null;
			query = '';
			if (s) load(s);
			else if (!loading) goto('/organizations', { replace: true });
		});
	});

	// Presence follows without a reload while the page is visible
	onMount(() => {
		const refresh = () => {
			if (document.visibilityState === 'visible' && slug && Date.now() - loadedAt >= 30_000) load(slug);
		};
		const interval = setInterval(refresh, 60_000);
		document.addEventListener('visibilitychange', refresh);
		return () => {
			clearInterval(interval);
			document.removeEventListener('visibilitychange', refresh);
		};
	});

	function status(p: OrgChartPersonResponse): string {
		if (p.present) return p.presentSince ? t('team.since', { time: formatTime(p.presentSince) }) : t('team.present');
		const off = away.get(p.userId!);
		if (off) return off.until === dateKey(new Date()) ? t('team.awayToday', { what: absenceName(off.absence) }) : t('team.awayUntil', { what: absenceName(off.absence), date: formatDateShort(off.until) });
		return p.present === false ? t('team.absent') : '';
	}
	/** A person's page has something to show: their hours, or the caller manages members. */
	const opens = (p: OrgChartPersonResponse) => isAdmin || p.userId === auth.user?.id || !!p.visibleInfo?.includes('TrackedTime');
</script>

<svelte:head>
	<title>{t('common.pageTitle', { page: t('nav.team') })}</title>
</svelte:head>

{#snippet person(p: OrgChartPersonResponse, lead: boolean)}
	{@const info = led.get(p.userId!)}
	<span class="flex size-10 shrink-0 items-center justify-center rounded-full bg-base-200 text-sm font-semibold" aria-hidden="true">{getInitials(p.firstName, p.lastName)}</span>
	<span class="min-w-0 flex-1">
		<span class="block font-medium break-words">{p.firstName} {p.lastName}{#if lead}<span class="font-normal text-base-content/70">{' · '}{t('team.lead')}</span>{/if}</span>
		<span class="block text-[0.9375rem] {p.present ? 'text-success' : 'text-base-content/70'}">{status(p)}</span>
		{#if (info?.failureCount ?? 0) > 0}<span class="block text-sm text-error">{t('team.endMissing')}</span>{/if}
		{#if info?.coreHoursViolationToday}<span class="block text-sm text-warning">{t('team.coreHours')}</span>{/if}
	</span>
	{#if info?.balanceHours != null}
		{@const minutes = Math.round(info.balanceHours * 60)}
		<span class="shrink-0 tabular-nums {minutes < 0 ? 'text-error' : 'text-base-content/75'}" title={t('team.balance')} data-testid="team-balance"><span class="sr-only">{t('team.balance')}: </span>{formatHmSigned(minutes)}</span>
	{/if}
{/snippet}

<div class="mx-auto max-w-160">
	<h1 class="sr-only">{t('nav.team')}</h1>
	<div class="mb-7 flex flex-wrap items-center justify-between gap-3">
		{#if slug}<TeamTabs {slug} />{/if}
		{#if isAdmin}<a href="/organizations/{slug}/members#invite" class="btn">{t('team.invite')}</a>{/if}
	</div>

	{#if error}
		<div role="alert" class="alert alert-error max-sm:alert-vertical">
			<span>{error}</span>
			<button type="button" class="btn btn-sm" onclick={() => slug && load(slug)}>{t('common.retry')}</button>
		</div>
	{:else if !chart}
		<Skeleton lines={4} />
	{:else}
		{#if (chart.people?.length ?? 0) > TEAM_SEARCH_THRESHOLD}
			<input type="search" class="input mb-6 w-full" aria-label={t('team.search')} placeholder={t('team.search')} bind:value={query} />
		{/if}
		{#each groups as group (group.id)}
			<section class="mb-8" aria-label={group.name || t('team.noGroup')} data-testid="team-group">
				{#if !oneList}<h2 class="m-0 mb-1 text-lg font-semibold break-words">{group.name || t('team.noGroup')}</h2>{/if}
				<ul class="m-0 list-none p-0">
					{#each group.people as p (p.userId)}
						{@const lead = p.groups?.some((g) => g.groupId === group.id && g.isLead) ?? false}
						<li data-testid="team-person">
							{#if opens(p)}
								<a class="-mx-3 flex min-h-15 items-center gap-3.5 rounded-xl px-3 py-2 text-base-content no-underline hover:bg-base-200" href="/organizations/{slug}/members/{p.userId}">{@render person(p, lead)}</a>
							{:else}
								<div class="flex min-h-15 items-center gap-3.5 py-2">{@render person(p, lead)}</div>
							{/if}
						</li>
					{/each}
				</ul>
			</section>
		{:else}
			<p class="text-base-content/70">{t('team.noMatch')}</p>
		{/each}
	{/if}
</div>
