<script lang="ts">
	import Skeleton from '$lib/components/Skeleton.svelte';
	import { getOrgDetail } from '$lib/stores/orgDetail';
	import { untrack } from 'svelte';
	import { page } from '$app/state';
	import { auth } from '$lib/stores/auth.svelte';
	import { t, tp } from '$lib/i18n';
	import InvitationsPanel from '$lib/components/InvitationsPanel.svelte';
	import { extractErrorMessage, getErrorStatus } from '$lib/utils/errorHandler';
	import { formatNumber, getInitials, roleLabel } from '$lib/utils/formatters';
	import { memberCarryFigures, orgYear, vacationDetailLines, vacationTotal } from '$lib/utils/vacation';
	import { isOrgAdmin } from '$lib/utils/orgRules';
	import { canSee } from '$lib/utils/visibility';
	import type { OrganizationDetailResponse, OrganizationMemberResponse } from '$lib/api';

	const orgSlug = $derived(page.params.slug ?? '');

	let org = $state<OrganizationDetailResponse | null>(null);
	let loading = $state(true);
	let error = $state('');

	let myRole = $derived(org?.members?.find((m) => m.id === auth.user?.id)?.role);
	let isAdmin = $derived(isOrgAdmin(myRole));

	let groupFilter = $state<number | 'none' | null>(null);

	// (Re)load whenever the slug in the URL changes, so switching orgs never shows stale data
	$effect(() => {
		if (!orgSlug) return;
		untrack(() => loadOrg());
	});

	async function loadOrg() {
		loading = true;
		error = '';
		groupFilter = null;
		try {
			const data = await getOrgDetail(orgSlug);
			org = data;
		} catch (err) {
			error = getErrorStatus(err) === 404 ? t('memberList.notFound') : extractErrorMessage(err, t('memberList.loadFailed'));
		} finally {
			loading = false;
		}
	}

	let groupOptions = $derived.by(() => {
		const seen = new Map<number, string>();
		for (const m of org?.members ?? []) {
			for (const g of m.groups ?? []) {
				if (g.groupId != null && !seen.has(g.groupId)) seen.set(g.groupId, g.name ?? '');
			}
		}
		return [...seen.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
	});

	let members = $derived.by(() => {
		const all = org?.members ?? [];
		if (groupFilter === null) return all;
		// "No group" only where the groups are visible at all
		if (groupFilter === 'none') return all.filter((m) => canSee(m, 'Groups') && (m.groups ?? []).length === 0);
		return all.filter((m) => (m.groups ?? []).some((g) => g.groupId === groupFilter));
	});

	/** What is special about somebody: role, accounting, groups. */
	function about(member: OrganizationMemberResponse): string {
		return [
			member.role && member.role !== 'Member' ? roleLabel(member.role) : '',
			member.isAccountant ? t('accounting.role') : '',
			...(member.groups ?? []).filter((g) => !g.viaGroupName).map((g) => `${g.name}${g.isGroupAdmin ? t('groups.groupAdminSuffix') : ''}`)
		].filter(Boolean).join(' · ');
	}
</script>

<svelte:head>
	<title>{t('common.pageTitle', { page: org?.name ? `${t('memberList.pageTitle')} – ${org.name}` : t('memberList.pageTitle') })}</title>
</svelte:head>

<div class="mx-auto max-w-3xl pb-6">
	{#if loading}
		<Skeleton />
	{:else if error}
		<div class="alert alert-error">{error}</div>
	{:else if org}
		<h1 class="m-0 text-2xl font-bold">{t('memberList.pageTitle')}</h1>
		{#if isAdmin}
			<div class="mt-3"><InvitationsPanel {orgSlug} isOwner={myRole === 'Owner'} /></div>
		{/if}

		<section class="line-group" aria-labelledby="people">
			<h2 id="people">{groupFilter !== null ? t('memberList.countFiltered', { count: members.length, total: (org.members ?? []).length }) : tp('orgs.members', members.length)}</h2>
			<div class="my-3 flex flex-wrap items-center gap-x-5 gap-y-2">
				{#if groupOptions.length > 0}
					<select bind:value={groupFilter} class="select w-56 max-w-full" aria-label={t('memberList.filterLabel')}>
						<option value={null}>{t('memberList.allGroups')}</option>
						{#each groupOptions as g (g.id)}
							<option value={g.id}>{g.name}</option>
						{/each}
						<option value="none">{t('memberList.noGroup')}</option>
					</select>
				{/if}
				<a class="quiet-link" href="/organizations/{orgSlug}/chart">{t('orgChart.link')}</a>
			</div>

			<ul class="m-0 list-none p-0">
				{#each members as member (member.id)}
					{@const line = about(member)}
					<li>
						<a class="-mx-3 flex min-h-15 items-center gap-3.5 rounded-xl px-3 py-2 text-base-content no-underline hover:bg-base-200" href="/organizations/{orgSlug}/members/{member.id}">
							<span class="flex size-10 shrink-0 items-center justify-center rounded-full bg-base-200 text-sm font-semibold" aria-hidden="true">{getInitials(member.firstName, member.lastName)}</span>
							<span class="min-w-0 flex-1">
								<span class="block font-medium break-words">{member.firstName} {member.lastName}{#if member.id === auth.user?.id}<span class="font-normal text-base-content/70">{' · '}{t('memberList.you')}</span>{/if}</span>
								{#if line}<span class="block text-[0.9375rem] break-words text-base-content/70">{line}</span>{/if}
							</span>
							{#if member.vacationVisible !== false && vacationTotal(member) > 0}
								{@const left = member.vacationDaysRemaining ?? vacationTotal(member)}
								<span class="shrink-0 text-right text-[0.9375rem] text-base-content/70" title={[t('memberList.vacationTitle', { used: formatNumber(member.vacationDaysUsed ?? 0), total: formatNumber(vacationTotal(member)) }), ...vacationDetailLines(memberCarryFigures(member), orgYear(org?.timeZone))].join(' · ')}>
									{tp('memberList.vacationLeft', left, { days: formatNumber(left) })}
								</span>
							{/if}
						</a>
					</li>
				{/each}
			</ul>
		</section>
	{/if}
</div>
