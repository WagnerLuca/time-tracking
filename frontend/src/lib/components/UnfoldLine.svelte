<script lang="ts">
	import type { Snippet } from 'svelte';
	import { page } from '$app/state';
	import { slide } from 'svelte/transition';
	import { prefersReducedMotion } from 'svelte/motion';

	/**
	 * A line that says what is set and unfolds to change it; with `href` it leads to its own page instead. The page's
	 * `#id` opens it, so other pages can point at one line.
	 */
	interface Props {
		id: string;
		title: string;
		value?: string;
		href?: string;
		children?: Snippet;
	}
	let { id, title, value = '', href, children }: Props = $props();
	let open = $state(false);

	$effect(() => {
		if (href || page.url.hash !== `#${id}`) return;
		open = true;
		document.getElementById(id)?.scrollIntoView({ block: 'start' });
	});
</script>

<div {id} class="scroll-mt-20" data-testid="line-{id}">
	{#if href}
		<a {href} class="line-row">
			<span class="font-semibold">{title}</span><span class="line-value">{value}</span>
			<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>
		</a>
	{:else}
		<button type="button" class="line-row" aria-expanded={open} aria-controls="{id}-body" onclick={() => (open = !open)}>
			<span class="font-semibold">{title}</span><span class="line-value">{value}</span>
			<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
		</button>
		{#if open}
			<div id="{id}-body" class="unfolded pt-1 pb-6" transition:slide={{ duration: prefersReducedMotion.current ? 0 : 180 }}>{@render children?.()}</div>
		{/if}
	{/if}
</div>
