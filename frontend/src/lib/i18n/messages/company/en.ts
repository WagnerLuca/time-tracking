import type { de } from './de';

export const en: typeof de = {
	each: 'Set one by one',
	parts: { team: 'Team', work: 'Working time', off: 'Vacation and days off', admin: 'Administration', company: 'Company' },
	mode: { self: 'on their own', ask: 'with approval', never: 'not at all' },
	membersDo: 'Members {mode}',
	people: { title: 'People' },
	groups: { title: 'Groups', value: 'Leads and their own rules' },
	times: { title: 'Changing times', groups: 'What applies in single groups' },
	vacation: { title: 'Vacation', until: 'left-over days lapse after {date}', yearEnd: 'left-over days lapse at the end of the year', keeps: 'left-over days are kept', more: 'Left-over days and own types' },
	pauses: { title: 'Breaks', auto: 'are deducted automatically', own: 'are entered by everyone themselves', toggle: 'Deduct automatically', rule: 'From {hours} hours: {minutes} minutes', more: 'Change limits' },
	core: { title: 'Core hours', value: '{from} to {to}', none: 'none', toggle: 'There are core hours', more: 'Tolerance and earlier days' },
	daysOff: { title: 'Days off', value: 'Public holidays {region}', none: 'no public holidays', region: 'Public holidays', more: 'Days off and company leave' },
	visibility: {
		title: 'Visibility',
		label: 'Colleagues see',
		is: { names: 'Colleagues see names only', presence: 'Colleagues see who is here', absences: 'Colleagues see who is here and who is off', custom: 'set one by one' },
		options: { names: 'names only', presence: 'who is here', absences: 'who is here and who is off', custom: 'set one by one' },
		admins: 'Admins see tracked times',
		replaceTitle: 'Replace the single settings?',
		replaceText: 'Visibility was set item by item. That selection is lost.',
		replace: 'Replace'
	},
	terminals: { title: 'Terminals', value: { one: '1 terminal', other: '{count} terminals' }, none: 'none' },
	signIn: { title: 'Sign-in', one: 'with password', two: 'with second factor', toggle: 'Second factor is required', more: 'Who may join' },
	export: { title: 'Data', value: 'download and import' },
	usage: { title: 'Usage', value: 'how often the app is used' },
	general: { title: 'Name and time zone', value: '{name}, the day ends at {time}' },
	mine: {
		title: 'For me',
		schedule: 'Weekly hours',
		noSchedule: 'not entered yet',
		vacation: 'Vacation per year',
		vacationValue: '{left} of {total} days left',
		noVacation: 'not set',
		absences: 'Absences',
		absencesValue: 'all at a glance',
		rules: 'What applies to you',
		adminsSee: 'Admins see your times',
		adminsDont: 'Admins do not see your times',
		allRules: 'All rules of the company'
	},
	person: { reports: 'download as PDF', missing: 'missing', cards: 'for the terminal', permissions: 'Rights and visibility' }
};
