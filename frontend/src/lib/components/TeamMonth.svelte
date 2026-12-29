<script lang="ts">
	import { untrack } from 'svelte';
	import type { AbsenceDayResponse, HolidayResponse, OrganizationMemberResponse, OrgRequestResponse, TeamDayHoursResponse } from '$lib/api';
	import { organizationsApi } from '$lib/apiClient';
	import { toast } from '$lib/stores/toast.svelte';
	import { buildAbsenceSpans, monthBars, type MonthBar } from '$lib/utils/absenceSpans';
	import { differenceOf, tintOf } from '$lib/utils/calendarDays';
	import { isClosedDay, lockText } from '$lib/utils/closedPeriods';
	import { addDays, dateKey, parseDateKey } from '$lib/utils/dateHelpers';
	import { absenceTypeLabel, formatDate, formatDateShort, formatHm } from '$lib/utils/formatters';
	import { calendarRows } from '$lib/utils/weekGrid';
	import LockIcon from './LockIcon.svelte';
	import { t } from '$lib/i18n';

	/**
	 * The team's month: one line per person, a bar where somebody is away and, when asked for, the hours of the worked days
	 * against their target. Beside it (below on narrow screens) the chosen day is spelled out, so nothing has to be read off the
	 * narrow columns (on a phone a day is about 10 px wide); without a chosen day every absence of the month is listed there.
	 */
	interface Props {
		orgSlug: string;
		members: OrganizationMemberResponse[];
		me: number | null | undefined;
		absences: AbsenceDayResponse[];
		/** Open absence requests the viewer decides on or made. */
		requests: OrgRequestResponse[];
		holidayMap: Map<string, HolidayResponse[]>;
		closed: Set<string>;
		groupId: number | null;
		/** The month shown ('YYYY-MM'). */
		month: string;
		/** The chosen day ('YYYY-MM-DD') of that month, or none. */
		day: string | null;
		/** Also the hours of everybody whose times the viewer may see. */
		showHours: boolean;
		loading: boolean;
		/** The person's page, or null when the viewer may not open it. */
		personHref: (m: OrganizationMemberResponse) => string | null;
	}
	let { orgSlug, members, me, absences, requests, holidayMap, closed, groupId, month = $bindable(), day = $bindable(), showHours, loading, personHref }: Props = $props();

	const today = dateKey(new Date());
	const days = $derived.by(() => {
		const first = parseDateKey(`${month}-01`);
		const count = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
		return Array.from({ length: count }, (_, i) => dateKey(addDays(first, i)));
	});
	const bars = $derived(monthBars(month, buildAbsenceSpans(absences), requests));

	// ── Worked days ──

	let hours = $state.raw(new Map<number, Map<string, TeamDayHoursResponse>>());
	let hoursRequest = 0;
	$effect(() => {
		// `absences`: a new one changes how a day compares to its target
		void absences;
		const [slug, first, last, group, wanted] = [orgSlug, days[0], days[days.length - 1], groupId, showHours && !loading];
		if (wanted) untrack(() => loadHours(slug, first, last, group));
	});
	async function loadHours(slug: string, from: string, to: string, group: number | null) {
		const request = ++hoursRequest;
		try {
			const { data } = await organizationsApi.apiV1OrganizationsSlugTeamHoursGet(slug, from, to, group ?? undefined);
			if (request === hoursRequest) hours = new Map(data.map((p) => [p.userId!, new Map((p.days ?? []).map((d) => [d.date!, d]))]));
		} catch (err) {
			if (request !== hoursRequest) return;
			hours = new Map();
			toast.error(err, t('absences.hoursFailed'));
		}
	}
	const worked = (userId: number | undefined, key: string) => (showHours ? hours.get(userId!)?.get(key) : undefined);
	const hoursText = (d: TeamDayHoursResponse) =>
		d.missingEnd ? t('calendar.cell.missingEnd') : [formatHm(d.workedMinutes ?? 0), differenceOf(d.differenceMinutes)].filter(Boolean).join(', ');
	/** A whole day off says more than the hours of that day; the box below has both. */
	const workedDays = (userId: number) =>
		days.flatMap((key, i) => {
			const d = worked(userId, key);
			return d && !bars.get(userId)?.some((b) => b.kind !== 'pending' && !b.half && b.from <= key && b.to >= key) ? [{ key, column: i + 1, d }] : [];
		});

	/** Only people with a bar or hours, unless all are asked for: a line without one says nothing. */
	let showAll = $state(false);
	const everyone = $derived(calendarRows(members, me, groupId));
	const away = $derived(everyone.filter((r) => bars.has(r.member.id!) || (showHours && !!hours.get(r.member.id!)?.size)));
	const rows = $derived(showAll ? everyone : away);
	const startsGroup = (i: number) => !rows[i].isMe && (i === 0 || rows[i - 1].isMe || rows[i - 1].group !== rows[i].group);
	const grouped = $derived(rows.some((r) => !r.isMe && r.group));

	const weekend = (key: string) => [0, 6].includes(parseDateKey(key).getDay());
	const free = (key: string) => weekend(key) || (holidayMap.get(key) ?? []).some((h) => !h.isHalfDay);

	function stepMonth(n: number) {
		const d = parseDateKey(`${month}-01`);
		show(dateKey(new Date(d.getFullYear(), d.getMonth() + n, 1)).slice(0, 7));
	}
	function show(next: string) {
		month = next;
		day = next === today.slice(0, 7) ? today : null;
		picked = false;
	}
	function stepDay(n: number) {
		if (!day) return;
		day = dateKey(addDays(day, n));
		month = day.slice(0, 7);
	}

	// One listener for the whole chart: the day follows from the place that was clicked
	let track = $state<HTMLElement>();
	let hovered = $state<string | null>(null);
	function dayAt(e: MouseEvent): string | null {
		if (!track || (e.target as HTMLElement).closest('a')) return null;
		const box = track.getBoundingClientRect();
		return days[Math.floor(((e.clientX - box.left) / box.width) * days.length)] ?? null;
	}
	function pick(e: MouseEvent) {
		const at = dayAt(e);
		if (at) choose(at);
	}
	/** The same day again: nothing chosen. */
	function choose(key: string) {
		day = key === day ? null : key;
		picked = !!day;
	}
	/** Somebody chose the day: below the chart it then comes into view; today's, shown at first, covers nothing. */
	let picked = $state(false);

	/** Shown at every width: the chosen day, else today or the first Monday. */
	const tabStop = $derived(day ?? (days.includes(today) ? today : days.find((d) => parseDateKey(d).getDay() === 1)));
	function dayKey(e: KeyboardEvent & { currentTarget: HTMLElement }) {
		const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
		if (!step) return;
		e.preventDefault();
		const next = dateKey(addDays(e.currentTarget.dataset.dayButton!, step));
		e.currentTarget.parentElement?.querySelector<HTMLElement>(`[data-day-button="${next}"]`)?.focus();
	}

	const what = (bar: MonthBar) => (bar.span ? (bar.span.customTypeName ?? absenceTypeLabel(bar.span.type)) : t('calendar.legendPending')) + (bar.half ? ' ½' : '');
	const range = (bar: MonthBar) => (bar.from === bar.to ? formatDateShort(bar.from) : `${formatDateShort(bar.from)} – ${formatDateShort(bar.to)}`);
	const name = (m: OrganizationMemberResponse) => `${m.firstName ?? ''} ${m.lastName ?? ''}`.trim();

	const onDay = $derived(everyone.flatMap((r) => (bars.get(r.member.id!) ?? []).filter((b) => day && b.from <= day && b.to >= day).map((bar) => ({ row: r, bar }))));
	const workedOnDay = $derived(everyone.flatMap((row) => {
		const d = day ? worked(row.member.id, day) : undefined;
		return d ? [{ row, d }] : [];
	}));
	/** Without a chosen day: everybody's absences of the month, in order. */
	const inMonth = $derived(everyone.flatMap((r) => (bars.get(r.member.id!) ?? []).map((bar) => ({ row: r, bar }))).sort((a, b) => a.bar.from.localeCompare(b.bar.from)));
	const listed = $derived(day ? onDay : inMonth);
	const legend = $derived([
		['mini is-vacation', t('format.dayType.vacation')], ['mini is-sick', t('calendar.legendSick')], ['mini is-other', t('calendar.legendOther')], ['mini is-pending', t('calendar.legendPending')],
		...(showHours ? [['hours-over is-strong', t('absences.legendOver')], ['hours-under is-strong', t('absences.legendUnder')]] : [])
	]);

	// A filter that hides everybody would leave an empty chart behind "all"
	$effect(() => {
		void groupId;
		untrack(() => (showAll = false));
	});
</script>

<svelte:window onkeydown={(e) => { if (e.key === 'Escape' && day && !document.querySelector('dialog[open]')) choose(day); }} />

<section aria-labelledby="calendar-heading" data-testid="month-view">
	<!-- The arrows keep their place whatever the month is called -->
	<div class="mb-3 flex items-center gap-0.5">
		<h2 id="calendar-heading" class="m-0 text-2xl font-semibold max-sm:text-xl" aria-live="polite">{formatDate(`${month}-01`, { month: 'long', year: 'numeric' })}</h2>
		{#if isClosedDay(`${month}-01`, closed)}<LockIcon title={lockText(`${month}-01`)} class="ml-2" />{/if}
		<div class="ml-auto flex items-center gap-0.5">
			{#if month !== today.slice(0, 7)}<button type="button" class="quiet-link mr-2" onclick={() => show(today.slice(0, 7))}>{t('absences.thisMonth')}</button>{/if}
			<button type="button" class="btn btn-ghost btn-square text-xl text-base-content/70" aria-label={t('absences.prevMonth')} onclick={() => stepMonth(-1)}>‹</button>
			<button type="button" class="btn btn-ghost btn-square text-xl text-base-content/70" aria-label={t('absences.nextMonth')} onclick={() => stepMonth(1)}>›</button>
		</div>
	</div>

	<div class="team-view">
	<div class="min-w-0">
	<!-- The mouse's way to a day; the keyboard has the day numbers' buttons -->
	<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
	<div class="team-month cursor-pointer" style="--days: {days.length}" onclick={pick} onmousemove={(e) => (hovered = dayAt(e))} onmouseleave={() => (hovered = null)} aria-busy={loading}>
		<!-- Behind all lines: weekends, holidays, today and the chosen day -->
		<div class="team-days" bind:this={track} aria-hidden="true">
			{#each days as d (d)}<span class:is-free={free(d)} class:is-hover={d === hovered} class:is-open={d === day} data-day={d}></span>{/each}
		</div>
		<!-- One tab stop; the arrow keys walk through the days -->
		<div class="team-line is-head">
			<span></span>
			<div class="team-track">
				{#each days as d, i (d)}
					{@const major = d === today || (parseDateKey(d).getDay() === 1 && Math.abs(days.indexOf(today) - i) > 2)}
					<button type="button" class:is-minor={!major} style="grid-column: {i + 1}" tabindex={d === tabStop ? 0 : -1} aria-pressed={d === day} aria-label={formatDate(d, { weekday: 'long', day: 'numeric', month: 'long' })} data-day-button={d} onclick={(e) => { e.stopPropagation(); choose(d); }} onkeydown={dayKey}><span class="team-weekday text-xs">{formatDate(d, { weekday: 'short' }).slice(0, 2)}</span><span class={d === today ? 'cell-today' : ''}>{i + 1}</span></button>
				{/each}
			</div>
		</div>
		<ul class="relative m-0 list-none p-0">
			{#each rows as row, i (row.member.id)}
				{@const href = personHref(row.member)}
				{#if grouped && startsGroup(i)}<li class="pt-4 pb-1 font-semibold break-words">{row.group ?? t('team.noGroup')}</li>{/if}
				<li class="team-line" data-testid="month-row-{row.member.id}">
					{#if href}<a {href} class="truncate text-base-content no-underline hover:underline">{name(row.member)}</a>{:else}<span class="truncate">{name(row.member)}</span>{/if}
					<div class="team-track">
						{#each workedDays(row.member.id!) as { key, column, d } (key)}
							<span class="team-hours {d.missingEnd ? 'is-bad' : tintOf(d.differenceMinutes, d.targetMinutes ?? 0)}" style="grid-column: {column}" title={hoursText(d)} aria-hidden="true" data-testid="month-hours" data-date={key}><span>{d.missingEnd ? '?' : formatHm(d.workedMinutes ?? 0)}</span></span>
						{/each}
						{#each bars.get(row.member.id!) ?? [] as bar (`${bar.from}${bar.kind}${bar.span?.ids[0] ?? ''}`)}
							<span class="team-bar mini is-{bar.kind}" class:is-half={bar.half} style="grid-column: {bar.start} / {bar.end + 1}" title="{what(bar)}, {range(bar)}" data-testid="month-bar"><span aria-hidden="true">{bar.kind === 'sick' ? t('calendar.cell.sick') : what(bar)}</span><span class="sr-only">{what(bar)}, {range(bar)}</span></span>
						{/each}
					</div>
				</li>
			{/each}
		</ul>
	</div>

	{#if rows.length === 0 && !loading}<p class="m-0 py-4 text-base-content/75">{t('absences.emptyMonth')}</p>{/if}
	<div class="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-sm text-base-content/70">
		{#each legend as [cls, label] (cls)}
			<span class="inline-flex items-center gap-1.5"><span class="{cls} size-3 rounded-[3px] p-0!" aria-hidden="true"></span>{label}</span>
		{/each}
		{#if away.length < everyone.length}
			<button type="button" class="quiet-link ml-auto" aria-pressed={showAll} onclick={() => (showAll = !showAll)}>{showAll ? t('absences.showAway') : t('absences.showAll')}</button>
		{/if}
	</div>

	</div>
	<section class="team-side rounded-box bg-base-200 p-4 sm:p-5" class:is-picked={picked} aria-labelledby="team-day-heading" data-testid="day-details">
		<div class="flex items-center gap-x-0.5">
			<h3 id="team-day-heading" class="m-0 mr-auto text-lg font-semibold first-letter:uppercase" aria-live="polite">{day ? formatDate(day, { weekday: 'short', day: 'numeric', month: 'short' }) : t('absences.wholeMonth')}</h3>
			{#if day}
				<button type="button" class="btn btn-ghost btn-square btn-sm text-xl text-base-content/70" aria-label={t('absences.prevDay')} onclick={() => stepDay(-1)}>‹</button>
				<button type="button" class="btn btn-ghost btn-square btn-sm text-xl text-base-content/70" aria-label={t('absences.nextDay')} onclick={() => stepDay(1)}>›</button>
				<button type="button" class="btn btn-ghost btn-square btn-sm text-xl text-base-content/70" aria-label={t('absences.closeDay')} onclick={() => choose(day!)}>×</button>
			{/if}
		</div>
		{#if day}{#each holidayMap.get(day) ?? [] as h (h.id)}<p class="m-0 mt-2 text-base-content/75">{h.name}{h.isHalfDay ? ' ½' : ''}</p>{/each}{/if}
		{#if listed.length === 0}
			<p class="m-0 mt-2 text-base-content/75">{t(day ? 'absences.emptyDay' : 'absences.emptyMonth')}</p>
		{:else}
			<ul class="team-list mt-3">
				{#each listed as { row, bar } (`${row.member.id}${bar.kind}${bar.span?.ids[0] ?? bar.from}`)}
					<li class="flex gap-2.5">
						<span class="mini is-{bar.kind} mt-1.5 size-3 shrink-0 rounded-[3px]" aria-hidden="true"></span>
						<span class="min-w-0"><span class="font-medium">{name(row.member)}</span><span class="block text-sm text-base-content/75">{what(bar)}{day && bar.from === bar.to ? '' : `, ${range(bar)}`}{#if bar.span?.note}<span class="block">{bar.span.note}</span>{/if}</span></span>
					</li>
				{/each}
			</ul>
		{/if}
		{#if workedOnDay.length > 0}
			<ul class="team-list mt-4 border-t border-base-300 pt-4" data-testid="day-hours">
				{#each workedOnDay as { row, d } (row.member.id)}
					<li><span class="font-medium">{name(row.member)}</span><span class="block text-sm {d.missingEnd ? 'text-error' : 'text-base-content/75'}">{hoursText(d)}</span></li>
				{/each}
			</ul>
		{/if}
	</section>
	</div>
</section>
