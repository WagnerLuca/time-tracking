import type { de } from './de';

export const en: typeof de = {
	brandHome: 'Time Tracking – home',
	me: 'Me',
	team: 'Team',
	company: 'Company',
	myCompany: 'My company',
	myHours: 'Download my hours',
	myRules: 'My rules',
	waiting: 'Waiting for you: ',
	requests: 'Requests',
	skipToContent: 'Skip to content',
	settings: 'Settings',
	signOut: 'Sign out',
	menu: 'Menu',
	userMenu: 'User menu',
	language: 'Language',
	switchLanguage: 'Switch language',
	timerRunning: 'Timer running for {elapsed} – open timer',
	org: {
		switch: 'Switch organization',
		manage: 'Manage organizations',
		create: 'Create or join an organization'
	},
	notifications: {
		failureTitle: 'Timer stopped automatically',
		failureStarted: 'Started {date} – correct its end time',
		failureCorrect: 'Correct its end time',
		reminderTitle: 'Timer still running',
		reminderText: 'Your timer is still running and will be stopped automatically at the end of the business day. Stop it now?',
		settingsTitle: 'Organization settings changed',
		settingsText: 'The rules of “{name}” were changed.',
		settingsBy: '{name} changed rules',
		settingsMore: { one: 'and 1 more change', other: 'and {count} more changes' },
		coreHoursTitle: 'Core working hours missed',
		coreHoursOwn: 'Your tracked time on {date} does not cover the core working hours.',
		coreHoursOther: '{name} did not keep the core working hours on {date}.',
		coreHoursLate: '(checked late)',
		vacationExpiryTitle: 'Vacation days will lapse',
		vacationExpiryText: 'You have {left} vacation days left. {lapsing} of them lapse after {date} unless you take them.',
	},
	twoFactor: {
		title: 'Two-factor authentication required',
		text: 'This organization requires two-factor authentication. Set up 2FA in your account settings to continue.',
		goToSettings: 'Go to settings'
	},
	failure: {
		title: {
			one: '1 timer was not stopped',
			other: '{count} timers were not stopped'
		},
	}
};
