<script module lang="ts">
	export type DayKind = 'work' | 'vacation' | 'sick' | 'other';
</script>

<script lang="ts">
	import { untrack } from 'svelte';
	import { slide } from 'svelte/transition';
	import { prefersReducedMotion } from 'svelte/motion';
	import type { AbsenceDayResponse, AbsenceTypeDefinitionResponse, OrganizationDetailResponse, TimeEntryResponse } from '$lib/api';
	import { auth } from '$lib/stores/auth.svelte';
	import { inbox } from '$lib/stores/inbox.svelte';
	import { confirmDialog } from '$lib/stores/confirm.svelte';
	import { toast } from '$lib/stores/toast.svelte';
	import { saveAbsence } from '$lib/utils/absenceSave';
	import { deleteAbsences } from '$lib/utils/absences';
	import { awayColleagues, shortNames } from '$lib/utils/away';
	import { absenceName, absenceSpan, dayFacts, differenceText, hoursTint, rangeLabel, type CalendarData, type CalendarDay } from '$lib/utils/calendarDays';
	import { formatMonth, lockText } from '$lib/utils/closedPeriods';
	import { dateKey, toLocalDateTimeInput } from '$lib/utils/dateHelpers';
	import type { EntryEditor } from '$lib/utils/entryEditor.svelte';
	import { extractErrorMessage } from '$lib/utils/errorHandler';
	import { formatDate, formatHm, formatNumber } from '$lib/utils/formatters';
	import { bridgeDay, vacationCost } from '$lib/utils/freeDays';
	import { requestDays } from '$lib/utils/requestDays';
	import { entrySourceBadge } from '$lib/utils/terminal';
	import { memberCarryFigures, orgYear, vacationDetailLines, vacationTotal } from '$lib/utils/vacation';
	import { canSee } from '$lib/utils/visibility';
	import EntryEditForm from './EntryEditForm.svelte';
	import EntryHistory from './EntryHistory.svelte';
	import EntryRow from './EntryRow.svelte';
	import LockIcon from './LockIcon.svelte';
	import { t, tp } from '$lib/i18n';

	/**
	 * One day of the calendar, opened below its week. A day has one answer — worked, vacation, sick or something else —
	 * and this is the only place where it is given or changed.
	 */
	interface Props {
		day: CalendarDay;
		/** Last day of a dragged range; the day itself otherwise. */
		to: string;
		kind: DayKind;
		data: CalendarData;
		orgSlug: string;
		userId: number;
		orgDetail: OrganizationDetailResponse | null;
		absenceTypes: AbsenceTypeDefinitionResponse[];
		editor: EntryEditor;
		isSelf: boolean;
		isAdmin: boolean;
		/** The caller may add or change this person's hours (directly or by asking). */
		canWork: boolean;
		canAbsence: boolean;
		/** Own absences need approval. */
		mustRequest: boolean;
		/** The day lies in a closed month. */
		closed: boolean;
		/** Working Time Act / core hours finding of the day. */
		finding: string;
		onkind: (kind: DayKind) => void;
		onrange: (from: string, to: string) => void;
		/** Opened by "Urlaub beantragen" instead of a day: the first day is chosen here too. */
		pickStart?: boolean;
		onclose: () => void;
		/** After an absence was saved or deleted. */
		onchanged: () => Promise<void> | void;
	}
	let { day, to, kind, data, orgSlug, userId, orgDetail, absenceTypes, editor, isSelf, isAdmin, canWork, canAbsence, mustRequest, closed, finding, onkind, onrange, pickStart = false, onclose, onchanged }: Props = $props();

	const today = dateKey(new Date());
	const started = $derived(day.key <= today);
	const isRange = $derived(to !== day.key);
	/** Closed months are read-only for everyone but org admins (who are asked for a reason when saving). */
	const locked = $derived(closed && !isAdmin);

	const entries = $derived(
		data.entries
			.filter((e) => e.startTime && dateKey(new Date(e.startTime)) === day.key)
			.sort((a, b) => a.startTime!.localeCompare(b.startTime!))
	);
	const dayAbsences = $derived(data.daysOff.absences.filter((a) => a.date === day.key));
	const mayWork = $derived(canWork && !locked && started && !isRange && !pickStart);
	const mayAbsence = $derived(canAbsence && !locked);
	const kinds = $derived<[DayKind, string][]>([
		...(mayWork || (entries.length > 0 && !isRange && !pickStart) ? [['work', t('calendar.kind.work')] as [DayKind, string]] : []),
		...(mayAbsence
			? ([['vacation', t('calendar.kind.vacation')], ['sick', t('calendar.kind.sick')], ['other', t('calendar.kind.other')]] as [DayKind, string][])
			: [])
	]);

	// ── Worked ──

	const single = $derived(entries.length === 1 && !entries[0].isRunning ? entries[0] : null);
	const source = $derived(single && entrySourceBadge(single));
	// The usual case needs no extra click: the day's one entry (or an empty one) is open right away
	$effect(() => {
		const [show, one, count] = [kind === 'work' && mayWork && !editor.open && !editor.saving, single, entries.length];
		untrack(() => {
			if (!show) return;
			if (one && editor.timesMode !== 'none') editor.startEdit(one);
			else if (count === 0 && editor.timesMode !== 'none') editor.startCreate(day.key);
		});
	});

	/** A further entry starts where the last one ended; its end is asked for. */
	function addAnother() {
		const last = entries.findLast((e) => e.endTime && !e.isFailure);
		editor.startCreate(day.key, last ? { start: toLocalDateTimeInput(last.endTime!), end: '' } : undefined);
	}

	// ── Absence ──

	/** Nothing is preselected when the organization has kinds of its own: a trip saved as "Sonstiges" is easily missed. */
	let picked = $state('');
	const typeId = $derived(picked || (absenceTypes.length > 0 ? '' : '2'));
	let halfDay = $state(false);
	let note = $state('');
	let saving = $state(false);
	let error = $state('');

	const absenceType = $derived(kind === 'vacation' ? '1' : kind === 'sick' ? '0' : typeId);
	const customType = $derived(kind === 'other' ? absenceTypes.find((a) => `c${a.id}` === typeId) : undefined);
	/** What the other kinds do to the day's hours. */
	const creditHint = $derived(kind !== 'other' || !typeId ? '' : t(`absences.dialog.credit.${!customType || customType.creditMode === 'FillToTarget' ? 'FillToTarget' : customType.creditMode === 'None' ? 'None' : 'FullCredit'}`));
	const usesVacation = $derived(kind === 'vacation' || !!customType?.countsAsVacation);
	const facts = $derived(dayFacts(data));
	const member = $derived(orgDetail?.members?.find((m) => m.id === userId) ?? null);
	/** Vacation days left this year; null when the year has no allowance or it is not visible. */
	const left = $derived(member && vacationTotal(member) > 0 && canSee(member, 'VacationBalance') && Number(day.key.slice(0, 4)) === orgYear(orgDetail?.timeZone) ? (member.vacationDaysRemaining ?? 0) : null);
	const cost = $derived(vacationCost(day.key, to, facts) * (halfDay ? 0.5 : 1));
	const carryLines = $derived(member && left != null ? vacationDetailLines(memberCarryFigures(member), orgYear(orgDetail?.timeZone)) : []);
	const bridge = $derived(kind === 'vacation' && !halfDay && cost > 0 ? bridgeDay(day.key, to, facts, left ?? 0, today) : null);
	/** A date field also reports the years it passes while typing ("0002"): those are not taken over. */
	const typed = (value: string) => value >= '2000';
	/** Opened by the link right above: go on in the first field. */
	const focusFirst = (input: HTMLInputElement) => untrack(() => input.focus({ preventScroll: true }));
	function setStart(value: string) {
		if (typed(value)) onrange(value, to === day.key || to < value ? value : to);
	}
	function setEnd(value: string) {
		if (typed(value)) onrange(day.key, value >= day.key ? value : day.key);
	}
	/** A second half can still be added to a half day off. */
	const dayFull = $derived(!isRange && (dayAbsences.length > 1 || dayAbsences.some((a) => !a.isHalfDay)));

	const costText = $derived.by(() => {
		if (!usesVacation) return '';
		if (cost === 0) return t('calendar.absence.costNone');
		const days = tp('calendar.absence.cost', cost, { days: formatNumber(cost) });
		if (left == null) return days + '.';
		return cost > left ? t('calendar.absence.tooMany', { days, left: formatNumber(left) }) : t('calendar.absence.leaves', { days, left: formatNumber(left - cost) });
	});

	/** Colleagues of the same groups who are away in that time (everyone for people without a group). */
	let away = $state<string[] | null>(null);
	$effect(() => {
		const [from, until, show] = [day.key, to, kind === 'vacation' && mayAbsence];
		away = null;
		if (!show || !orgDetail || !until) return;
		const timer = setTimeout(() => loadAway(from, until), 250); // the date field is still being typed
		return () => clearTimeout(timer);
	});
	async function loadAway(from: string, until: string) {
		try {
			const names = await awayColleagues(orgSlug, orgDetail, userId, from, until, isAdmin);
			if (from === day.key && until === to) away = names;
		} catch {
			// Only a hint: the form works without it
		}
	}
	const awayText = $derived(!away ? '' : away.length === 0 ? t('calendar.absence.nobodyAway')
		: t('calendar.absence.alsoAway', { names: shortNames(away, (names, count) => t('calendar.absence.andMore', { names, count })) }));

	async function submitAbsence(e: SubmitEvent) {
		e.preventDefault();
		if (saving || !to) return;
		saving = true;
		error = '';
		const asks = isSelf && mustRequest;
		try {
			const requested = await saveAbsence(orgSlug, { from: day.key, to, type: absenceType, halfDay, note }, { userId, isAdmin, request: asks });
			toast.success(requested ? tp('absences.dialog.requestSent', requested) : t('absences.saved'));
			if (requested) await inbox.load();
			else await onchanged();
			onclose();
		} catch (err) {
			error = extractErrorMessage(err, asks ? t('absences.dialog.requestFailed') : t('absences.dialog.addFailed'));
		} finally {
			saving = false;
		}
	}

	function mayDelete(a: AbsenceDayResponse) {
		if (!mayAbsence) return false;
		// An absence an admin entered or approved is part of the approval trail (the server refuses it too)
		return isAdmin || (isSelf && !mustRequest && !a.createdViaRequestId && (a.createdByUserId == null || a.createdByUserId === userId));
	}

	async function removeAbsence(list: AbsenceDayResponse[]) {
		const label = `${absenceName(list[0])}, ${rangeLabel(list[0].date!, list[list.length - 1].date!)}`;
		const ok = await confirmDialog({ title: t('absences.deleteTitle'), message: label, confirmLabel: t('common.delete'), danger: true });
		if (!ok) return;
		try {
			await deleteAbsences(orgSlug, list.map((a) => a.id!));
			toast.success(t('absences.deleted'));
			await onchanged();
		} catch (err) {
			toast.error(err, t('absences.deleteFailed'));
		}
	}

	// ── Open requests of the day ──

	const ownRequests = $derived(isSelf ? inbox.ownOpen.filter((r) => r.organizationSlug === orgSlug && requestDays(r).includes(day.key)) : []);
	const otherRequests = $derived(isSelf ? [] : inbox.toApprove.filter((r) => r.userId === userId && r.organizationSlug === orgSlug && requestDays(r).includes(day.key)));
	let withdrawing = $state(false);
	async function withdraw(req: (typeof ownRequests)[number]) {
		withdrawing = true;
		try {
			await inbox.withdraw(req);
			toast.success(t('inbox.own.withdrawn'));
		} catch (err) {
			toast.error(err, t('inbox.own.withdrawFailed'));
			await inbox.load(); // e.g. decided meanwhile
		} finally {
			withdrawing = false;
		}
	}
	function requestText(req: (typeof ownRequests)[number]) {
		if (req.type !== 'RequestAbsence') return t('calendar.request.entry');
		const days = requestDays(req);
		return t('calendar.request.absence', { range: rangeLabel(days[0], days[days.length - 1]) });
	}

	/** Read-only days in one sentence. */
	const readOnlyText = $derived(day.dayTypeLabel || (entries.length > 0 ? '' : day.workedMinutes > 0 ? '' : day.targetMinutes > 0 && day.key < today ? t('calendar.readOnly.missing') : started && day.targetMinutes > 0 ? t('calendar.readOnly.nothingYet') : day.targetMinutes > 0 ? t('calendar.readOnly.workday') : t('calendar.readOnly.free')));
</script>

<section
	class="col-span-full my-1 mb-2 scroll-mt-20 rounded-box bg-base-200 p-4 sm:p-5"
	aria-label={rangeLabel(day.key, to)}
	data-testid="day-details"
	in:slide={{ duration: prefersReducedMotion.current ? 0 : 180 }}
>
	<div class="mb-3 flex items-start justify-between gap-2">
		<h3 class="m-0 text-lg font-semibold first-letter:uppercase">{rangeLabel(day.key, to)}</h3>
		<button type="button" class="btn btn-ghost btn-square -mr-2 -mt-2 shrink-0" aria-label={t('common.close')} onclick={onclose}>✕</button>
	</div>

	{#if closed}
		<p class="m-0 mb-3 flex items-center gap-2 text-sm" role="status" data-testid="closed-day-notice">
			<LockIcon title={lockText(day.key)} />
			{t(isAdmin ? 'closedPeriods.lockedDayAdmin' : 'closedPeriods.lockedDay', { month: formatMonth(day.key) })}
		</p>
	{/if}
	{#if finding && !isRange}<p class="m-0 mb-3 text-sm text-warning" role="status">{finding}</p>{/if}

	{#each ownRequests as req (req.id)}
		<div class="mb-3 flex flex-wrap items-center justify-between gap-3">
			<p class="m-0">{requestText(req)}</p>
			<button type="button" class="btn" disabled={withdrawing} onclick={() => withdraw(req)}>{t('inbox.own.withdraw')}</button>
		</div>
	{/each}
	{#each otherRequests as req (req.id)}
		<p class="m-0 mb-3">{requestText(req)} <a class="quiet-link" href="/inbox">{t('calendar.request.decide')}</a></p>
	{/each}

	{#if !isRange}
		{#each dayAbsences as a (a.id)}
			{@const span = absenceSpan(a, data)}
			<div class="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2" data-testid="day-absence">
				<p class="m-0">
					<span class="font-medium">{absenceName(a)}</span>{#if span.length > 1}, {rangeLabel(span[0].date!, span[span.length - 1].date!)}{/if}
					{#if a.note}<span class="block text-sm text-base-content/70 break-words">{a.note}</span>{/if}
				</p>
				{#if mayDelete(a)}
					<span class="flex flex-wrap gap-2">
						<button type="button" class="btn" onclick={() => removeAbsence([a])}>{span.length > 1 ? t('calendar.absence.deleteDay') : t('common.delete')}</button>
						{#if span.length > 1}<button type="button" class="btn" onclick={() => removeAbsence(span)}>{t('calendar.absence.deleteAll', { count: span.length })}</button>{/if}
					</span>
				{/if}
			</div>
		{/each}
	{/if}

	{#if kinds.length > 1}
		<div class="seg mb-4 bg-base-100" role="group" aria-label={t('calendar.kind.question')}>
			{#each kinds as [k, label] (k)}
				<button type="button" aria-pressed={kind === k} onclick={() => onkind(k)}>{label}</button>
			{/each}
		</div>
	{/if}

	{#if kinds.length === 0}
		{#if readOnlyText && dayAbsences.length === 0}<p class="m-0">{readOnlyText}</p>
		{:else if day.workedMinutes > 0}<p class="m-0">{t('calendar.readOnly.worked', { value: formatHm(day.workedMinutes) })}</p>{/if}
	{:else if kind === 'work'}
		{#if single && editor.entryId === single.id && mayWork}
			{#if single.isFailure}<p class="m-0 mb-3 text-sm text-error">{t('entries.endMissing')}</p>{/if}
			<EntryEditForm {editor} />
			<div class="mt-2 flex flex-wrap items-center gap-x-5">
				{#if editor.timesMode === 'edit'}<button type="button" class="quiet-link" onclick={() => editor.remove(single.id!)}>{t('common.delete')}</button>{/if}
				<button type="button" class="quiet-link" onclick={addAnother}>{t('entries.another')}</button>
				<EntryHistory entryId={single.id!} />
				{#if source}<span class="text-sm text-base-content/70" title={source.title}>{source.label}</span>{/if}
			</div>
		{:else}
			{#if entries.length > 0}
				<ul class="m-0 mb-1 list-none p-0">
					{#each entries as entry (entry.id)}<EntryRow {entry} editor={mayWork ? editor : undefined} />{/each}
				</ul>
			{/if}
			{#if editor.creatingDay === day.key}
				<div class={entries.length > 0 ? 'mt-3' : ''}><EntryEditForm {editor} oncancel={entries.length > 0 ? editor.cancel : undefined} /></div>
			{:else if mayWork && editor.timesMode !== 'none' && entries.length > 0 && !editor.open}
				<button type="button" class="quiet-link" onclick={addAnother}>{t('entries.another')}</button>
			{:else if entries.length === 0}
				<p class="m-0">{readOnlyText}</p>
			{/if}
		{/if}
		{#if day.workedMinutes > 0 && day.targetMinutes > 0}
			{@const difference = differenceText(day, data, today)}
			<p class="m-0 mt-2 flex flex-wrap items-center gap-x-2 text-sm text-base-content/70">
				{t('calendar.dayOfTarget', { worked: formatHm(day.workedMinutes), target: formatHm(day.targetMinutes) })}
				{#if difference}<span class={hoursTint(day, data, today)} data-testid="day-difference">{difference}</span>{/if}
			</p>
		{/if}
	{:else if !dayFull || pickStart}
		{#if error}<p role="alert" class="m-0 mb-3 text-sm text-error">{error}</p>{/if}
		<form class="flex flex-wrap items-end gap-3" onsubmit={submitAbsence} data-testid="absence-form">
			{#if kind === 'other'}
				<label class="field">{t('calendar.absence.what')}
					<select class="select w-44" value={typeId} onchange={(e) => (picked = e.currentTarget.value)} required disabled={saving}>
						{#if absenceTypes.length > 0}<option value="" disabled>{t('calendar.absence.choose')}</option>{/if}
						{#each absenceTypes as type (type.id)}<option value="c{type.id}">{type.name}</option>{/each}
						<option value="2">{t('format.absenceType.Other')}</option>
					</select>
				</label>
			{/if}
			{#if pickStart}
				<label class="field">{t('calendar.absence.from')}
					<input type="date" class="input w-42" value={day.key} min="2000-01-01" required {@attach focusFirst} onchange={(e) => setStart(e.currentTarget.value)} disabled={saving} />
				</label>
			{/if}
			<label class="field">{t('calendar.absence.until')}
				<input type="date" class="input w-42" value={to} min={day.key} required onchange={(e) => setEnd(e.currentTarget.value)} disabled={saving} />
			</label>
			<label class="field min-w-36 flex-1">{t('entries.note')}
				<input type="text" class="input w-full" maxlength="500" bind:value={note} disabled={saving} />
			</label>
			<label class="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" class="checkbox" bind:checked={halfDay} disabled={saving} />{t('absences.dialog.halfDay')}</label>
			<button type="submit" class="btn btn-primary ml-auto max-sm:w-full" disabled={saving}>
				{saving ? t('common.saving') : isSelf && mustRequest ? t('calendar.absence.ask') : t('calendar.absence.save')}
			</button>
		</form>
		{#if costText || awayText || creditHint}
			<p class="m-0 mt-3 text-sm text-base-content/70" data-testid="absence-cost">
				{costText} {awayText}
				{creditHint}
			</p>
		{/if}
		{#if kind === 'vacation'}
			{#each carryLines as line (line)}<p class="m-0 mt-1 text-sm text-base-content/70" data-testid="vacation-carry-line">{line}</p>{/each}
		{/if}
		{#if bridge}
			<p class="m-0 mt-1 text-sm text-base-content/70" data-testid="bridge-day">
				{t('calendar.absence.bridge', { day: formatDate(bridge.add, { weekday: 'long', day: 'numeric', month: 'long' }), count: bridge.free })}
				<button type="button" class="quiet-link" onclick={() => onrange(bridge.from, bridge.to)}>{t('calendar.absence.addBridge')}</button>
			</p>
		{/if}
	{/if}
</section>
