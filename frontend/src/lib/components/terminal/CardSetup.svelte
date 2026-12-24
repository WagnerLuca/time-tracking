<script lang="ts">
	/**
	 * Card setup mode of one terminal (admins only): cards held up there appear here with the
	 * number the terminal shows, and are assigned to members. Nothing is booked at that terminal
	 * meanwhile. The mode ends with "Finish" or 10 minutes after the last new card; the list
	 * stays usable afterwards. The card value itself never reaches the browser.
	 */
	import { apiKeysApi } from '$lib/apiClient';
	import type { ApiKeyResponse, CardSetupResponse, OrganizationMemberResponse, SetupCardResponse } from '$lib/api';
	import { t } from '$lib/i18n';
	import { extractErrorMessage } from '$lib/utils/errorHandler';
	import { formatTime } from '$lib/utils/formatters';
	import { toast } from '$lib/stores/toast.svelte';

	let {
		orgSlug,
		terminal,
		members,
		onassigned,
		onchanged,
		onclose
	}: {
		orgSlug: string;
		terminal: ApiKeyResponse;
		members: OrganizationMemberResponse[];
		onassigned?: () => void;
		/** The mode started or ended */
		onchanged?: () => void;
		onclose: () => void;
	} = $props();

	const POLL_MS = 2000;
	const titleId = $props.id();

	let setup = $state<CardSetupResponse | null>(null);
	let error = $state('');
	let busy = $state(false);
	let savingId = $state<number | null>(null);
	let choice = $state<Record<number, { memberId: number | null; label: string }>>({});
	let request = 0;

	const sortedMembers = $derived(
		[...members].sort((a, b) => `${a.lastName} ${a.firstName}`.localeCompare(`${b.lastName} ${b.firstName}`))
	);
	const keyId = $derived(terminal.id!);
	const latest = $derived(setup?.cards?.[0]);

	function take(next: CardSetupResponse) {
		for (const card of next.cards ?? []) choice[card.punchId!] ??= { memberId: null, label: '' };
		const ended = setup?.active && !next.active;
		setup = next;
		if (ended) onchanged?.();
	}

	async function load() {
		const mine = ++request;
		try {
			const { data } = await apiKeysApi.apiV1OrganizationsSlugApiKeysKeyIdCardSetupGet(orgSlug, keyId);
			// An answer that was overtaken by a start, finish or newer poll is old news
			if (mine !== request) return;
			take(data);
			error = '';
		} catch (err) {
			if (mine === request) error = extractErrorMessage(err, t('orgSettings.terminal.loadFailed'));
		}
	}

	$effect(() => {
		void [orgSlug, keyId];
		load();
		const timer = setInterval(() => {
			if (document.visibilityState === 'visible' && !busy && (setup?.active || error)) load();
		}, POLL_MS);
		return () => {
			clearInterval(timer);
			request++;
		};
	});

	async function restart() {
		busy = true;
		request++;
		try {
			take((await apiKeysApi.apiV1OrganizationsSlugApiKeysKeyIdCardSetupPost(orgSlug, keyId)).data);
			onchanged?.();
		} catch (err) {
			toast.error(err, t('orgSettings.cardSetup.startFailed'));
		} finally {
			busy = false;
		}
	}

	async function finish() {
		busy = true;
		request++;
		try {
			await apiKeysApi.apiV1OrganizationsSlugApiKeysKeyIdCardSetupDelete(orgSlug, keyId);
			toast.success(t('orgSettings.cardSetup.finished'));
			onchanged?.();
			onclose();
		} catch (err) {
			toast.error(err, t('orgSettings.cardSetup.finishFailed'));
		} finally {
			busy = false;
		}
	}

	async function assign(e: SubmitEvent, card: SetupCardResponse) {
		e.preventDefault();
		const { memberId, label } = choice[card.punchId!];
		if (memberId == null) return;
		savingId = card.punchId!;
		try {
			await apiKeysApi.apiV1OrganizationsSlugMembersMemberIdCardsPost(orgSlug, memberId, { fromPunchId: card.punchId, label: label.trim() || null });
			toast.success(t('orgSettings.terminal.assigned'));
			onassigned?.();
			await load();
		} catch (err) {
			toast.error(err, t('orgSettings.terminal.assignFailed'));
		} finally {
			savingId = null;
		}
	}
</script>

<section class="card bg-base-100 border-2 border-primary mt-4" aria-labelledby={titleId} data-testid="card-setup">
	<div class="card-body p-4 gap-3">
		<div class="flex items-start justify-between gap-3 flex-wrap">
			<div class="min-w-0">
				<h3 id={titleId} class="text-base font-bold m-0 break-words">{t('orgSettings.cardSetup.title', { terminal: terminal.name ?? '' })}</h3>
				<p class="text-sm text-base-content/70 m-0 mt-1" role="status">
					{#if !setup}
						{t('common.loading')}
					{:else if !setup.active}
						{t('orgSettings.cardSetup.ended')}
					{:else if !setup.terminalReady}
						{t('orgSettings.cardSetup.waiting')}
					{:else}
						{t('orgSettings.cardSetup.ready')}
					{/if}
				</p>
			</div>
			<div class="flex gap-2">
				{#if setup?.active}
					<button type="button" class="btn btn-primary btn-sm" onclick={finish} disabled={busy}>{t('orgSettings.cardSetup.finish')}</button>
				{:else if setup}
					<button type="button" class="btn btn-sm" onclick={restart} disabled={busy}>{t('orgSettings.cardSetup.restart')}</button>
					<button type="button" class="btn btn-ghost btn-sm" onclick={onclose}>{t('common.close')}</button>
				{/if}
			</div>
		</div>

		{#if error}
			<div class="alert alert-error text-sm" role="alert">{error}</div>
		{/if}
		<p class="sr-only" aria-live="polite">
			{latest ? (latest.number ? t('orgSettings.cardSetup.cardNumber', { number: latest.number }) : t('orgSettings.cardSetup.taken')) : ''}
		</p>

		{#if setup}
			{#if setup.active}
				<p class="text-xs text-base-content/70 m-0">{t('orgSettings.cardSetup.hint', { time: formatTime(setup.endsAt!) })}</p>
			{/if}
			{#if setup.cards?.length}
				<ul class="divide-y divide-base-300">
					{#each setup.cards as card (card.punchId)}
						<li class="py-3 flex flex-wrap items-center gap-x-4 gap-y-2">
							<div class="min-w-[9rem]">
								<div class="font-semibold">{card.number ? t('orgSettings.cardSetup.cardNumber', { number: card.number }) : t('orgSettings.cardSetup.taken')}</div>
								<div class="text-xs text-base-content/70"><code>…{card.cardHint}</code> · {formatTime(card.scannedAt!)}</div>
							</div>
							{#if card.userId}
								<div class="text-sm min-w-0 break-words"><span class="badge badge-success badge-sm mr-1">{t('orgSettings.cardSetup.assigned')}</span>{card.memberName}</div>
							{:else}
								<form class="flex flex-wrap items-end gap-2 flex-1" onsubmit={(e) => assign(e, card)}>
									<label class="flex flex-col gap-1 text-xs text-base-content/70">
										{t('orgSettings.terminal.member')}
										<select class="select select-sm min-w-[12rem]" bind:value={choice[card.punchId!].memberId} disabled={savingId != null} required>
											<option value={null} disabled>{t('orgSettings.terminal.chooseMember')}</option>
											{#each sortedMembers as m (m.id)}
												<option value={m.id}>{m.firstName} {m.lastName}</option>
											{/each}
										</select>
									</label>
									<label class="flex flex-col gap-1 text-xs text-base-content/70">
										{t('orgSettings.terminal.cardLabel')}
										<input class="input input-sm w-40" maxlength="100" bind:value={choice[card.punchId!].label} disabled={savingId != null} />
									</label>
									<button type="submit" class="btn btn-primary btn-sm" disabled={savingId != null || choice[card.punchId!].memberId == null}>
										{savingId === card.punchId ? t('common.saving') : t('orgSettings.cardSetup.assign')}
									</button>
								</form>
							{/if}
						</li>
					{/each}
				</ul>
			{:else}
				<p class="text-sm text-base-content/70 m-0">{t('orgSettings.cardSetup.empty')}</p>
			{/if}
		{/if}
	</div>
</section>
