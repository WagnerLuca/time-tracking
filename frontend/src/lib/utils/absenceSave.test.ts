import { beforeEach, describe, expect, it, vi } from 'vitest';
import { saveAbsence, type AbsenceForm } from './absenceSave';

const api = vi.hoisted(() => ({
	absenceDayApi: { apiV1OrganizationsSlugAbsencesAdminRangePost: vi.fn(), apiV1OrganizationsSlugAbsencesRangePost: vi.fn() },
	requestsApi: { apiV1OrganizationsSlugRequestsPost: vi.fn() }
}));
vi.mock('$lib/apiClient', () => api);
beforeEach(() => void vi.clearAllMocks());

const form: AbsenceForm = { from: '2026-10-30', to: '2026-11-02', type: 'c7', halfDay: false, note: ' Kurs ' };

describe('saveAbsence', () => {
	it('sends every day of the range as one request', async () => {
		expect(await saveAbsence('acme', form, { userId: 5, isAdmin: false, request: true })).toBe(4);
		const [slug, body] = api.requestsApi.apiV1OrganizationsSlugRequestsPost.mock.calls[0];
		expect([slug, body.type, body.message]).toEqual(['acme', 6, 'Kurs']);
		expect(JSON.parse(body.requestData)).toEqual({ dates: ['2026-10-30', '2026-10-31', '2026-11-01', '2026-11-02'], type: 2, customTypeId: 7, isHalfDay: false, note: 'Kurs' });
	});

	it('saves the range for oneself, or as an admin for the person', async () => {
		expect(await saveAbsence('acme', { ...form, to: '', type: '1', note: '' }, { userId: 5, isAdmin: false, request: false })).toBe(0);
		const range = { from: '2026-10-30', to: '2026-10-30', type: 1, customTypeId: undefined, isHalfDay: false, note: undefined };
		expect(api.absenceDayApi.apiV1OrganizationsSlugAbsencesRangePost).toHaveBeenCalledWith('acme', range);
		await saveAbsence('acme', { ...form, to: '', type: '1', note: '' }, { userId: 5, isAdmin: true, request: false });
		expect(api.absenceDayApi.apiV1OrganizationsSlugAbsencesAdminRangePost).toHaveBeenCalledWith('acme', { ...range, userId: 5 });
	});
});
