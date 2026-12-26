<script lang="ts">
	/** One figure with its name and an optional explanation. */
	let { label, value, hint }: { label: string; value: string; hint?: string } = $props();
</script>

<div class="flex flex-col gap-0.5">
	<span class="text-sm text-base-content/70">{label}</span>
	<strong class="text-2xl font-semibold">{value}</strong>
	{#if hint}<span class="text-xs text-base-content/70">{hint}</span>{/if}
</div>
