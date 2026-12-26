import type { de } from './de';

export const en: typeof de = {
	title: 'Response times',
	intro: 'The whole server, updated every minute. Only requests per endpoint are counted, not who made them.',
	notRecording: 'Measuring is switched off in the server configuration. No new figures are being added.',
	loadFailed: 'The response times could not be loaded.',
	empty: 'Nothing has been measured in this period yet. The first figures appear after about a minute.',
	period: {
		label: 'Period',
		day: '24 hours',
		days: { one: '{count} day', other: '{count} days' }
	},
	chart: {
		table: 'As a table',
		time: 'Time',
		hint: 'Use the arrow keys to read the single values.'
	},
	figures: {
		requests: 'Requests',
		clientErrors: '{count} of them answered with 4xx',
		errorRate: 'Server errors',
		errors: { one: '{count} request (5xx)', other: '{count} requests (5xx)' },
		p50: 'Typical response time',
		p50Hint: 'Half were faster (p50)',
		p95: 'Slow requests',
		p95Hint: '95% were faster (p95)'
	},
	times: 'Response time',
	noRequests: 'no requests',
	endpoints: {
		slowest: 'slowest: {name}, {time}',
		title: 'Endpoints',
		search: 'Search endpoints',
		sort: 'Sort by',
		name: 'Endpoint',
		requests: 'Requests',
		errors: '5xx',
		p50: 'p50',
		p95: 'p95',
		max: 'Max.',
		sql: 'SQL per request',
		sorts: { p95: 'Slowest', requests: 'Most requests', serverErrors: 'Most server errors', sqlPerRequest: 'Most SQL commands' },
		unknown: 'Unknown addresses',
		only: 'Only {name}',
		all: 'Show all endpoints',
		noMatch: 'No endpoint matches the search.',
		hint: 'Click an endpoint to show only that one in the charts above.'
	},
	usage: {
		title: 'Usage',
		intro: 'How your organization uses the app, up to and including yesterday. Only counts, never who did what.',
		ownerOnly: 'Only the owner of the organization can see its usage.',
		loadFailed: 'The usage could not be loaded.',
		withheld: 'This page shows figures from {min} members on. With fewer, they could reveal who is behind them.',
		privacy: 'Days with fewer than {min} people are hidden and also left out of the time entry totals.',
		since: 'Active members and exports have been counted since {date}.',
		notYet: 'Active members and exports appear once the first day is over.',
		active: 'Active members',
		activeAverage: 'Active members per day',
		activeHint: 'Average of the days shown, out of {count}',
		exports: 'Exports',
		exportsHint: 'CSV and PDF downloads',
		requests: 'Requests made',
		push: 'With push notifications',
		pushHint: 'Members with at least one device',
		tooFew: 'fewer than {min}, hidden',
		tooFewShort: 'under {min}',
		notRecorded: 'not recorded',
		entries: 'Time entries',
		sources: 'How times were recorded',
		source: { app: 'Timer in the app', terminal: 'Terminal', manual: 'Added by hand', import: 'CSV import', admin: 'Entered by admins' },
		noEntries: 'No time entries that may be shown.',
		terminal: 'Terminal scans',
		scans: { accepted: 'Booked', repeated: 'Scanned twice', refused: 'Refused' }
	}
};
