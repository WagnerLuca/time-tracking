<script lang="ts">
	/** The popup behind a terminal's info button: its state, network, device and settings, one section each. */
	import type { ApiKeyResponse } from '$lib/api';
	import { t } from '$lib/i18n';
	import { terminalInfoSections } from '$lib/utils/terminal';
	import TerminalSettings from './TerminalSettings.svelte';

	interface Props {
		orgSlug: string;
		terminal: ApiKeyResponse;
		onsaved: () => void;
		onclose: () => void;
	}
	let { orgSlug, terminal, onsaved, onclose }: Props = $props();
</script>

{#snippet heading(title: string)}
	<h4 class="mt-0 mb-2 border-b border-base-300 pb-1.5 text-sm font-semibold text-base-content/70">{title}</h4>
{/snippet}

{#if terminal.info}
	<div class="flex flex-col gap-6 text-sm">
		{#each terminalInfoSections(terminal.info) as section (section.title)}
			<section>
				{@render heading(section.title)}
				<!-- The same label width everywhere, so the values line up across the sections -->
				<dl class="m-0 grid grid-cols-[8.5rem_minmax(0,1fr)] gap-x-4 gap-y-1.5">
					{#each section.rows as row (row.label)}
						<dt class="text-base-content/70">{row.label}</dt>
						<dd class="m-0 break-words {row.problem ? 'text-error' : ''}">{row.value}</dd>
					{/each}
				</dl>
			</section>
		{/each}
		<section>
			{@render heading(t('orgSettings.terminalSettings.title'))}
			{#if terminal.info.remoteSettings}
				<TerminalSettings {orgSlug} {terminal} {onsaved} {onclose} />
			{:else}
				<p class="m-0 text-base-content/70">{t('orgSettings.terminalSettings.oldFirmware')}</p>
			{/if}
		</section>
	</div>
{:else}
	<p class="m-0 text-sm text-base-content/70">{t('orgSettings.terminalInfo.none')}</p>
{/if}
