import type { de } from './de';

export const en: typeof de = {
	newLabel: 'New entry',
	from: 'From',
	to: 'To',
	pauseLabel: 'Break',
	nextDay: 'ends the next day',
	asksHint: 'An admin has to approve this.',
	endMissing: 'The end is missing. The entry does not count until then.',
	pauseOf: '{minutes} min break',
	another: 'Another entry',
	note: 'Note',
	pauseMinutes: 'Pause (min)',
	endAfterStart: 'End must be after start.',
	running: 'Running',
	source: {
		terminal: 'Terminal',
		terminalNamed: 'Terminal {name}',
		terminalRoute: 'Started at {start}, stopped at {stop}',
		manual: 'Added by hand',
		import: 'Imported',
		admin: 'Entered by an admin'
	},
	editEntry: 'Edit time entry',
	deleteEntry: 'Delete time entry',
	deleteTitle: 'Delete time entry?',
	deleteMessage: 'The time entry is removed permanently.',
	saved: 'Time entry saved.',
	deleted: 'Time entry deleted.',
	saveFailed: 'Could not save the time entry.',
	deleteFailed: 'Could not delete the time entry.',
	pauseAuto: 'automatic',
	pauseAutoHint: "Leave empty: the organization's pause rules apply.",
	manual: {
		created: 'Time entry added.',
		requested: 'Request sent. The entry appears once an admin approves it.',
		failed: 'The entry could not be added.',
		endRequired: 'Please enter an end time.',
		overlap: 'The entry overlaps an existing entry.'
	},
	warnings: {
		dailyMax: 'Working Time Act: more than 10 hours were worked on this day.',
		restPeriod: 'Working Time Act: less than 11 hours of rest before this entry.'
	},
	history: {
		title: 'History',
		loading: 'Loading history…',
		empty: 'No changes recorded yet.',
		failed: 'Could not load the history.',
		system: 'System',
		kind: {
			Created: 'Created',
			Updated: 'Changed',
			Deleted: 'Deleted',
			ApprovedRequest: 'Applied from a request'
		},
		field: {
			StartTime: 'Start',
			EndTime: 'End',
			PauseDurationMinutes: 'Pause',
			Description: 'Note',
			OrganizationId: 'Organization',
			IsFailure: 'Needs correction'
		},
		empty_value: 'empty',
		minutes: '{value} min'
	},
	request: {
		message: 'Message for the admin (optional)',
		submit: 'Submit request',
		submitted: 'Request submitted. An admin will review it.',
	}
};
