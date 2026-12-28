<script lang="ts">
	/** Wi-Fi strength as the usual symbol: dot = weak, one arc = fair, both arcs = good; the words are its name. */
	import { t } from '$lib/i18n';
	import { signalQuality, signalText } from '$lib/utils/terminal';

	let { dbm }: { dbm: number } = $props();
	const quality = $derived(signalQuality(dbm));
	const label = $derived(`${t('orgSettings.terminalInfo.signal')}: ${signalText(dbm)}`);
	const faint = 0.25;
</script>

<svg
	class="h-5 w-5 shrink-0 text-base-content/70"
	viewBox="0 0 24 24"
	fill="none"
	stroke="currentColor"
	stroke-width="2.5"
	stroke-linecap="round"
	role="img"
	aria-label={label}
	data-testid="wifi-{quality}"
>
	<title>{label}</title>
	<path d="M3 9.5a13 13 0 0 1 18 0" opacity={quality === 'good' ? 1 : faint} />
	<path d="M7.5 14a6.5 6.5 0 0 1 9 0" opacity={quality === 'weak' ? faint : 1} />
	<circle cx="12" cy="18.5" r="1.75" fill="currentColor" stroke="none" />
</svg>
