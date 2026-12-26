<script lang="ts">
	import { page } from '$app/state';
	import { orgContext } from '$lib/stores/orgContext.svelte';
	import { t } from '$lib/i18n';

	let { children } = $props();

	const slug = $derived(page.params.slug ?? '');
	const currentPath = $derived(page.url.pathname);
	const membership = $derived(orgContext.organizations.find((o) => o.slug === slug) ?? null);

	// An org page always works on its own org: a deep link to another org of the user selects it
	$effect(() => {
		if (membership?.organizationId && membership.organizationId !== orgContext.selectedOrgId) orgContext.select(membership.organizationId);
	});

	/** The sections behind the lines of the "Firma" page; people, calendar and evaluations belong to "Team". */
	const isSection = $derived(/^\/(general|members|groups|chart|settings|holidays|terminal|export|usage)\/?$/.test(currentPath.slice(`/organizations/${slug}`.length)));
</script>

{#if isSection}
	<a href="/organizations/{slug}" class="mx-auto mb-3 flex min-h-11 w-full items-center gap-1 font-medium text-base-content/75 no-underline hover:text-base-content {currentPath.endsWith('/chart') ? 'max-w-5xl' : 'max-w-3xl'}"><span aria-hidden="true">‹</span> {membership?.name ?? t('nav.company')}</a>
{/if}

{@render children()}
