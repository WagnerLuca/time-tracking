<script lang="ts">
	import { untrack } from 'svelte';
	import { timeTrackingApi } from '$lib/apiClient';
	import type { OrganizationDetailResponse, TimeEntryResponse } from '$lib/api';
	import { confirmDialog } from '$lib/stores/confirm.svelte';
	import { orgContext } from '$lib/stores/orgContext.svelte';
	import { timer } from '$lib/stores/timer.svelte';
	import { toast } from '$lib/stores/toast.svelte';
	import type { BalanceMinutes } from '$lib/utils/balance';
	import { addDays, dateKey } from '$lib/utils/dateHelpers';
	import { formatHm, formatTime } from '$lib/utils/formatters';
	import { finishTime, netMinutes, type PauseSettings } from '$lib/utils/workday';
	import { t } from '$lib/i18n';

	/** Today in one figure (net, breaks already taken off), when the day is done, and the one button. */
	interface Props {
		orgDetail: OrganizationDetailResponse | null;
		balance: BalanceMinutes | null;
		/** "Urlaub", "Feiertag", … when today is off. */
		dayOff?: string;
		/** Changes when entries were edited elsewhere on the page. */
		version?: unknown;
		/** After the timer was started or stopped. */
		onchanged?: () => void;
	}
	let { orgDetail, balance, dayOff = '', version = 0, onchanged }: Props = $props();

	const id = $props.id();
	let recent = $state<TimeEntryResponse[]>([]);
	let pending = $state(false);
	let note = $state('');
	let noteOpen = $state(false);

	const orgId = $derived(orgContext.selectedOrgId);
	/** The running timer, when it runs for the selected organization. */
	const current = $derived(timer.current && (!orgId || (timer.current.organizationId ?? null) === orgId) ? timer.current : null);
	const elsewhere = $derived(!!timer.current && !current);

	$effect(() => {
		void version;
		const org = orgId;
		if (!orgContext.loading) untrack(() => load(org));
	});
	/** The last week: today's finished entries, and earlier notes to choose from. */
	async function load(org: number | null) {
		try {
			const to = new Date();
			to.setHours(23, 59, 59, 999);
			const { data } = await timeTrackingApi.apiV1TimeTrackingGet(org ?? undefined, addDays(new Date(), -7).toISOString(), to.toISOString(), 100);
			if (org === orgId) recent = data.items ?? [];
		} catch {
			recent = []; // the calendar below reports the failure; the clock then shows the running timer only
		}
	}

	// A new timer brings its own note
	$effect(() => {
		void timer.current?.id;
		untrack(() => {
			note = timer.current?.description ?? '';
			noteOpen = false;
		});
	});
	const suggestions = $derived([...new Set(recent.map((e) => e.description?.trim()).filter((d): d is string => !!d))]);

	/** A timer from before midnight still belongs to the day it started on. */
	const day = $derived(current?.startTime ? dateKey(new Date(current.startTime)) : dateKey(new Date()));
	const finished = $derived(recent.filter((e) => !e.isRunning && e.startTime && dateKey(new Date(e.startTime)) === day));
	const minute = $derived(Math.floor(timer.elapsedMinutes));
	const pauses = $derived<PauseSettings>({ auto: !!orgDetail?.autoPauseEnabled, rules: orgDetail?.pauseRules ?? [] });
	const now = $derived(current ? Date.parse(current.startTime!) + minute * 60_000 : 0);
	const spans = $derived(current ? [...finished, current] : finished);
	const worked = $derived(finished.reduce((s, e) => s + (e.isFailure ? 0 : (e.netDurationMinutes ?? e.durationMinutes ?? 0)), 0));
	const shown = $derived(current ? netMinutes(spans, pauses, now) : worked);

	/** What the day still asks for: the target less absence credits (the balance counts them as worked). */
	const needed = $derived.by(() => {
		const today = balance?.weekDays.find((d) => dateKey(d.date) === day);
		if (!today || today.target <= 0) return null;
		return today.target - Math.max(0, today.worked - worked);
	});
	/** Hours of the current week against its target; the running timer counts along. */
	const week = $derived.by(() => {
		const target = balance?.weekDays.reduce((s, d) => s + d.target, 0) ?? 0;
		const done = balance?.weekDays.reduce((s, d) => s + d.worked, 0) ?? 0;
		return target > 0 ? t('me.clock.week', { worked: formatHm(done + (current ? shown - worked : 0)), target: formatHm(target) }) : '';
	});
	const text = $derived.by(() => {
		if (current) {
			const since = t('me.clock.since', { time: formatTime(current.startTime!) });
			if (needed == null) return since;
			const end = finishTime(spans, pauses, needed, now);
			return end ? `${since} ${t('me.clock.finish', { time: formatTime(end.toISOString()) })}` : `${since} ${t('me.clock.reached')}`;
		}
		if (worked > 0) return t('me.clock.worked');
		return dayOff ? t('me.clock.off', { what: dayOff }) : t('me.clock.notYet');
	});

	async function run(action: () => Promise<unknown>, fallback: string) {
		pending = true;
		try {
			await action();
		} catch (err) {
			toast.error(err, fallback);
			return;
		} finally {
			pending = false;
		}
		load(orgId);
		onchanged?.();
	}

	const start = () => run(() => timer.start({ description: note.trim() || undefined, organizationSlug: orgContext.selectedOrgSlug ?? undefined }), t('timer.startFailed'));
	const stop = () => run(() => timer.stop({ description: note.trim() || undefined }), t('timer.stopFailed'));

	async function switchOrg() {
		const ok = await confirmDialog({
			title: t('timer.switchTitle'),
			message: t('timer.switchMessage', { from: timer.current?.organizationName ?? t('timer.anotherOrg'), to: orgContext.selectedOrg?.name ?? '' }),
			confirmLabel: t('timer.switchConfirm')
		});
		if (!ok) return;
		note = '';
		await start(); // the backend stops the running timer first
	}
</script>

<section class="mb-11 max-sm:mb-8" aria-label={t('me.clock.label')} data-testid="day-clock">
	<div class="flex flex-wrap items-end justify-between gap-5">
		<div>
			<p class="font-display m-0 text-[clamp(4.5rem,17vw,7rem)] font-medium leading-[0.92] tracking-[-0.055em] {timer.current ? '' : 'text-base-content/70'}" role="timer" aria-live="off">{formatHm(shown)}</p>
			<p class="m-0 mt-3 text-base-content/70">
				{#if elsewhere}{t('me.clock.elsewhere', { org: timer.current?.organizationName ?? t('timer.personal') })}{:else}{text}{#if orgContext.organizations.length > 1 && orgContext.selectedOrg} {t('me.clock.forOrg', { org: orgContext.selectedOrg.name ?? '' })}{/if}{/if}
			</p>
			{#if week}<p class="m-0 mt-1 text-base-content/70 tabular-nums" data-testid="week-hours">{week}</p>{/if}
		</div>
		<button type="button" class="btn btn-primary min-h-15 rounded-2xl px-8 text-lg max-sm:w-full" onclick={timer.current ? stop : start} disabled={pending || !timer.loaded} data-testid="clock-button">
			{timer.current ? t('me.clock.stop') : t('me.clock.start')}
		</button>
	</div>
	<div class="mt-1 flex flex-wrap items-center gap-x-5">
		{#if noteOpen}
			<label class="field mt-2 w-full max-w-sm">{t('entries.note')}
				<!-- svelte-ignore a11y_autofocus (opened by the button right here) -->
				<input class="input w-full" type="text" maxlength="500" autocomplete="off" list="{id}-notes" autofocus bind:value={note} disabled={pending} />
			</label>
			<datalist id="{id}-notes">{#each suggestions as s (s)}<option value={s}></option>{/each}</datalist>
		{:else}
			<button type="button" class="quiet-link min-w-0 break-words" onclick={() => (noteOpen = true)}>{note ? t('me.clock.noteIs', { note }) : t('me.clock.note')}</button>
		{/if}
		{#if elsewhere && orgContext.selectedOrg}
			<button type="button" class="quiet-link" onclick={switchOrg} disabled={pending}>{t('timer.switchTo', { org: orgContext.selectedOrg.name ?? '' })}</button>
		{/if}
	</div>
</section>
