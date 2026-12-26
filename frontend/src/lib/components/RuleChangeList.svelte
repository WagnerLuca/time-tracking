<script lang="ts">
	import type { RuleChangeResponse } from '$lib/api';
	import { formatDate } from '$lib/utils/formatters';
	import { ruleChangeLine } from '$lib/utils/ruleChanges';
	import { t } from '$lib/i18n';

	/** Changed rules: what, and below it when and by whom. */
	let { items }: { items: RuleChangeResponse[] } = $props();
</script>

<ul class="m-0 grid list-none grid-cols-[minmax(0,1fr)] gap-3 p-0">
	{#each items as change (change.id)}
		<li class="break-words" data-testid="rule-change">
			{ruleChangeLine(change)}
			<span class="block text-sm text-base-content/70">{formatDate(change.at!)}, {t('ruleChanges.by', { name: change.changedBy || t('ruleChanges.deleted') })}</span>
		</li>
	{/each}
</ul>
