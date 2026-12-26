import type { de } from './de';

export const en: typeof de = {
	clock: {
		label: 'Today',
		start: 'Clock in',
		stop: 'Clock out',
		since: 'Since {time}.',
		finish: 'Done around {time}.',
		reached: 'Daily target reached.',
		worked: 'Worked today',
		notYet: 'Not started yet today',
		off: 'Today: {what}',
		elsewhere: 'Currently running for {org}.',
		forOrg: 'For {org}',
		note: 'Note',
		noteIs: 'Note: {note}',
		week: 'This week {worked} of {target}'
	},
	team: { title: 'My team', all: 'Go to team' },
	need: {
		label: 'Waiting for you',
		missingEnd: 'The end is missing on {day}.',
		missingEndHint: '{date}, started at {time}. When did you finish?',
		endLabel: 'End',
		fix: 'Complete',
		wantsOff: '{name} would like time off: {range}',
		asks: '{name} asks: {type}',
		alsoAway: { one: 'Also away then: {names}.', other: 'Also away then: {names}.' },
		nobodyAway: 'Nobody else is away then.',
		approve: 'Approve',
		accepted: 'Approved: {type}',
		declined: 'Declined: {type}',
		monthOpen: '{month} is still open.',
		monthIssues: { one: 'One thing is still unclear.', other: '{count} things are still unclear.' },
		monthReady: 'Everything is complete, the month can be closed.',
		more: { one: '1 more thing', other: '{count} more things' }
	},
	noSchedule: {
		title: 'How much do you work per week?',
		text: 'With your weekly hours you get a finishing time and a balance.',
		action: 'Enter hours'
	},
	noOrg: {
		title: 'No company yet',
		text: 'Calendar, vacation and balance belong to a company. You can create one or join one.',
		select: 'Which company are you working for right now?',
		create: 'Create company',
		join: 'Join'
	}
};
