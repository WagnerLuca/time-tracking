<script lang="ts">
	import { untrack } from 'svelte';
	import type { AbsenceDayResponse, HolidayResponse, OrganizationMemberResponse, OrgRequestResponse } from '$lib/api';
	import { buildAbsenceSpans, monthBars, type MonthBar } from '$lib/utils/absenceSpans';
	import { isClosedDay, lockText } from '$lib/utils/closedPeriods';
	import { addDays, dateKey, parseDateKey } from '$lib/utils/dateHelpers';
	import { absenceTypeLabel, formatDate, formatDateShort } from '$lib/utils/formatters';
	import { calendarRows } from '$lib/utils/weekGrid';
	import LockIcon from './LockIcon.svelte';
	import { t } from '$lib/i18n';

	/**
	 * The team's month: one line per person, a bar where somebody is away. The chosen day is spelled out in the box below,
	 * so nothing has to be read off the narrow columns (on a phone a day is about 10 px wide).
	 */
	interface Props {
		members: OrganizationMemberResponse[];
		me: number | null | undefined;
		absences: AbsenceDayResponse[];
		/** Open absence requests the viewer decides on or made. */
		requests: OrgRequestResponse[];
		holidayMap: Map<string, HolidayResponse[]>;
		closed: Set<string>;
		groupId: number | null;
		/** The chosen day ('YYYY-MM-DD'); its month is the one shown. */
		day: string;
		loading: boolean;
		/** The person's page, or null when the viewer may not open it. */
		personHref: (m: OrganizationMemberResponse) => string | null;
		/** Opens the absence dialog for a date (when the viewer may add absences). */
		onadd?: (date: string) => void;
		addLabel: string;
	}
	let { members, me, absences, requests, holidayMap, closed, groupId, day = $bindable(), loading, personHref, onadd, addLabel }: Props = $props();

	const today = dateKey(new Date());
	const month = $derived(day.slice(0, 7));
	const days = $derived.by(() => {
		const first = parseDateKey(`${month}-01`);
		const count = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
		return Array.from({ length: count }, (_, i) => dateKey(addDays(first, i)));
	});
	const bars = $derived(monthBars(month, buildAbsenceSpans(absences), requests));

	/** Only people with a bar, unless all are asked for: a line without one says nothing. */
	let showAll = $state(false);
	const everyone = $derived(calendarRows(members, me, groupId));
	const away = $derived(everyone.filter((r) => bars.has(r.member.id!)));
	const rows = $derived(showAll ? everyone : away);
	const startsGroup = (i: number) => !rows[i].isMe && (i === 0 || rows[i - 1].isMe || rows[i - 1].group !== rows[i].group);
	const grouped = $derived(rows.some((r) => !r.isMe && r.group));

	const weekend = (key: string) => [0, 6].includes(parseDateKey(key).getDay());
	const free = (key: string) => weekend(key) || (holidayMap.get(key) ?? []).some((h) => !h.isHalfDay);

	function stepMonth(n: number) {
		const d = parseDateKey(`${month}-01`);
		const target = dateKey(new Date(d.getFullYear(), d.getMonth() + n, 1));
		day = target.slice(0, 7) === today.slice(0, 7) ? today : target;
	}
	const stepDay = (n: number) => (day = dateKey(addDays(day, n)));

	// One listener for the whole chart: the day follows from the place that was clicked
	let track = $state<HTMLElement>();
	function pick(e: MouseEvent) {
		if (!track || (e.target as HTMLElement).closest('a')) return;
		const box = track.getBoundingClientRect();
		const at = Math.floor(((e.clientX - box.left) / box.width) * days.length);
		if (at >= 0 && at < days.length) day = days[at];
	}

	const what = (bar: MonthBar) => (bar.span ? (bar.span.customTypeName ?? absenceTypeLabel(bar.span.type)) : t('calendar.legendPending')) + (bar.half ? ' ½' : '');
	const range = (bar: MonthBar) => (bar.from === bar.to ? formatDateShort(bar.from) : `${formatDateShort(bar.from)} – ${formatDateShort(bar.to)}`);
	const name = (m: OrganizationMemberResponse) => `${m.firstName ?? ''} ${m.lastName ?? ''}`.trim();

	const onDay = $derived(everyone.flatMap((r) => (bars.get(r.member.id!) ?? []).filter((b) => b.from <= day && b.to >= day).map((bar) => ({ row: r, bar }))));

	// A filter that hides everybody would leave an empty chart behind "all"
	$effect(() => {
		void groupId;
		untrack(() => (showAll = false));
	});
</script>

<section aria-labelledby="calendar-heading" data-testid="month-view">
	<div class="mb-3 flex items-center gap-0.5">
		<h2 id="calendar-heading" class="m-0 mr-2 text-2xl font-semibold max-sm:text-xl" aria-live="polite">{formatDate(`${month}-01`, { month: 'long', year: 'numeric' })}</h2>
		<button type="button" class="btn btn-ghost btn-square text-xl text-base-content/70" aria-label={t('absences.prevMonth')} onclick={() => stepMonth(-1)}>‹</button>
		<button type="button" class="btn btn-ghost btn-square text-xl text-base-content/70" aria-label={t('absences.nextMonth')} onclick={() => stepMonth(1)}>›</button>
		{#if isClosedDay(day, closed)}<LockIcon title={lockText(day)} class="ml-1" />{/if}
	</div>

	<!-- The mouse's way to a day; the box below has buttons for it -->
	<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
	<div class="team-month cursor-pointer" style="--days: {days.length}" onclick={pick} aria-busy={loading}>
		<!-- Behind all lines: weekends, holidays, today and the chosen day -->
		<div class="team-days" bind:this={track} aria-hidden="true">
			{#each days as d (d)}<span class:is-free={free(d)} class:is-open={d === day} data-day={d}></span>{/each}
		</div>
		<div class="team-line is-head" aria-hidden="true">
			<span></span>
			<div class="team-track">
				{#each days as d, i (d)}
					{#if d === today || (parseDateKey(d).getDay() === 1 && Math.abs(days.indexOf(today) - i) > 2)}
						<span class="justify-self-center" style="grid-column: {i + 1}"><span class={d === today ? 'cell-today' : ''}>{i + 1}</span></span>
					{/if}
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
						{#each bars.get(row.member.id!) ?? [] as bar (`${bar.from}${bar.kind}${bar.span?.ids[0] ?? ''}`)}
							<span class="team-bar mini is-{bar.kind}" class:is-half={bar.half} style="grid-column: {bar.start} / {bar.end + 1}" title="{what(bar)}, {range(bar)}" data-testid="month-bar"><span class="sr-only">{what(bar)}, {range(bar)}</span></span>
						{/each}
					</div>
				</li>
			{/each}
		</ul>
	</div>

	{#if rows.length === 0 && !loading}<p class="m-0 py-4 text-base-content/75">{t('absences.emptyMonth')}</p>{/if}
	<div class="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1 text-sm text-base-content/70">
		{#each [['is-vacation', t('format.dayType.vacation')], ['is-absent', t('calendar.legendAbsent')], ['is-pending', t('calendar.legendPending')]] as [cls, label] (cls)}
			<span class="inline-flex items-center gap-1.5"><span class="mini {cls} size-3 rounded-[3px]" aria-hidden="true"></span>{label}</span>
		{/each}
		{#if away.length < everyone.length}
			<button type="button" class="quiet-link ml-auto" aria-pressed={showAll} onclick={() => (showAll = !showAll)}>{showAll ? t('absences.showAway') : t('absences.showAll')}</button>
		{/if}
	</div>

	<section class="sticky bottom-3 z-10 mt-3 max-h-[45dvh] overflow-y-auto rounded-box bg-base-200 p-4 shadow-sm sm:p-5" aria-labelledby="team-day-heading" data-testid="day-details">
		<div class="flex flex-wrap items-center gap-x-1 gap-y-2">
			<h3 id="team-day-heading" class="m-0 mr-1 text-lg font-semibold first-letter:uppercase" aria-live="polite">{formatDate(day, { weekday: 'long', day: 'numeric', month: 'long' })}</h3>
			<button type="button" class="btn btn-ghost btn-square text-xl text-base-content/70" aria-label={t('absences.prevDay')} onclick={() => stepDay(-1)}>‹</button>
			<button type="button" class="btn btn-ghost btn-square text-xl text-base-content/70" aria-label={t('absences.nextDay')} onclick={() => stepDay(1)}>›</button>
			{#if onadd}<button type="button" class="btn btn-primary ml-auto max-sm:w-full" onclick={() => onadd(day)}>{addLabel}</button>{/if}
		</div>
		{#each holidayMap.get(day) ?? [] as h (h.id)}<p class="m-0 mt-2 text-base-content/75">{h.name}{h.isHalfDay ? ' ½' : ''}</p>{/each}
		{#if onDay.length === 0}
			<p class="m-0 mt-2 text-base-content/75">{t('absences.emptyDay')}</p>
		{:else}
			<ul class="m-0 mt-2 grid list-none grid-cols-[minmax(0,1fr)] gap-1.5 break-words p-0">
				{#each onDay as { row, bar } (`${row.member.id}${bar.kind}${bar.span?.ids[0] ?? bar.from}`)}
					<li><span class="font-medium">{name(row.member)}</span> <span class="text-base-content/75">{what(bar)}{bar.from === bar.to ? '' : `, ${range(bar)}`}{bar.span?.note ? ` · ${bar.span.note}` : ''}</span></li>
				{/each}
			</ul>
		{/if}
	</section>
</section>
