import { timeTrackingApi, requestsApi, memberEntriesApi } from '$lib/apiClient';
import type { TimeEntryResponse, UpdateTimeEntryRequest, OrganizationDetailResponse, EffectivePermissionsResponse } from '$lib/api';
import { RequestType } from '$lib/api';
import { toLocalDateTimeInput } from '$lib/utils/dateHelpers';
import { extractErrorMessage, getErrorCode, getErrorStatus } from '$lib/utils/errorHandler';
import { canEditEntries, canEditPause, canRequestEditEntries, canRequestEditPause } from '$lib/utils/orgRules';
import { defaultEntryTimes, newEntryPayload, warningMessages } from '$lib/utils/entryPayloads';
import { confirmDialog } from '$lib/stores/confirm.svelte';
import { toast } from '$lib/stores/toast.svelte';
import { t } from '$lib/i18n';

/** Working Time Act warnings of a saved entry, as toasts that stay a little longer. */
export function toastEntryWarnings(entry: TimeEntryResponse | null | undefined) {
	warningMessages(entry?.warnings).forEach((w) => toast.show('warning', w, 10_000));
}

/** How a part of an entry may be changed: at once, by asking for it, or not at all. */
export type FieldMode = 'edit' | 'request' | 'none';

/**
 * One entry form at a time: a changed entry, or a new one for a day. Whether saving changes the entry or asks for the
 * change follows from the organization's rules, so the person fills in the same form either way.
 *
 * Two kinds of caller: a person's own entries (default), or — with `getMemberId` — an org/group admin correcting another
 * member's entries through the admin endpoints (everything editable there).
 */
export function createEntryEditor(options: {
	getOrgDetail: () => OrganizationDetailResponse | null;
	/** The caller's effective permissions (group overrides applied); win over the org defaults. */
	getPermissions?: () => EffectivePermissionsResponse | null;
	getOrgSlug: () => string | null | undefined;
	/** The organization new entries are added to (own entries). */
	getOrgId?: () => number | null | undefined;
	/** Admin corrections: the member whose entries are edited; null/absent = own entries. */
	getMemberId?: () => number | null | undefined;
	/** After an entry was saved, deleted or requested. */
	onChanged: () => Promise<void>;
}) {
	const memberId = () => options.getMemberId?.() ?? null;
	const rules = () => [options.getPermissions?.(), options.getOrgDetail()] as const;

	const timesMode = (): FieldMode => {
		// Personal entries (no organization) follow no rules
		if (memberId() != null || !options.getOrgSlug()) return 'edit';
		return canEditEntries(...rules()) ? 'edit' : canRequestEditEntries(...rules()) ? 'request' : 'none';
	};
	const pauseMode = (): FieldMode => {
		if (memberId() != null || !options.getOrgSlug()) return 'edit';
		// The server only takes a pause directly from someone who may edit entries
		if (canEditPause(...rules())) return timesMode() === 'edit' ? 'edit' : 'none';
		return canRequestEditPause(...rules()) ? 'request' : 'none';
	};

	/** The entry being changed; null with `creatingDay` set = a new one. */
	let entry = $state<TimeEntryResponse | null>(null);
	let creatingDay = $state<string | null>(null);
	let start = $state('');
	let end = $state('');
	let description = $state('');
	/** null = empty field: the organization's pause rules decide (new entries). */
	let pause = $state<number | null>(null);
	let message = $state('');
	let error = $state('');
	let saving = $state(false);
	let before = { start: '', end: '', description: '', pause: 0 };

	function startEdit(e: TimeEntryResponse) {
		creatingDay = null;
		entry = e;
		before = {
			start: toLocalDateTimeInput(e.startTime!),
			// An auto-stopped timer's end is not the real one: ask for it
			end: e.endTime && !e.isFailure ? toLocalDateTimeInput(e.endTime) : '',
			description: e.description ?? '',
			pause: e.pauseDurationMinutes ?? 0
		};
		({ start, end, description, pause } = before);
		message = '';
		error = '';
	}

	/** Opens the form for a new entry on `day` ('YYYY-MM-DD'), prefilled 09:00–17:00 unless other times are given. */
	function startCreate(day: string, times = defaultEntryTimes(day)) {
		entry = null;
		creatingDay = day;
		start = times.start;
		end = times.end;
		description = '';
		pause = null;
		message = '';
		error = '';
	}

	function cancel() {
		entry = null;
		creatingDay = null;
		error = '';
	}

	async function save() {
		if (!end) {
			error = t('entries.manual.endRequired');
			return;
		}
		error = '';
		saving = true;
		try {
			await (entry ? saveChanges(entry) : saveNew());
		} catch (err) {
			// The manual-entry endpoint's 409 (overlap) carries no code
			error = !entry && getErrorStatus(err) === 409 && !getErrorCode(err)
				? t('entries.manual.overlap')
				: extractErrorMessage(err, t(entry ? 'entries.saveFailed' : 'entries.manual.failed'));
			saving = false;
			return;
		}
		// The form stays until the saved entry is there; another day may have been opened meanwhile
		const [changed, created] = [entry, creatingDay];
		await reload(() => entry === changed && creatingDay === created && cancel());
	}

	/** Busy until the changed entries are there: a form opened before would show the old ones. */
	async function reload(done?: () => void) {
		saving = true;
		try {
			await options.onChanged();
		} finally {
			done?.();
			saving = false;
		}
	}

	/** Sends only what was changed, as an edit or as a request per the rules. */
	async function saveChanges(e: TimeEntryResponse) {
		const slug = options.getOrgSlug();
		const member = memberId();
		const startTime = start !== before.start ? new Date(start).toISOString() : undefined;
		const endTime = end !== before.end ? new Date(end).toISOString() : undefined;
		const note = description.trim() !== before.description.trim() ? description.trim() : undefined;
		const newPause = Math.max(0, Math.round(Number(pause)) || 0);
		const pauseChanged = pauseMode() !== 'none' && newPause !== before.pause;
		const entryChanged = timesMode() !== 'none' && (startTime ?? endTime ?? note) !== undefined;

		const edit: UpdateTimeEntryRequest = {
			...(timesMode() === 'edit' && entryChanged ? { startTime, endTime, description: note } : {}),
			...(pauseMode() === 'edit' && pauseChanged ? { pauseDurationMinutes: newPause } : {})
		};
		if (Object.keys(edit).length > 0) {
			const { data } = member != null && slug
				? await memberEntriesApi.apiV1OrganizationsSlugMembersMemberIdEntriesEntryIdPut(slug, member, e.id!, edit)
				: await timeTrackingApi.apiV1TimeTrackingIdPut(e.id!, edit);
			toast.success(t('entries.saved'));
			toastEntryWarnings(data);
		}

		const requests: { type: RequestType; requestData: string }[] = [];
		if (timesMode() === 'request' && entryChanged)
			requests.push({ type: RequestType.NUMBER_1, requestData: JSON.stringify({ startTime: startTime ?? e.startTime, endTime: endTime ?? e.endTime, description: note }) });
		if (pauseMode() === 'request' && pauseChanged) requests.push({ type: RequestType.NUMBER_2, requestData: String(newPause) });
		for (const r of requests)
			await requestsApi.apiV1OrganizationsSlugRequestsPost(slug!, { ...r, relatedEntityId: e.id, message: message.trim() || undefined });
		if (requests.length > 0) toast.success(t('entries.request.submitted'));
	}

	async function saveNew() {
		const form = { start, end, description, pause };
		const member = memberId();
		const slug = options.getOrgSlug();
		if (member != null && slug) {
			const { data } = await memberEntriesApi.apiV1OrganizationsSlugMembersMemberIdEntriesPost(slug, member, newEntryPayload(form, true));
			toast.success(t('entries.manual.created'));
			toastEntryWarnings(data);
			return;
		}
		const { data } = await timeTrackingApi.apiV1TimeTrackingManualPost({
			...newEntryPayload(form, pauseMode() === 'edit'),
			organizationId: options.getOrgId?.() ?? null
		});
		if (data.request) toast.info(t('entries.manual.requested'));
		else {
			toast.success(t('entries.manual.created'));
			toastEntryWarnings(data.entry);
		}
	}

	async function remove(id: number) {
		const confirmed = await confirmDialog({
			title: t('entries.deleteTitle'),
			message: t('entries.deleteMessage'),
			confirmLabel: t('common.delete'),
			danger: true
		});
		if (!confirmed) return;
		try {
			const member = memberId();
			const slug = options.getOrgSlug();
			if (member != null && slug) await memberEntriesApi.apiV1OrganizationsSlugMembersMemberIdEntriesEntryIdDelete(slug, member, id);
			else await timeTrackingApi.apiV1TimeTrackingIdDelete(id);
		} catch (err) {
			toast.error(err, t('entries.deleteFailed'));
			return;
		}
		saving = true;
		if (entry?.id === id) cancel();
		toast.success(t('entries.deleted'));
		await reload();
	}

	return {
		get entryId() { return entry?.id ?? null; },
		get creatingDay() { return creatingDay; },
		/** Something is open: a changed or a new entry. */
		get open() { return !!entry || !!creatingDay; },
		get start() { return start; },
		set start(v: string) { start = v; },
		get end() { return end; },
		set end(v: string) { end = v; },
		get description() { return description; },
		set description(v: string) { description = v; },
		get pause() { return pause; },
		set pause(v: number | null) { pause = v; },
		get message() { return message; },
		set message(v: string) { message = v; },
		get error() { return error; },
		get saving() { return saving; },
		get timesMode() { return timesMode(); },
		get pauseMode() { return pauseMode(); },
		/** Saving asks somebody instead of changing the entry. */
		get asks() { return timesMode() === 'request' || (!!entry && timesMode() === 'none' && pauseMode() === 'request'); },
		startEdit,
		startCreate,
		cancel,
		save,
		remove
	};
}

export type EntryEditor = ReturnType<typeof createEntryEditor>;
