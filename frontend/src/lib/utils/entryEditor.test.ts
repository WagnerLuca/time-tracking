import { beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '$lib/i18n';
import { toast } from '$lib/stores/toast.svelte';
import { createEntryEditor } from './entryEditor.svelte';
import { RequestType, type OrganizationDetailResponse, type TimeEntryResponse } from '$lib/api';

/** The one entry form (own entries / admin corrections; editing / asking) against a mocked API client. */
const api = vi.hoisted(() => ({
	timeTrackingApi: { apiV1TimeTrackingIdPut: vi.fn(), apiV1TimeTrackingIdDelete: vi.fn(), apiV1TimeTrackingManualPost: vi.fn() },
	memberEntriesApi: {
		apiV1OrganizationsSlugMembersMemberIdEntriesEntryIdPut: vi.fn(),
		apiV1OrganizationsSlugMembersMemberIdEntriesEntryIdDelete: vi.fn(),
		apiV1OrganizationsSlugMembersMemberIdEntriesPost: vi.fn()
	},
	requestsApi: { apiV1OrganizationsSlugRequestsPost: vi.fn() }
}));
vi.mock('$lib/apiClient', () => api);
const confirm = vi.hoisted(() => ({ confirmDialog: vi.fn() }));
vi.mock('$lib/stores/confirm.svelte', () => confirm);

const ENTRY: TimeEntryResponse = { id: 3, startTime: '2026-10-14T07:00:00Z', endTime: '2026-10-14T15:00:00Z', pauseDurationMinutes: 30, description: 'Code' };
const httpError = (status: number, data: object = {}) => Object.assign(new Error(`HTTP ${status}`), { response: { status, data } });

function editor(mode: { memberId?: number; times?: string; pause?: string } = {}) {
	const onChanged = vi.fn(async () => {});
	const e = createEntryEditor({
		getOrgDetail: () => ({ editPastEntriesMode: mode.times ?? 'Allowed', editPauseMode: mode.pause ?? 'Allowed' }) as OrganizationDetailResponse,
		getOrgSlug: () => 'acme',
		getOrgId: () => 1,
		getMemberId: () => mode.memberId ?? null,
		onChanged
	});
	return { e, onChanged };
}

const put = api.timeTrackingApi.apiV1TimeTrackingIdPut;
const manual = api.timeTrackingApi.apiV1TimeTrackingManualPost;
const request = api.requestsApi.apiV1OrganizationsSlugRequestsPost;
const lastToast = () => toast.items.at(-1);

beforeEach(() => {
	vi.resetAllMocks();
	for (const i of toast.items) toast.dismiss(i.id);
});

describe('entry editor', () => {
	it('follows the rules: change, ask or neither', () => {
		const modes = (o: Parameters<typeof editor>[0]) => {
			const { e } = editor(o);
			return [e.timesMode, e.pauseMode];
		};
		expect(modes({})).toEqual(['edit', 'edit']);
		expect(modes({ times: 'RequiresApproval', pause: 'RequiresApproval' })).toEqual(['request', 'request']);
		// The server takes a pause directly only from someone who may edit entries
		expect(modes({ times: 'RequiresApproval', pause: 'Allowed' })).toEqual(['request', 'none']);
		expect(modes({ times: 'Disabled', pause: 'Disabled' })).toEqual(['none', 'none']);
		expect(modes({ memberId: 9, times: 'Disabled', pause: 'Disabled' })).toEqual(['edit', 'edit']);
	});

	it('sends only what was changed, and nothing when nothing was', async () => {
		put.mockResolvedValue({ data: { ...ENTRY, warnings: ['restPeriod'] } });
		const { e, onChanged } = editor();
		e.startEdit(ENTRY);
		expect([e.entryId, e.open, e.start, e.end, e.pause, e.description]).toEqual([3, true, '2026-10-14T09:00', '2026-10-14T17:00', 30, 'Code']);
		e.description = '  '; // clears the note
		e.end = '2026-10-14T16:00';
		await e.save();
		expect(put).toHaveBeenCalledExactlyOnceWith(3, { startTime: undefined, endTime: '2026-10-14T14:00:00.000Z', description: '' });
		expect([e.open, e.saving, onChanged.mock.calls.length]).toEqual([false, false, 1]);
		expect(toast.items.map((i) => i.message)).toEqual([t('entries.saved'), t('entries.warnings.restPeriod')]);

		e.startEdit(ENTRY);
		e.pause = -5;
		await e.save();
		expect(put).toHaveBeenLastCalledWith(3, { pauseDurationMinutes: 0 });

		e.startEdit(ENTRY);
		await e.save();
		expect(put).toHaveBeenCalledTimes(2);
	});

	it('asks for the end of an auto-stopped timer', async () => {
		const { e } = editor();
		e.startEdit({ ...ENTRY, isFailure: true });
		expect(e.end).toBe('');
		await e.save();
		expect([e.error, e.open]).toEqual([t('entries.manual.endRequired'), true]);
		expect(put).not.toHaveBeenCalled();
	});

	it("corrects a member's entry through the admin endpoint and keeps the form open on errors", async () => {
		const memberPut = api.memberEntriesApi.apiV1OrganizationsSlugMembersMemberIdEntriesEntryIdPut;
		memberPut.mockResolvedValueOnce({ data: ENTRY }).mockRejectedValueOnce(httpError(400, { code: 'entry.tooLong' }));
		const { e, onChanged } = editor({ memberId: 9 });
		for (const pause of [45, 50]) {
			e.startEdit(ENTRY);
			e.pause = pause;
			await e.save();
		}
		expect(memberPut).toHaveBeenNthCalledWith(1, 'acme', 9, 3, { pauseDurationMinutes: 45 });
		expect([e.entryId, e.error !== '', onChanged.mock.calls.length]).toEqual([3, true, 1]);
		e.cancel();
		expect([e.open, e.error]).toEqual([false, '']);
	});

	it('turns the same form into requests where the rules ask for approval', async () => {
		request.mockResolvedValueOnce({}).mockResolvedValueOnce({}).mockRejectedValueOnce(httpError(500));
		const { e } = editor({ times: 'RequiresApproval', pause: 'RequiresApproval' });
		expect(e.asks).toBe(true);
		e.startEdit(ENTRY);
		e.end = '2026-10-14T18:00';
		e.pause = 45;
		e.message = 'Vergessen';
		await e.save();
		expect(put).not.toHaveBeenCalled();
		expect(request.mock.calls).toEqual([
			['acme', { type: RequestType.NUMBER_1, relatedEntityId: 3, message: 'Vergessen', requestData: JSON.stringify({ startTime: ENTRY.startTime, endTime: '2026-10-14T16:00:00.000Z' }) }],
			['acme', { type: RequestType.NUMBER_2, relatedEntityId: 3, message: 'Vergessen', requestData: '45' }]
		]);
		expect([e.open, lastToast()?.message]).toEqual([false, t('entries.request.submitted')]);

		e.startEdit(ENTRY);
		e.pause = 0;
		await e.save();
		expect([e.entryId, e.error !== '']).toEqual([3, true]);
	});

	it('deletes only after confirmation, own or member entry', async () => {
		const { e, onChanged } = editor();
		confirm.confirmDialog.mockResolvedValueOnce(false);
		await e.remove(3);
		expect(api.timeTrackingApi.apiV1TimeTrackingIdDelete).not.toHaveBeenCalled();

		confirm.confirmDialog.mockResolvedValue(true);
		e.startEdit(ENTRY);
		await e.remove(3);
		expect(api.timeTrackingApi.apiV1TimeTrackingIdDelete).toHaveBeenCalledWith(3);
		expect([e.open, onChanged.mock.calls.length, lastToast()?.message]).toEqual([false, 1, t('entries.deleted')]);

		const member = editor({ memberId: 9 });
		const memberDelete = api.memberEntriesApi.apiV1OrganizationsSlugMembersMemberIdEntriesEntryIdDelete;
		memberDelete.mockRejectedValueOnce(httpError(500));
		await member.e.remove(3);
		expect(memberDelete).toHaveBeenCalledWith('acme', 9, 3);
		expect([member.onChanged.mock.calls.length, lastToast()?.kind]).toEqual([0, 'error']);
	});

	it('adds a forgotten entry: directly, as a request, or for a member', async () => {
		manual
			.mockResolvedValueOnce({ data: { entry: ENTRY } })
			.mockResolvedValueOnce({ data: { request: { id: 1 } } })
			.mockRejectedValueOnce(httpError(409))
			.mockRejectedValueOnce(httpError(403, { code: 'test.unknown', detail: 'Disabled here' }));
		const { e, onChanged } = editor({ pause: 'Disabled' });
		e.startEdit(ENTRY);
		e.startCreate('2026-10-13');
		expect([e.entryId, e.creatingDay, e.start, e.end, e.pause]).toEqual([null, '2026-10-13', '2026-10-13T09:00', '2026-10-13T17:00', null]);
		e.description = 'Nachtrag';
		e.pause = 15; // not editable here: not sent
		await e.save();
		expect(manual).toHaveBeenLastCalledWith({ startTime: '2026-10-13T07:00:00.000Z', endTime: '2026-10-13T15:00:00.000Z', description: 'Nachtrag', organizationId: 1 });
		expect([e.creatingDay, onChanged.mock.calls.length, lastToast()?.message]).toEqual([null, 1, t('entries.manual.created')]);

		e.startCreate('2026-10-13');
		await e.save();
		expect(lastToast()?.message).toBe(t('entries.manual.requested'));

		e.startCreate('2026-10-13');
		await e.save();
		expect(e.error).toBe(t('entries.manual.overlap'));
		await e.save();
		expect([e.error, e.creatingDay, e.saving]).toEqual(['Disabled here', '2026-10-13', false]);

		const memberPost = api.memberEntriesApi.apiV1OrganizationsSlugMembersMemberIdEntriesPost;
		memberPost.mockResolvedValue({ data: ENTRY });
		const member = editor({ memberId: 9 }).e;
		member.startCreate('2026-10-13');
		member.pause = 20;
		await member.save();
		expect(memberPost).toHaveBeenCalledWith('acme', 9, expect.objectContaining({ pauseDurationMinutes: 20, description: null }));
	});
});
