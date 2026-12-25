/** The "Firma" page: every setting as a line that says its value (also used on a person's page). */
export const de = {
	each: 'Einzeln festlegen',
	parts: { team: 'Team', work: 'Arbeitszeit', off: 'Urlaub und freie Tage', admin: 'Verwaltung', company: 'Firma' },
	mode: { self: 'selbst', ask: 'mit Genehmigung', never: 'gar nicht' },
	membersDo: 'Mitglieder {mode}',
	people: { title: 'Personen' },
	groups: { title: 'Gruppen', value: 'Leitung und eigene Regeln' },
	times: { title: 'Zeiten ändern', groups: 'Was in einzelnen Gruppen gilt' },
	vacation: { title: 'Urlaub', until: 'Rest verfällt nach dem {date}', yearEnd: 'Rest verfällt am Jahresende', keeps: 'Rest verfällt nicht', more: 'Resturlaub und eigene Arten' },
	pauses: { title: 'Pausen', auto: 'werden automatisch abgezogen', own: 'trägt jeder selbst ein', toggle: 'Automatisch abziehen', rule: 'Ab {hours} Stunden {minutes} Minuten', more: 'Grenzen ändern' },
	core: { title: 'Kernzeit', value: '{from} bis {to}', none: 'keine', toggle: 'Es gibt eine Kernzeit', more: 'Toleranz und frühere Tage' },
	daysOff: { title: 'Freie Tage', value: 'Feiertage {region}', none: 'keine gesetzlichen Feiertage', region: 'Feiertage', more: 'Freie Tage und Betriebsurlaub' },
	visibility: {
		title: 'Sichtbarkeit',
		label: 'Kollegen sehen',
		is: { names: 'Kollegen sehen nur Namen', presence: 'Kollegen sehen, wer gerade da ist', absences: 'Kollegen sehen, wer da ist und wer frei hat', custom: 'einzeln festgelegt' },
		options: { names: 'nur Namen', presence: 'wer gerade da ist', absences: 'wer da ist und wer frei hat', custom: 'einzeln festgelegt' },
		admins: 'Admins sehen erfasste Zeiten',
		replaceTitle: 'Einzelne Festlegungen ersetzen?',
		replaceText: 'Die Sichtbarkeit wurde Punkt für Punkt eingestellt. Diese Auswahl geht verloren.',
		replace: 'Ersetzen'
	},
	terminals: { title: 'Terminals', value: { one: '1 Terminal', other: '{count} Terminals' }, none: 'keine' },
	signIn: { title: 'Anmeldung', one: 'mit Passwort', two: 'mit zweitem Faktor', toggle: 'Zweiter Faktor ist Pflicht', more: 'Wer beitreten darf' },
	export: { title: 'Daten', value: 'laden und übernehmen' },
	usage: { title: 'Nutzung', value: 'wie oft die App benutzt wird' },
	general: { title: 'Name und Zeitzone', value: '{name}, der Tag endet um {time}' },
	mine: {
		title: 'Für mich',
		schedule: 'Wochenstunden',
		noSchedule: 'noch nicht eingetragen',
		vacation: 'Urlaub im Jahr',
		vacationValue: 'noch {left} von {total} Tagen',
		noVacation: 'nicht festgelegt',
		absences: 'Abwesenheiten',
		absencesValue: 'alle auf einen Blick',
		rules: 'Was für dich gilt',
		adminsSee: 'Admins sehen deine Zeiten',
		adminsDont: 'Admins sehen deine Zeiten nicht',
		allRules: 'Alle Regeln der Firma'
	},
	person: { reports: 'als PDF laden', missing: 'fehlt', cards: 'fürs Terminal', permissions: 'Rechte und Sichtbarkeit' }
};
