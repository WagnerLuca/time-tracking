/** Root layout: navigation, notifications, banners. */
export const de = {
	brandHome: 'Zeiterfassung – zur Startseite',
	me: 'Ich',
	team: 'Team',
	company: 'Firma',
	myCompany: 'Meine Firma',
	myHours: 'Meine Stunden laden',
	myRules: 'Meine Regeln',
	waiting: 'Wartet auf dich: ',
	requests: 'Anfragen',
	skipToContent: 'Zum Inhalt springen',
	settings: 'Einstellungen',
	signOut: 'Abmelden',
	menu: 'Menü',
	userMenu: 'Benutzermenü',
	language: 'Sprache',
	switchLanguage: 'Sprache wechseln',
	timerRunning: 'Timer läuft seit {elapsed} – zum Timer',
	org: {
		switch: 'Organisation wechseln',
		manage: 'Organisationen verwalten',
		create: 'Organisation erstellen oder beitreten'
	},
	notifications: {
		failureTitle: 'Timer automatisch gestoppt',
		failureStarted: 'Gestartet {date} – Endzeit korrigieren',
		failureCorrect: 'Endzeit korrigieren',
		reminderTitle: 'Timer läuft noch',
		reminderText: 'Dein Timer läuft noch und wird zum Ende des Geschäftstags automatisch gestoppt. Jetzt stoppen?',
		settingsTitle: 'Einstellungen der Organisation geändert',
		settingsText: 'Die Regeln von „{name}“ wurden geändert.',
		settingsBy: '{name} hat Regeln geändert',
		settingsMore: { one: 'und 1 weitere Änderung', other: 'und {count} weitere Änderungen' },
		coreHoursTitle: 'Kernarbeitszeit nicht eingehalten',
		coreHoursOwn: 'Deine erfassten Zeiten am {date} decken die Kernarbeitszeit nicht ab.',
		coreHoursOther: '{name} hat am {date} die Kernarbeitszeit nicht eingehalten.',
		coreHoursLate: '(nachträglich geprüft)',
		vacationExpiryTitle: 'Resturlaub verfällt',
		vacationExpiryText: 'Du hast noch {left} Urlaubstage. {lapsing} davon verfallen nach dem {date}, wenn du sie nicht nimmst.',
	},
	twoFactor: {
		title: 'Zwei-Faktor-Authentifizierung erforderlich',
		text: 'Diese Organisation verlangt Zwei-Faktor-Authentifizierung. Zum Fortfahren 2FA in den Kontoeinstellungen einrichten.',
		goToSettings: 'Zu den Einstellungen'
	},
	failure: {
		title: {
			one: '1 Timer wurde nicht gestoppt',
			other: '{count} Timer wurden nicht gestoppt'
		},
	}
};
