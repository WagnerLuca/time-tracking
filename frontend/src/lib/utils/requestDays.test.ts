import { describe, expect, it } from 'vitest';
import { requestDays } from './requestDays';

describe('requestDays', () => {
	it('reads the days of absence and entry requests, nothing else', () => {
		expect(requestDays({ type: 'RequestAbsence', requestData: '{"dates":["2026-12-01","2026-12-02T00:00:00"]}' })).toEqual(['2026-12-01', '2026-12-02']);
		expect(requestDays({ type: 'EditPastEntry', requestData: '{"startTime":"2026-11-30T23:30:00Z"}' })).toEqual(['2026-12-01']); // Berlin
		expect(requestDays({ type: 'AddManualEntry', requestData: '{"StartTime":"2026-11-30T08:00:00Z"}' })).toEqual(['2026-11-30']);
		expect(requestDays({ type: 'EditPastEntry', requestData: '{"endTime":"2026-11-30T08:00:00Z"}' })).toEqual([]);
		expect(requestDays({ type: 'EditPause', requestData: '30' })).toEqual([]);
		expect(requestDays({ type: 'RequestAbsence', requestData: 'kaputt' })).toEqual([]);
		expect(requestDays({ type: 'RequestAbsence', requestData: null })).toEqual([]);
	});
});
