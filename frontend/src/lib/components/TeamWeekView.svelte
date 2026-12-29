<script lang="ts">
	import { untrack } from 'svelte';
	import { appointmentsApi } from '$lib/apiClient';
	import { t } from '$lib/i18n';
	import { absenceTypeLabel, formatDate } from '$lib/utils/formatters';
	import { dateKey, parseDateKey } from '$lib/utils/dateHelpers';
	import { extractErrorMessage } from '$lib/utils/errorHandler';
	import { appointmentLabel, buildWeekRows, isoWeek, weekDayKeys, weekStart, type WeekRow } from '$lib/utils/weekGrid';
	import AppointmentDialog from '$lib/components/AppointmentDialog.svelte';
	import type { AbsenceDayResponse, AppointmentResponse, HolidayResponse, OrganizationMemberResponse } from '$lib/api';

	/**
	 * Team calendar week view (#83): one row per visible member, Mo–So columns with absences and
	 * appointments ("Termine"). The page loads absences/holidays; appointments are loaded here.
	 */
	interface Props {
		orgSlug: string;
		members: OrganizationMemberResponse[];
		me: number | null | undefined;
		isAdmin: boolean;
		absences: AbsenceDayResponse[];
		holidayMap: Map<string, HolidayResponse[]>;
		groupId: number | null;
		/** A day in the week to show first. */
		initialDate: Date;
		hideWeekend: boolean;
		/** Called with the shown Monday, so the page loads that year's absences. */
		onweekchange: (monday: Date) => void;
		/** Opens the page's absence dialog for a date (when the viewer may add absences). */
		onabsence?: (date: string) => void;
	}
	let { orgSlug, members, me, isAdmin, absences, holidayMap, groupId, initialDate, hideWeekend = $bindable(), onweekchange, onabsence }: Props = $props();

	let monday = $state(untrack(() => weekStart(initialDate)));
	const allDays = $derived(weekDayKeys(monday));
	const days = $derived(hideWeekend ? allDays.slice(0, 5) : allDays);
	const today = dateKey(new Date());
	const showsToday = $derived(allDays.includes(today));

	$effect(() => {
		const m = monday;
		untrack(() => onweekchange(m));
	});

	function move(weeks: number) {
		monday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + weeks * 7);
	}

	let appointments = $state<AppointmentResponse[]>([]);
	let loadError = $state('');
	let request = 0;

	async function loadAppointments() {
		const id = ++request;
		const [from, to] = [allDays[0], allDays[6]];
		try {
			const { data } = await appointmentsApi.apiV1OrganizationsSlugAppointmentsGet(orgSlug, from, to, undefined, groupId ?? undefined);
			if (id !== request) return;
			appointments = data;
			loadError = '';
		} catch (err) {
			if (id !== request) return;
			appointments = [];
			loadError = extractErrorMessage(err, t('appointments.week.loadFailed'));
		}
	}

	$effect(() => {
		void [orgSlug, allDays[0], groupId];
		untrack(loadAppointments);
	});

	const rows = $derived(
		buildWeekRows({
			members,
			me,
			days: allDays,
			absences,
			appointments,
			groupId
		})
	);

	function name(m: OrganizationMemberResponse): string {
		return `${m.firstName ?? ''} ${m.lastName ?? ''}`.trim();
	}

	function canAdd(row: WeekRow): boolean {
		return row.isMe || isAdmin;
	}

	function showGroupHeader(i: number): boolean {
		const row = rows[i];
		return !row.isMe && (i === 0 || rows[i - 1].isMe || rows[i - 1].group !== row.group);
	}

	// Appointment form
	let dialogOpen = $state(false);
	let dialogDate = $state('');
	let dialogUser = $state<OrganizationMemberResponse | null>(null);
	let editing = $state<AppointmentResponse | null>(null);

	function openNew(member: OrganizationMemberResponse | null, date: string) {
		editing = null;
		dialogUser = member;
		dialogDate = date;
		dialogOpen = true;
	}

	function openEdit(a: AppointmentResponse) {
		editing = a;
		dialogUser = members.find((m) => m.id === a.userId) ?? null;
		dialogOpen = true;
	}

	/** Header "+ Termin": today when it is in the shown week, else its Monday. */
	function openNewForWeek() {
		openNew(members.find((m) => m.id === me) ?? null, showsToday ? today : allDays[0]);
	}

	function isWeekend(key: string): boolean {
		const d = parseDateKey(key).getDay();
		return d === 0 || d === 6;
	}

	function absenceTitle(a: AbsenceDayResponse): string {
		return `${a.customTypeName ?? absenceTypeLabel(a.type)}${a.isHalfDay ? ' (½)' : ''}${a.note ? `: ${a.note}` : ''}`;
	}
</script>

<div data-testid="week-view">
	<div class="mb-3 flex flex-wrap items-center gap-0.5">
		<h2 id="calendar-heading" class="m-0 mr-2 text-2xl font-semibold max-sm:text-xl" aria-live="polite">
			{formatDate(allDays[0], { day: 'numeric', month: 'short' })} – {formatDate(allDays[6], { day: 'numeric', month: 'short' })}
			<span class="text-base font-normal text-base-content/70">{t('appointments.week.label', { week: isoWeek(monday) })}</span>
		</h2>
		<button type="button" class="btn btn-ghost btn-square ml-auto text-xl text-base-content/70" aria-label={t('appointments.week.prev')} onclick={() => move(-1)}>‹</button>
		<button type="button" class="btn btn-ghost btn-square text-xl text-base-content/70" aria-label={t('appointments.week.next')} onclick={() => move(1)}>›</button>
		<button type="button" class="btn btn-primary max-sm:mt-2 max-sm:w-full sm:ml-3" data-testid="add-appointment" onclick={openNewForWeek}>{t('appointments.add')}</button>
	</div>

	{#if loadError}<div class="alert alert-error text-sm mb-3" role="alert">{loadError}</div>{/if}

	<!-- Scrolls sideways on its own on a phone; the page never does -->
	<div class="overflow-x-auto">
		<table class="w-full table-fixed border-separate border-spacing-0" style="min-width: {hideWeekend ? 34 : 40}rem">
			<colgroup>
				<col class="w-28 sm:w-40" />
				{#each days as d (d)}<col style={isWeekend(d) ? 'width: 4.5rem' : ''} />{/each}
			</colgroup>
			<thead>
				<tr>
					<th scope="col" class="sticky left-0 z-20 bg-(--color-bg) text-left font-normal"><span class="sr-only">{t('appointments.week.member')}</span></th>
					{#each days as d (d)}
						{@const holidays = holidayMap.get(d) ?? []}
						<th scope="col" class="px-1 pb-2 text-left align-top text-sm font-normal" aria-current={d === today ? 'date' : undefined}>
							<span class={d === today ? 'cell-today -ml-1 inline-block' : 'text-base-content/70'}>{formatDate(d, { weekday: 'short', day: 'numeric' })}</span>
							{#each holidays as h (h.id)}
								<span class="block truncate text-base-content/70" title={h.name ?? ''}>{h.name}{h.isHalfDay ? ' ½' : ''}</span>
							{/each}
						</th>
					{/each}
				</tr>
			</thead>
			<tbody>
				{#each rows as row, i (row.member.id)}
					{@const id = row.member.id}
					{#if showGroupHeader(i)}
						<tr>
							<th scope="colgroup" colspan={days.length + 1} class="pt-4 pb-1 text-left font-semibold">{row.group ?? t('appointments.week.noGroup')}</th>
						</tr>
					{/if}
					<tr data-testid="week-row-{id}">
						<th scope="row" class="sticky left-0 z-10 border-b border-base-300 bg-(--color-bg) py-1.5 pr-2 text-left font-normal">
							<span class="block break-words">{name(row.member)}{#if showsToday && row.member.isPresent}<span class="block text-sm text-success">{t('team.present')}</span>{/if}</span>
						</th>
						{#each days as d (d)}
							{@const cell = row.cells[d]}
							<td class="relative border-b border-base-300 p-1 align-top {isWeekend(d) ? 'bg-base-200' : ''}" data-testid="week-cell-{id}-{d}">
								{#if canAdd(row)}
									<!-- The cell's empty area: a button behind the chips -->
									<button
										type="button"
										class="absolute inset-0 w-full h-full rounded-md hover:bg-base-200 focus-visible:outline-2 focus-visible:outline-primary focus-visible:-outline-offset-2"
										aria-label={t('appointments.addFor', { date: formatDate(d), name: name(row.member) })}
										onclick={() => openNew(row.member, d)}
									></button>
								{/if}
								<div class="relative flex flex-col gap-0.5 min-h-11 pointer-events-none">
									{#each cell.absences as a (a.id)}
										<span class="pointer-events-auto block truncate rounded px-1.5 text-sm leading-6 {a.type === 'Vacation' ? 'bg-primary/20' : a.type === 'SickDay' ? 'bg-base-content/20' : 'bg-info/20'}" title={absenceTitle(a)}>
											{a.customTypeName ?? absenceTypeLabel(a.type)}{a.isHalfDay ? ' ½' : ''}
										</span>
									{/each}
									{#each cell.appointments as a (a.id)}
										{@const label = appointmentLabel(a)}
										{#if a.canEdit}
											<button type="button" class="pointer-events-auto block w-full truncate text-left rounded bg-base-300 px-1.5 text-sm leading-6 pointer-coarse:min-h-11 hover:underline" title={label} data-testid="appointment-chip" onclick={() => openEdit(a)}>{label}</button>
										{:else}
											<span class="pointer-events-auto block truncate rounded bg-base-300 px-1.5 text-sm leading-6" title={label} data-testid="appointment-chip">{label}</span>
										{/if}
									{/each}
								</div>
							</td>
						{/each}
					</tr>
				{:else}
					<tr><td colspan={days.length + 1} class="p-4 text-center text-base-content/70">{t('appointments.week.empty')}</td></tr>
				{/each}
			</tbody>
		</table>
	</div>
	<button type="button" class="quiet-link mt-2 text-sm" aria-pressed={hideWeekend} onclick={() => (hideWeekend = !hideWeekend)}>{hideWeekend ? t('appointments.week.showWeekend') : t('appointments.week.hideWeekend')}</button>
</div>

<AppointmentDialog
	open={dialogOpen}
	{orgSlug}
	date={dialogDate}
	appointment={editing}
	userId={dialogUser?.id ?? null}
	userName={dialogUser ? name(dialogUser) : undefined}
	onclose={() => (dialogOpen = false)}
	onsaved={loadAppointments}
	{onabsence}
/>
