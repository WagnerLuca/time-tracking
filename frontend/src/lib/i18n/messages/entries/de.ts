/** Strings for time entry rows, the inline editor and edit requests. `en` is typed against `de`. */
export const de = {
	newLabel: 'Neuer Eintrag',
	from: 'Von',
	to: 'Bis',
	pauseLabel: 'Pause',
	nextDay: 'endet am Folgetag',
	asksHint: 'Ein Admin muss das genehmigen.',
	endMissing: 'Das Ende fehlt. Bis dahin zählt der Eintrag nicht.',
	pauseOf: '{minutes} min Pause',
	another: 'Weiterer Eintrag',
	note: 'Notiz',
	pauseMinutes: 'Pause (min)',
	endAfterStart: 'Das Ende muss nach dem Beginn liegen.',
	running: 'Läuft',
	source: {
		terminal: 'Terminal',
		terminalNamed: 'Terminal {name}',
		terminalRoute: 'Gestartet an {start}, gestoppt an {stop}',
		manual: 'Nachgetragen',
		import: 'Importiert',
		admin: 'Vom Admin erfasst'
	},
	editEntry: 'Zeiteintrag bearbeiten',
	deleteEntry: 'Zeiteintrag löschen',
	deleteTitle: 'Zeiteintrag löschen?',
	deleteMessage: 'Der Zeiteintrag wird endgültig entfernt.',
	saved: 'Zeiteintrag gespeichert.',
	deleted: 'Zeiteintrag gelöscht.',
	saveFailed: 'Zeiteintrag konnte nicht gespeichert werden.',
	deleteFailed: 'Zeiteintrag konnte nicht gelöscht werden.',
	pauseAuto: 'automatisch',
	pauseAutoHint: 'Leer lassen: die Pausenregeln der Organisation gelten.',
	manual: {
		created: 'Zeiteintrag nachgetragen.',
		requested: 'Antrag gesendet. Der Eintrag erscheint, sobald ein Admin ihn genehmigt.',
		failed: 'Der Eintrag konnte nicht nachgetragen werden.',
		endRequired: 'Bitte ein Ende angeben.',
		overlap: 'Der Eintrag überschneidet sich mit einem vorhandenen Eintrag.'
	},
	warnings: {
		dailyMax: 'Arbeitszeitgesetz: An diesem Tag wurde mehr als 10 Stunden gearbeitet.',
		restPeriod: 'Arbeitszeitgesetz: Vor diesem Eintrag lagen weniger als 11 Stunden Ruhezeit.'
	},
	history: {
		title: 'Verlauf',
		loading: 'Verlauf wird geladen…',
		empty: 'Noch keine Änderungen aufgezeichnet.',
		failed: 'Der Verlauf konnte nicht geladen werden.',
		system: 'System',
		kind: {
			Created: 'Erstellt',
			Updated: 'Geändert',
			Deleted: 'Gelöscht',
			ApprovedRequest: 'Per Antrag übernommen'
		},
		field: {
			StartTime: 'Beginn',
			EndTime: 'Ende',
			PauseDurationMinutes: 'Pause',
			Description: 'Notiz',
			OrganizationId: 'Organisation',
			IsFailure: 'Korrektur nötig'
		},
		empty_value: 'leer',
		minutes: '{value} min'
	},
	request: {
		message: 'Nachricht an den Admin (optional)',
		submit: 'Antrag absenden',
		submitted: 'Antrag gesendet. Ein Admin prüft ihn.',
	}
};
