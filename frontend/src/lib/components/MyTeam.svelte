<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { organizationsApi } from '$lib/apiClient';
	import type { OrganizationDetailResponse, TeamMemberResponse } from '$lib/api';
	import { auth } from '$lib/stores/auth.svelte';
	import { loadAwayToday } from '$lib/utils/away';
	import { formatHmSigned } from '$lib/utils/formatters';
	import { ledPeople, statusText } from '$lib/utils/team';
	import { t } from '$lib/i18n';

	/**
	 * The people somebody leads, beside their own month (wide screens only; the team page has the rest): at work, on
	 * vacation or sick today, and their balance where the lead may see their hours.
	 */
	interface Props {
		org: OrganizationDetailResponse;
	}
	let { org }: Props = $props();

	let members = $state<TeamMemberResponse[]>([]);
	let away = $state<Awaited<ReturnType<typeof loadAwayToday>>>(new Map());
	const people = $derived(ledPeople(members, org, auth.user?.id));

	let loadedAt = 0;
	$effect(() => {
		const slug = org.slug!;
		untrack(() => load(slug));
	});
	async function load(slug: string) {
		loadedAt = Date.now();
		// An extra beside the own month: the team page reports errors
		const [overview, off] = await Promise.allSettled([organizationsApi.apiV1OrganizationsSlugTeamOverviewGet(slug), loadAwayToday(slug)]);
		if (slug !== org.slug) return;
		away = off.status === 'fulfilled' ? off.value : new Map();
		members = overview.status === 'fulfilled' ? (overview.value.data.members ?? []) : [];
	}

	// Who is at work follows without a reload while the page is visible
	onMount(() => {
		const refresh = () => {
			if (document.visibilityState === 'visible' && Date.now() - loadedAt >= 30_000) load(org.slug!);
		};
		const interval = setInterval(refresh, 60_000);
		document.addEventListener('visibilitychange', refresh);
		return () => {
			clearInterval(interval);
			document.removeEventListener('visibilitychange', refresh);
		};
	});
</script>

{#if people.length > 0}
	<section aria-labelledby="my-team" data-testid="my-team">
		<h2 id="my-team" class="m-0 mb-2 text-lg font-semibold">{t('me.team.title')}</h2>
		<!-- The rows' wider hover area belongs to the list: a row wider than a scrolling list makes it scroll sideways -->
		<ul class="-mx-3 my-0 max-h-[70vh] list-none overflow-y-auto p-0">
			{#each people as p (p.userId)}
				{@const status = statusText(p, away)}
				<li>
					<a class="flex min-h-11 items-center justify-between gap-3 rounded-xl px-3 py-1.5 text-base-content no-underline hover:bg-base-200" href="/organizations/{org.slug}/members/{p.userId}">
						<span class="min-w-0">
							<span class="block break-words">{p.firstName} {p.lastName}</span>
							{#if status}<span class="block text-sm {p.present ? 'text-success' : 'text-base-content/70'}" data-testid="my-team-status">{status}</span>{/if}
						</span>
						{#if p.balanceHours != null}
							{@const minutes = Math.round(p.balanceHours * 60)}
							<span class="shrink-0 tabular-nums {minutes < 0 ? 'text-error' : 'text-base-content/75'}" title={t('team.balance')} data-testid="my-team-balance"><span class="sr-only">{t('team.balance')}: </span>{formatHmSigned(minutes)}</span>
						{/if}
					</a>
				</li>
			{/each}
		</ul>
		<a class="quiet-link mt-1" href="/team">{t('me.team.all')}</a>
	</section>
{/if}
