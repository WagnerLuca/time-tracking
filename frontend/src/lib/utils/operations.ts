import type { EndpointResponseTimes, ResponseTimeFigures, UsageDayResponse } from '$lib/api';
import { formatNumber } from './formatters';

export const RESPONSE_PERIODS = [1, 7, 30, 90] as const;
export const USAGE_PERIODS = [7, 30, 90] as const;

/** "8 ms", "240 ms", "1,3 s"; an en dash without requests. */
export function formatMs(ms: number | null | undefined): string {
	if (ms == null) return '–';
	if (ms < 1000) return `${formatNumber(ms, { maximumFractionDigits: ms < 10 ? 1 : 0 })} ms`;
	return `${formatNumber(ms / 1000, { maximumFractionDigits: 1 })} s`;
}

/** Share of requests the server failed (5xx), 0..1; null without requests. 4xx are the caller's and shown separately. */
export function serverErrorRate(f: ResponseTimeFigures | null | undefined): number | null {
	return f?.requests ? (f.serverErrors ?? 0) / f.requests : null;
}

/** Percentages where a single failure must not round to "0 %". */
export function formatRate(rate: number | null): string {
	if (rate == null) return '–';
	const small = rate > 0 && rate < 0.0001;
	return (small ? '< ' : '') + formatNumber(small ? 0.0001 : rate, { style: 'percent', maximumFractionDigits: 2 });
}

export type EndpointSort = 'p95' | 'requests' | 'serverErrors' | 'sqlPerRequest';

/** The endpoints matching the search ("GET members"), highest value of the chosen column first. */
export function sortEndpoints(endpoints: EndpointResponseTimes[], sort: EndpointSort, search = ''): EndpointResponseTimes[] {
	const words = search.toLowerCase().split(/\s+/).filter(Boolean);
	return endpoints
		.filter((e) => words.every((w) => `${e.method} ${e.route}`.toLowerCase().includes(w)))
		.sort((a, b) => (b[sort] ?? 0) - (a[sort] ?? 0) || (b.requests ?? 0) - (a.requests ?? 0));
}

/** Average active members over the days that are shown; null when there is none. */
export function averageActive(days: UsageDayResponse[]): number | null {
	const shown = days.flatMap((d) => (d.activeMembers == null ? [] : [d.activeMembers]));
	return shown.length ? shown.reduce((a, b) => a + b, 0) / shown.length : null;
}
