<script lang="ts">
	import { untrack } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import { page } from '$app/state';
	import { auth } from '$lib/stores/auth.svelte';
	import { inbox } from '$lib/stores/inbox.svelte';
	import { orgContext } from '$lib/stores/orgContext.svelte';
	import { getOrgDetail } from '$lib/stores/orgDetail';
	import { toast } from '$lib/stores/toast.svelte';
	import { groupApi } from '$lib/apiClient';
	import type { EffectivePermissionsResponse, OrganizationDetailResponse } from '$lib/api';
	import type { BalanceMinutes } from '$lib/utils/balance';
	import { canEditEntries } from '$lib/utils/orgRules';
	import DayClock from '$lib/components/DayClock.svelte';
	import MemberCalendar from '$lib/components/MemberCalendar.svelte';
	import NeedBox from '$lib/components/NeedBox.svelte';
	import PersonalEntries from '$lib/components/PersonalEntries.svelte';
	import MyTeam from '$lib/components/MyTeam.svelte';
	import Skeleton from '$lib/components/Skeleton.svelte';
	import { ledGroupIds } from '$lib/utils/team';
	import { t } from '$lib/i18n';

	/** "Ich": today's clock, the one thing that needs the person, and their month. */
	let orgDetail = $state<OrganizationDetailResponse | null>(null);
	let perms = $state<EffectivePermissionsResponse | null>(null);
	let balance = $state<BalanceMinutes | null>(null);
	let balanceLoaded = $state(false);
	let dayOff = $state('');
	let edits = $state(0);
	let calendar = $state<ReturnType<typeof MemberCalendar>>();

	const slug = $derived(orgContext.selectedOrgSlug);
	const userId = $derived(auth.user?.id);

	$effect(() => {
		const s = slug;
		untrack(() => {
			orgDetail = null;
			perms = null;
			balance = null;
			balanceLoaded = false;
			dayOff = '';
			if (s) loadOrg(s);
		});
	});
	async function loadOrg(s: string, fresh = false) {
		const [org, effective] = await Promise.allSettled([getOrgDetail(s, { fresh }), groupApi.apiV1OrganizationsSlugEffectivePermissionsGet(s)]);
		if (s !== slug) return;
		if (org.status === 'fulfilled') orgDetail = org.value;
		else toast.error(org.reason, t('calendar.loadOrgFailed'));
		perms = effective.status === 'fulfilled' ? effective.value.data : null; // the org defaults apply then
	}

	/** Without weekly hours there is no target and no balance. */
	const noSchedule = $derived(balanceLoaded && !!balance && balance.weekDays.every((d) => d.target === 0) && balance.month.target === 0);

	/** Leads see their people beside their month; a phone has no room for it and does not load them. */
	const wide = new MediaQuery('(min-width: 75rem)');
	const showTeam = $derived(wide.current && ledGroupIds(orgDetail, userId).size > 0);

	// Deep links (missing end, core hours, push): ?date=YYYY-MM-DD, &entry=<id>, &do=add|absence
	const query = $derived(page.url.searchParams);
	const entryId = $derived(Number(query.get('entry')) || null);
	const action = $derived(query.get('do') === 'add' ? 'add' : query.get('do') === 'absence' ? 'absence' : null);
</script>

<svelte:head>
	<title>{t('common.pageTitle', { page: t('nav.me') })}</title>
</svelte:head>

<div class="relative mx-auto max-w-160">
	<h1 class="sr-only">{t('nav.me')}</h1>
	<DayClock {orgDetail} {balance} {dayOff} version={edits} onchanged={() => { calendar?.reload(); inbox.load(); }} />
	<NeedBox {orgDetail} canEdit={canEditEntries(perms, orgDetail)} onchanged={() => { edits++; calendar?.reload(); }} />

	{#if noSchedule && slug}
		<section class="mb-11 flex flex-wrap items-center gap-x-5 gap-y-3 rounded-box bg-base-200 p-5">
			<div class="flex-[1_1_16rem]"><p class="m-0 font-semibold">{t('me.noSchedule.title')}</p><p class="m-0 text-[0.9375rem] text-base-content/75">{t('me.noSchedule.text')}</p></div>
			<a href="/organizations/{slug}#schedule" class="btn btn-primary max-sm:w-full">{t('me.noSchedule.action')}</a>
		</section>
	{/if}

	{#if slug && userId}
		{#key `${slug}-${userId}`}
			<MemberCalendar
				bind:this={calendar}
				orgSlug={slug}
				orgId={orgContext.selectedOrgId}
				{userId}
				isSelf
				focusDate={query.get('date')}
				focusEntryId={entryId}
				focusAction={action}
				bind:todayOff={dayOff}
				onbalance={(b) => { balance = b; balanceLoaded = true; }}
				onchanged={() => edits++}
			/>
		{/key}
	{:else if orgContext.loading}
		<Skeleton lines={2} />
	{:else}
		<section class="mb-11 rounded-box bg-base-200 p-5">
			<h2 class="m-0 text-lg font-semibold">{t('me.noOrg.title')}</h2>
			<p class="m-0 mt-1 mb-4 text-base-content/75">{orgContext.organizations.length ? t('me.noOrg.select') : t('me.noOrg.text')}</p>
			<div class="flex flex-wrap gap-2">
				{#if orgContext.organizations.length}
					{#each orgContext.organizations as org (org.organizationId)}<button type="button" class="btn" onclick={() => orgContext.select(org.organizationId!)}>{org.name}</button>{/each}
				{:else}
					<a href="/organizations/new" class="btn btn-primary">{t('me.noOrg.create')}</a>
					<a href="/organizations" class="btn">{t('me.noOrg.join')}</a>
				{/if}
			</div>
		</section>
		<PersonalEntries version={edits} />
	{/if}
	<!-- In the free margin, so the own month stays where it is -->
	{#if showTeam && orgDetail}<div class="absolute left-full top-2 ml-10 w-55"><MyTeam org={orgDetail} /></div>{/if}
</div>
