<script lang="ts">
	import { page } from '$app/state';
	import { orgContext } from '$lib/stores/orgContext.svelte';
	import { canUseAccounting } from '$lib/utils/orgRules';
	import { t } from '$lib/i18n';

	/** The team's views: who is here today, the calendar, and the evaluations for those who may use them. */
	let { slug }: { slug: string } = $props();
	const membership = $derived(orgContext.organizations.find((o) => o.slug === slug));
	const tabs = $derived([
		{ href: '/team', label: t('team.tabs.today') },
		{ href: `/organizations/${slug}/absences`, label: t('team.tabs.calendar') },
		...(canUseAccounting(membership) ? [{ href: `/organizations/${slug}/accounting`, label: t('team.tabs.reports') }] : [])
	]);
</script>

<nav class="seg bg-base-200" aria-label={t('team.tabs.label')}>
	{#each tabs as tab (tab.href)}<a href={tab.href} aria-current={page.url.pathname === tab.href ? 'page' : undefined}>{tab.label}</a>{/each}
</nav>
