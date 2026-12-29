<script lang="ts">
	import { getOrgDetail, invalidateOrgDetail } from '$lib/stores/orgDetail';
	import { onMount, tick, untrack } from 'svelte';
	import { auth } from '$lib/stores/auth.svelte';
	import { inbox } from '$lib/stores/inbox.svelte';
	import { organizationsApi, timeTrackingApi, workScheduleApi, absenceDayApi, groupApi, reportsApi, memberEntriesApi } from '$lib/apiClient';
	import type { TimeEntryResponse, WorkScheduleResponse, OrganizationDetailResponse, AbsenceTypeDefinitionResponse, EffectivePermissionsResponse, ComplianceDayResponse, FrozenDayResponse } from '$lib/api';
	import { formatHm, formatDate, formatNumber, getMonthName, dayNamesShort } from '$lib/utils/formatters';
	import { addDays, dateKey, daysBetween, parseDateKey } from '$lib/utils/dateHelpers';
	import { extractErrorMessage, getErrorStatus } from '$lib/utils/errorHandler';
	import { balanceToMinutes, type BalanceMinutes } from '$lib/utils/balance';
	import { isOrgAdmin } from '$lib/utils/orgRules';
	import { loadDaysOff as fetchDaysOff, emptyDaysOff, type DaysOffData } from '$lib/utils/daysOff';
	import { createEntryEditor } from '$lib/utils/entryEditor.svelte';
	import { buildDay, buildMonth, cellText, dayFacts, differenceText, hoursTint, type CalendarData, type CalendarDay } from '$lib/utils/calendarDays';
	import { requestDays } from '$lib/utils/requestDays';
	import { fetchAllPages } from '$lib/utils/pagination';
	import { vacationTotal } from '$lib/utils/vacation';
	import { canSee } from '$lib/utils/visibility';
	import Skeleton from '$lib/components/Skeleton.svelte';
	import DayPanel, { type DayKind } from '$lib/components/DayPanel.svelte';
	import BalanceTrend from '$lib/components/BalanceTrend.svelte';
	import LockIcon from '$lib/components/LockIcon.svelte';
	import { closedMonthSet, isClosedDay, lockText } from '$lib/utils/closedPeriods';
	import { t, tp } from '$lib/i18n';

	/**
	 * A person's month: hours, absences and requests, one word per day. A click opens the day below its week
	 * (`DayPanel`), dragging with the mouse opens several days at once, the month's name shows the year. Below it the
	 * balance over the last weeks. Used for oneself ("Ich") and on a member's page.
	 */
	interface Props {
		orgSlug: string;
		orgId?: number | null;
		userId: number;
		/** The caller's own calendar: own endpoints and rules. */
		isSelf?: boolean;
		/** Optional preloaded org detail (avoids an extra fetch). */
		orgDetail?: OrganizationDetailResponse | null;
		/** Deep link: open this day ('YYYY-MM-DD') … */
		focusDate?: string | null;
		/** … and the form of this entry. */
		focusEntryId?: number | null;
		/** … or a new entry / an absence on that day. */
		focusAction?: 'add' | 'absence' | null;
		/** Called whenever the balance was (re)loaded, e.g. after an entry edit. */
		onbalance?: (balance: BalanceMinutes | null) => void;
		/** After a change in the calendar (entries, absences). */
		onchanged?: () => void;
		/** Admin corrections: the caller may add, edit and delete this member's entries (not with isSelf). */
		canCorrect?: boolean;
		/** Why today is off ("Urlaub", a holiday's name), for the clock; empty on a working day. */
		todayOff?: string;
	}
	let { orgSlug, orgId = null, userId, isSelf = false, orgDetail: orgDetailProp = null, focusDate = null, focusEntryId = null, focusAction = null, onbalance, onchanged, canCorrect = false, todayOff = $bindable('') }: Props = $props();
	/** Correcting someone else's entries through the admin endpoints. */
	const correcting = $derived(!isSelf && canCorrect);

	const today = dateKey(new Date());
	let year = $state(new Date().getFullYear());
	let month = $state(new Date().getMonth()); // 0-indexed
	let yearOpen = $state(false);
	const monthKey = $derived(`${year}-${String(month + 1).padStart(2, '0')}`);

	let loading = $state(true);
	let loadError = $state('');
	let entries = $state<TimeEntryResponse[]>([]);
	let workSchedule = $state<WorkScheduleResponse | null>(null);
	let schedulePeriods = $state<WorkScheduleResponse[]>([]);
	let daysOff = $state<DaysOffData>(emptyDaysOff());
	let daysOffYear = $state<number | null>(null);
	let fetchedOrgDetail = $state<OrganizationDetailResponse | null>(null);
	const orgDetail = $derived(orgDetailProp ?? fetchedOrgDetail);
	let absenceTypes = $state<AbsenceTypeDefinitionResponse[]>([]);
	let effectivePerms = $state<EffectivePermissionsResponse | null>(null);
	/** Working Time Act and core working hours findings of the shown month, by day. */
	let compliance = $state(new Map<string, ComplianceDayResponse>());
	/** Days of closed months as frozen when they were closed (issue #81). */
	let frozen = $state(new Map<string, FrozenDayResponse>());
	/** Counts balance loads: the trend below follows every change. */
	let balanceVersion = $state(0);

	const isAdmin = $derived(isOrgAdmin(orgDetail?.members?.find((m) => m.id === auth.user?.id)?.role));
	/** Closed months (issue #57): marked for everyone; locked for non-admins (admins change them with a reason). */
	const closed = $derived(closedMonthSet(orgDetail?.closedMonths));
	const absenceMode = $derived(effectivePerms?.absenceSelfServiceMode ?? orgDetail?.absenceSelfServiceMode ?? 'Allowed');
	const canAbsence = $derived(isAdmin || (isSelf && absenceMode !== 'Disabled'));
	const mustRequest = $derived(!isAdmin && isSelf && absenceMode === 'RequiresApproval');

	const editor = createEntryEditor({
		getOrgDetail: () => orgDetail,
		getPermissions: () => effectivePerms,
		getOrgSlug: () => orgSlug,
		getOrgId: () => orgId ?? orgDetail?.id ?? null,
		getMemberId: () => (correcting ? userId : null),
		onChanged: async () => {
			await Promise.all([loadEntries(), loadBalance(), isSelf ? inbox.load() : null]);
			onchanged?.();
		}
	});
	const canWork = $derived(correcting || (isSelf && (editor.timesMode !== 'none' || editor.pauseMode !== 'none')));

	/** Days somebody still has to decide on. */
	const pending = $derived(new Set(
		(isSelf ? inbox.ownOpen : inbox.toApprove.filter((r) => r.userId === userId))
			.filter((r) => r.organizationSlug === orgSlug)
			.flatMap(requestDays)
	));
	const data = $derived<CalendarData>({ entries, schedule: workSchedule, periods: schedulePeriods, daysOff, frozen, pending });
	const weeks = $derived(buildMonth(year, month, data, today));
	const monthName = $derived(getMonthName(new Date(year, month, 1)) + (year === Number(today.slice(0, 4)) ? '' : ` ${year}`));

	$effect(() => {
		todayOff = buildDay(new Date(), data, today).dayTypeLabel;
	});

	/** Vacation days left this year; null when there is no allowance or it is not visible to the caller. */
	const vacationLeft = $derived.by(() => {
		const m = orgDetail?.members?.find((x) => x.id === userId);
		return m && vacationTotal(m) > 0 && canSee(m, 'VacationBalance') ? (m.vacationDaysRemaining ?? 0) : null;
	});

	// ── The opened day (or dragged range) ──

	let selection = $state<{ from: string; to: string } | null>(null);
	let kind = $state<DayKind>('work');
	const allDays = $derived(weeks.flat());
	const openDay = $derived(selection ? (allDays.find((d) => d?.key === selection!.from) ?? null) : null);
	/** The panel opens below the week in which the selection ends (within this month). */
	const panelAnchor = $derived.by(() => {
		if (!openDay || !selection) return null;
		return allDays.findLast((d) => d && d.key <= selection!.to)?.key ?? null;
	});

	function defaultKind(from: string, to: string): DayKind {
		const day = allDays.find((d) => d?.key === from);
		if (to !== from) return 'vacation';
		if (day?.dayType === 'vacation') return 'vacation';
		if (day?.dayType === 'sick') return 'sick';
		if (day?.dayType === 'other-absence') return 'other';
		const hasEntries = entries.some((e) => e.startTime && dateKey(new Date(e.startTime)) === from);
		if (hasEntries || !canAbsence || !canWork) return hasEntries || !canAbsence ? 'work' : 'vacation';
		return from > today ? 'vacation' : 'work';
	}

	async function open(from: string, to = from, as?: DayKind) {
		editor.cancel();
		asking = null;
		selection = { from, to };
		kind = as ?? defaultKind(from, to);
		await tick();
		grid?.querySelector('[data-testid="day-details"]')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
	}

	/** "Urlaub beantragen": the same panel above the days, with both dates to choose. */
	let asking = $state<{ from: string; to: string } | null>(null);
	const askDay = $derived(asking ? buildDay(parseDateKey(asking.from), data, today) : null);
	let askLink = $state<HTMLButtonElement>();
	async function toggleAsk() {
		if (asking) return closeAsk();
		editor.cancel();
		selection = null;
		kind = 'vacation';
		const facts = dayFacts(data);
		let day = addDays(today, 1);
		for (let i = 0; i < 30 && (facts.cost(dateKey(day)) === 0 || facts.absent(dateKey(day))); i++) day = addDays(day, 1);
		asking = { from: dateKey(day), to: dateKey(day) };
	}
	function closeAsk() {
		asking = null;
		askLink?.focus();
	}
	/** The month (and the holidays of its year) follow the first day. */
	async function setAsked(from: string, to: string) {
		asking = { from, to };
		if (!yearOpen && !from.startsWith(monthKey)) await goTo(Number(from.slice(0, 4)), Number(from.slice(5, 7)) - 1);
	}

	function close() {
		const from = selection?.from;
		editor.cancel();
		selection = null;
		if (from) grid?.querySelector<HTMLElement>(`[data-day="${from}"]`)?.focus();
	}

	async function setRange(from: string, to: string) {
		if (!from.startsWith(monthKey)) await goTo(Number(from.slice(0, 4)), Number(from.slice(5, 7)) - 1);
		selection = { from, to };
	}

	// ── Dragging over days with the mouse (touch scrolls; the panel has a date field for everyone) ──

	let grid = $state<HTMLElement>();
	let drag = $state<{ from: string; to: string } | null>(null);
	let dragged = false;
	const marked = $derived.by(() => {
		const r = drag ?? selection ?? asking;
		return r && (r.from !== r.to || r === asking) ? new Set(daysBetween(r.from, r.to)) : null;
	});

	function dragStart(e: PointerEvent, key: string) {
		dragged = false;
		if (e.pointerType !== 'mouse' || e.button !== 0 || !canAbsence) return;
		drag = { from: key, to: key };
	}
	function dragOver(key: string) {
		if (drag && drag.to !== key) {
			drag = { from: drag.from, to: key };
			dragged = true;
		}
	}
	function dragEnd() {
		if (drag && dragged && drag.from !== drag.to) {
			const [from, to] = [drag.from, drag.to].sort();
			open(from, to);
		} else dragged = false;
		drag = null;
	}

	function press(key: string) {
		if (dragged) {
			dragged = false; // the click that ends a drag
			return;
		}
		if (selection?.from === key && selection.to === key) close();
		else open(key);
	}

	/** Arrow keys walk through the days, as in a date picker. */
	function gridKey(e: KeyboardEvent) {
		const key = (e.target as HTMLElement).dataset.day;
		const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
		if (e.key === 'Escape' && selection) {
			close();
			return;
		}
		if (!key || !step) return;
		const next = grid?.querySelector<HTMLElement>(`[data-day="${dateKey(addDays(key, step))}"]`);
		if (!next) return;
		e.preventDefault();
		next.focus();
	}

	// ── Loading ──

	onMount(loadAll);

	// Deep link (?date=…&entry=…): react to the props, so a changed query on the same page works too
	$effect(() => {
		const [date, entryId, action] = [focusDate, focusEntryId, focusAction];
		if (loading || !date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
		untrack(() => applyFocus(date, entryId, action));
	});

	async function applyFocus(date: string, entryId: number | null, action: 'add' | 'absence' | null) {
		yearOpen = false;
		if (!date.startsWith(monthKey)) await goTo(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1);
		await open(date, date, action === 'absence' && canAbsence ? 'vacation' : action === 'add' || entryId != null ? 'work' : undefined);
		const entry = entryId != null ? entries.find((e) => e.id === entryId) : undefined;
		if (entry && !entry.isRunning && canWork && !(isClosedDay(date, closed) && !isAdmin) && editor.entryId !== entry.id) editor.startEdit(entry);
	}

	async function loadAll() {
		loading = true;
		loadError = '';
		frozen = new Map();
		await Promise.all([
			loadDaysOff(), // first: marks the year as loaded, so loadEntries doesn't fetch it again
			loadEntries(),
			loadSchedules(),
			loadOrg(),
			loadBalance(),
			absenceDayApi.apiV1OrganizationsSlugAbsenceTypesGet(orgSlug).then((r) => (absenceTypes = r.data)).catch(() => (absenceTypes = [])), // only the built-in types are offered then
			groupApi.apiV1OrganizationsSlugEffectivePermissionsGet(orgSlug).then((r) => (effectivePerms = r.data)).catch(() => (effectivePerms = null)) // the org defaults apply then
		]);
		loading = false;
	}

	async function loadOrg() {
		if (orgDetailProp) return;
		try {
			fetchedOrgDetail = await getOrgDetail(orgSlug);
		} catch (err) {
			loadError = extractErrorMessage(err, t('calendar.loadOrgFailed'));
		}
	}

	/** Only the newest load counts: a slower, older answer would bring back entries as they were before a change. */
	let entriesLoad = 0;
	async function loadEntries() {
		const load = ++entriesLoad;
		const from = new Date(year, month, 1);
		const to = new Date(year, month + 1, 0, 23, 59, 59, 999);
		if (daysOffYear !== year) loadDaysOff();
		loadCompliance(from, to);
		loadFrozen(from, to);
		try {
			const list = await fetchAllPages((limit, offset) =>
				(isSelf
					? timeTrackingApi.apiV1TimeTrackingGet(orgId ?? undefined, from.toISOString(), to.toISOString(), limit, offset)
					: organizationsApi.apiV1OrganizationsSlugMemberEntriesMemberIdGet(orgSlug, userId, from.toISOString(), to.toISOString(), limit, offset)
				).then((r) => r.data));
			if (load === entriesLoad) entries = list;
		} catch (err) {
			if (load !== entriesLoad) return;
			loadError = extractErrorMessage(err, t('calendar.loadEntriesFailed'));
			entries = [];
		}
	}

	async function loadCompliance(from: Date, to: Date) {
		const shown = monthKey;
		try {
			const { data } = await memberEntriesApi.apiV1OrganizationsSlugMembersMemberIdComplianceGet(orgSlug, userId, dateKey(from), dateKey(to));
			if (shown === monthKey) compliance = new Map(data.map((d) => [d.date ?? '', d]));
		} catch {
			compliance = new Map(); // 403: not visible to the caller; the calendar works without markers
		}
	}

	async function loadFrozen(from: Date, to: Date) {
		try {
			const { data } = await memberEntriesApi.apiV1OrganizationsSlugMembersMemberIdFrozenDaysGet(orgSlug, userId, dateKey(from), dateKey(to));
			frozen = new Map(data.map((d) => [d.date ?? '', d]));
		} catch {
			frozen = new Map(); // 403: not visible to the caller; the calendar computes every day then
		}
	}

	async function loadSchedules() {
		try {
			const [current, all] = await Promise.all(isSelf
				? [workScheduleApi.apiV1OrganizationsSlugWorkScheduleGet(orgSlug), workScheduleApi.apiV1OrganizationsSlugWorkSchedulesGet(orgSlug)]
				: [workScheduleApi.apiV1OrganizationsSlugMembersMemberIdWorkScheduleGet(orgSlug, userId), workScheduleApi.apiV1OrganizationsSlugMembersMemberIdWorkSchedulesGet(orgSlug, userId)]);
			workSchedule = current.data;
			schedulePeriods = all.data;
		} catch (err) {
			workSchedule = null;
			schedulePeriods = [];
			// 403: hours visible, schedule not — the days then show no missing time
			if (getErrorStatus(err) !== 403) loadError = extractErrorMessage(err, t('calendar.loadScheduleFailed'));
		}
	}

	/** The shown year and a month on either side, so a vacation over New Year is counted right. */
	async function loadDaysOff() {
		const y = (daysOffYear = year);
		const data = await fetchDaysOff(orgSlug, userId, new Date(y - 1, 11, 1), new Date(y + 1, 0, 31));
		if (y === year) daysOff = data;
	}

	async function onAbsenceChanged() {
		invalidateOrgDetail(orgSlug); // vacation counts changed
		await Promise.all([loadDaysOff(), loadEntries(), loadOrg(), loadBalance()]);
		onchanged?.();
	}

	/** Lets the parent refresh the balance after changes made outside the calendar (e.g. initial overtime). */
	export function reloadBalance() {
		return loadBalance();
	}

	/** …and the hours too, e.g. after the timer stopped. */
	export async function reload() {
		await Promise.all([loadEntries(), loadBalance()]);
	}

	async function loadBalance() {
		let balance: BalanceMinutes | null = null;
		try {
			balance = balanceToMinutes((await reportsApi.apiV1OrganizationsSlugMembersMemberIdBalanceGet(orgSlug, userId)).data);
		} catch (err) {
			// 403: the caller may see the calendar but not this member's balance
			if (getErrorStatus(err) !== 403) loadError = extractErrorMessage(err, t('calendar.loadBalanceFailed'));
		}
		balanceVersion++;
		onbalance?.(balance);
	}

	// ── Navigation ──

	async function goTo(y: number, m: number) {
		const d = new Date(y, m, 1);
		if (selection) editor.cancel();
		selection = null;
		year = d.getFullYear();
		month = d.getMonth();
		entries = [];
		compliance = new Map();
		if (!yearOpen) await loadEntries();
		else if (daysOffYear !== year) loadDaysOff();
	}
	function step(n: number) {
		return yearOpen ? goTo(year + n, month) : goTo(year, month + n);
	}
	function openMonth(m: number) {
		yearOpen = false;
		goTo(year, m);
	}
	function toggleYear() {
		editor.cancel();
		selection = null;
		yearOpen = !yearOpen;
		if (!yearOpen) loadEntries();
	}

	// ── Texts ──

	const weekdayNames = $derived(dayNamesShort());

	function finding(key: string): string {
		const day = compliance.get(key);
		if (!day) return '';
		const parts: string[] = [];
		if (day.dailyMax) parts.push(t('calendar.compliance.dailyMax', { hours: formatNumber(day.netHours ?? 0, { maximumFractionDigits: 1 }) }));
		if (day.restPeriod) parts.push(t('calendar.compliance.restPeriod', { hours: formatNumber(day.restHoursBefore ?? 0, { maximumFractionDigits: 1 }) }));
		if (day.coreHours)
			parts.push(t('calendar.compliance.coreHours', {
				window: (day.coreHoursWindow ?? '').replace('-', '–'),
				issues: (day.coreHoursIssues ?? []).map((i) => t(`calendar.compliance.issues.${i as 'late' | 'early' | 'gap' | 'missing'}`)).join(', '),
				minutes: day.coreHoursMissingMinutes ?? 0
			}));
		if (day.coreHours && day.coreHoursBackfilled) parts.push(t('calendar.compliance.coreHoursBackfilled'));
		if (day.coreHoursAppointments?.length)
			parts.push(t('calendar.compliance.coreHoursAppointments', {
				ranges: day.coreHoursAppointments.map((r) => (r === 'allDay' ? t('calendar.compliance.allDay') : r.replace('-', '–'))).join(', ')
			}));
		return parts.join(' ');
	}

	/** Today's own hours are the big figure above the calendar. */
	const text = (day: CalendarDay) => (isSelf && day.isToday && day.workedMinutes > 0 && !day.dayType && !day.hasFailure ? '' : cellText(day, today));
	/** The cell shows hours (not "Urlaub", "Antrag" …). */
	const hours = (day: CalendarDay) => day.workedMinutes > 0 && cellText(day, today) === formatHm(day.workedMinutes);
	const label = (day: CalendarDay) =>
		[formatDate(day.date, { weekday: 'long', day: 'numeric', month: 'long' }), day.dayTypeLabel || cellText(day, today).replace('–', t('calendar.readOnly.missing')), hours(day) ? differenceText(day, data, today) : '', finding(day.key)].filter(Boolean).join(', ');

	function cellClass(day: CalendarDay): string {
		if (marked?.has(day.key)) return 'is-marked';
		if (day.hasFailure) return 'is-bad';
		if (day.dayType === 'vacation') return 'is-vacation';
		if (day.dayType === 'sick') return 'is-sick';
		if (day.dayType === 'other-absence') return 'is-other';
		if (day.pending) return 'is-pending';
		return day.dayType === 'holiday' || day.isWeekend ? 'is-free' : '';
	}

	/** The year at a glance: absences, holidays and requests only (no hours, so nothing to load). */
	const yearMonths = $derived(yearOpen ? Array.from({ length: 12 }, (_, m) => ({ month: m, days: buildMonth(year, m, { ...data, entries: [], frozen: new Map() }, today).flat() })) : []);
</script>

<svelte:window onpointerup={dragEnd} />

<div>
	{#if loadError}
		<div role="alert" class="alert alert-error text-sm mb-4 max-sm:alert-vertical">
			<span>{loadError}</span>
			<button type="button" class="btn btn-sm" onclick={loadAll}>{t('common.retry')}</button>
		</div>
	{/if}

	{#if loading}
		<Skeleton lines={2} />
	{:else}
		<section aria-label={t('calendar.label')}>
			<div class="mb-3 flex items-center gap-0.5">
				<h2 class="m-0 mr-2 text-2xl font-semibold max-sm:text-xl">
					<button type="button" class="min-h-11 text-left hover:text-primary" aria-expanded={yearOpen} aria-label={yearOpen ? t('calendar.hideYear', { year }) : t('calendar.showYear', { month: monthName })} onclick={toggleYear}>{yearOpen ? year : monthName}</button>
				</h2>
				<button type="button" class="btn btn-ghost btn-square text-xl text-base-content/70" aria-label={yearOpen ? t('calendar.prevYear') : t('calendar.prevMonth')} onclick={() => step(-1)}>‹</button>
				<button type="button" class="btn btn-ghost btn-square text-xl text-base-content/70" aria-label={yearOpen ? t('calendar.nextYear') : t('calendar.nextMonth')} onclick={() => step(1)}>›</button>
				{#if !yearOpen && closed.has(monthKey)}<LockIcon title={lockText(monthKey)} class="ml-1" />{/if}
				<div class="ml-auto flex flex-wrap items-center justify-end gap-x-4">
					{#if vacationLeft != null}
						<p class="m-0 text-right text-sm text-base-content/70" data-testid="vacation-left"><b class="text-base font-semibold {vacationLeft < 0 ? 'text-error' : 'text-base-content'}">{formatNumber(vacationLeft)}</b> {tp('calendar.vacationLeft', vacationLeft)}</p>
					{/if}
					{#if isSelf && canAbsence && !yearOpen}
						<button bind:this={askLink} type="button" class="quiet-link text-sm" aria-expanded={!!asking} onclick={toggleAsk}>{t(mustRequest ? 'calendar.absence.askVacation' : 'calendar.absence.enterVacation')}</button>
					{/if}
				</div>
			</div>
			{#if asking && askDay && !yearOpen}
				<DayPanel
					day={askDay} to={asking.to} {kind} {data} {orgSlug} {userId} {orgDetail} {absenceTypes} {editor} {isSelf} {isAdmin} {canWork} {canAbsence} {mustRequest}
					closed={isClosedDay(askDay.key, closed)}
					finding=""
					pickStart
					onkind={(k) => (kind = k)}
					onrange={setAsked}
					onclose={closeAsk}
					onchanged={onAbsenceChanged}
				/>
			{/if}

			{#if yearOpen}
				<div class="grid grid-cols-3 gap-x-4 gap-y-5 sm:grid-cols-4" data-testid="year-view">
					{#each yearMonths as m (m.month)}
						<button type="button" class="self-start text-left hover:text-primary" onclick={() => openMonth(m.month)}>
							<span class="mb-1.5 block text-sm font-semibold">{getMonthName(new Date(year, m.month, 1))}</span>
							<span class="grid grid-cols-7 gap-0.5" aria-hidden="true">
								{#each m.days as day, i (i)}
									<span class="aspect-square rounded-[3px] {day ? `mini ${cellClass(day)} ${day.isToday ? 'is-today' : ''}` : ''}"></span>
								{/each}
							</span>
						</button>
					{/each}
				</div>
				<p class="m-0 mt-5 flex flex-wrap gap-x-5 gap-y-1 text-sm text-base-content/70">
					{#each [['is-vacation', t('format.dayType.vacation')], ['is-sick', t('calendar.legendSick')], ['is-other', t('calendar.legendOther')], ['is-pending', t('calendar.legendPending')]] as [cls, name] (cls)}
						<span class="inline-flex items-center gap-1.5"><span class="mini {cls} size-3 rounded-[3px]" aria-hidden="true"></span>{name}</span>
					{/each}
				</p>
			{:else}
				<!-- svelte-ignore a11y_no_static_element_interactions (arrow keys move between the day buttons inside) -->
				<div bind:this={grid} class="grid select-none grid-cols-7 gap-0.5 sm:gap-1" onkeydown={gridKey}>
					{#each weekdayNames as name (name)}<span class="pb-1 text-center text-sm text-base-content/70" aria-hidden="true">{name}</span>{/each}
					{#each weeks as week, w (w)}
						{#each week as day, i (day?.key ?? `${w}-${i}`)}
							{#if day}
								{@const note = finding(day.key)}
								<button
									type="button"
									class="cell {cellClass(day)}"
									class:is-open={selection?.from === day.key}
									data-day={day.key}
									aria-label={label(day)}
									aria-expanded={selection?.from === day.key}
									aria-current={day.isToday ? 'date' : undefined}
									title={note || (day.dayType === 'holiday' || day.dayType === 'other-absence' ? day.dayTypeLabel : hours(day) ? differenceText(day, data, today) || undefined : undefined)}
									onpointerdown={(e) => dragStart(e, day.key)}
									onpointerenter={() => dragOver(day.key)}
									onclick={() => press(day.key)}
								>
									<span class={day.isToday ? 'cell-today' : ''}>{day.date.getDate()}</span>
									<small class={hours(day) ? hoursTint(day, data, today) : ''}>{text(day)}</small>
									{#if note}<span class="absolute right-1 top-0.5 text-[0.7rem] leading-none text-warning" data-testid="compliance-marker" aria-hidden="true">⚠</span>{/if}
								</button>
							{:else}
								<span></span>
							{/if}
						{/each}
						{#if selection && openDay && panelAnchor && week.some((d) => d?.key === panelAnchor)}
							{#key selection.from}
								<div class="col-span-full select-text">
									<DayPanel
										day={openDay} to={selection.to} {kind} {data} {orgSlug} {userId} {orgDetail} {absenceTypes} {editor} {isSelf} {isAdmin} {canWork} {canAbsence} {mustRequest}
										closed={isClosedDay(openDay.key, closed)}
										finding={finding(openDay.key)}
										onkind={(k) => (kind = k)}
										onrange={setRange}
										onclose={close}
										onchanged={onAbsenceChanged}
									/>
								</div>
							{/key}
						{/if}
					{/each}
				</div>
			{/if}
		</section>

		<BalanceTrend {orgSlug} {userId} version={balanceVersion} />
	{/if}
</div>
