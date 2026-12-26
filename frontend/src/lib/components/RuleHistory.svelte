<script lang="ts">
	import { untrack } from 'svelte';
	import { ruleChangesApi } from '$lib/apiClient';
	import type { RuleChangeResponse } from '$lib/api';
	import { extractErrorMessage } from '$lib/utils/errorHandler';
	import { t } from '$lib/i18n';
	import RuleChangeList from './RuleChangeList.svelte';

	/**
	 * Who changed which rule. `recent` is the short box above the rules: only what matters to members and only from the last
	 * weeks, nothing at all when there was nothing. Otherwise the whole history, page by page.
	 */
	let { orgSlug, recent = false }: { orgSlug: string; recent?: boolean } = $props();
	let items = $state<RuleChangeResponse[]>([]);
	let hasMore = $state(false);
	let loading = $state(true);
	let error = $state('');

	$effect(() => {
		void orgSlug;
		untrack(() => load(true));
	});

	async function load(first = false) {
		const slug = orgSlug;
		if (first) items = [];
		loading = true;
		error = '';
		try {
			const { data } = await ruleChangesApi.apiV1OrganizationsSlugRuleChangesGet(slug, recent, items.at(-1)?.id, recent ? 3 : 20);
			if (slug !== orgSlug) return;
			items = [...items, ...(data.items ?? [])];
			hasMore = !!data.hasMore;
		} catch (err) {
			if (slug === orgSlug) error = extractErrorMessage(err, t('ruleChanges.loadFailed'));
		} finally {
			if (slug === orgSlug) loading = false;
		}
	}
</script>

{#if recent}
	{#if items.length > 0}
		<section class="mb-8 rounded-box bg-base-200 p-4 sm:p-5" aria-labelledby="recent-changes" data-testid="recent-changes">
			<h2 id="recent-changes" class="m-0 mb-3 text-base font-semibold">{t('ruleChanges.recent')}</h2>
			<RuleChangeList {items} />
		</section>
	{/if}
{:else}
	<div data-testid="rule-history" aria-busy={loading}>
		{#if error}
			<div class="alert alert-error text-sm" role="alert">{error}</div>
		{:else if items.length === 0 && !loading}
			<p class="m-0 text-base-content/75">{t('ruleChanges.empty')}</p>
		{/if}
		<RuleChangeList {items} />
		{#if hasMore}<button type="button" class="quiet-link mt-3" disabled={loading} onclick={() => load()}>{t('ruleChanges.older')}</button>{/if}
	</div>
{/if}
