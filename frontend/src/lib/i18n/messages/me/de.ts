/** The start page "Ich": clock, the one open task, cards for a missing organization or schedule. */
export const de = {
	clock: {
		label: 'Heute',
		start: 'Einstempeln',
		stop: 'Ausstempeln',
		since: 'Seit {time}.',
		finish: 'Fertig gegen {time}.',
		reached: 'Tagessoll erreicht.',
		worked: 'Heute gearbeitet',
		notYet: 'Heute noch nicht angefangen',
		off: 'Heute: {what}',
		elsewhere: 'Läuft gerade für {org}.',
		forOrg: 'Für {org}',
		note: 'Notiz',
		noteIs: 'Notiz: {note}',
		week: 'Diese Woche {worked} von {target}'
	},
	team: { title: 'Mein Team', all: 'Zum Team' },
	need: {
		label: 'Wartet auf dich',
		missingEnd: 'Am {day} fehlt das Ende.',
		missingEndHint: '{date}, angefangen um {time}. Wann war Schluss?',
		endLabel: 'Ende',
		fix: 'Ergänzen',
		wantsOff: '{name} möchte frei: {range}',
		asks: '{name} fragt an: {type}',
		alsoAway: { one: 'Dann auch weg: {names}.', other: 'Dann auch weg: {names}.' },
		nobodyAway: 'Sonst ist dann niemand weg.',
		approve: 'Genehmigen',
		accepted: 'Genehmigt: {type}',
		declined: 'Abgelehnt: {type}',
		monthOpen: 'Der {month} ist noch offen.',
		monthIssues: { one: 'Eine Sache ist noch unklar.', other: '{count} Sachen sind noch unklar.' },
		monthReady: 'Alles vollständig, der Monat kann abgeschlossen werden.',
		more: { one: 'Noch 1 weitere Sache', other: 'Noch {count} weitere Sachen' }
	},
	noSchedule: {
		title: 'Wie viel arbeitest du pro Woche?',
		text: 'Mit deinen Wochenstunden gibt es Feierabendzeit und Saldo.',
		action: 'Eintragen'
	},
	noOrg: {
		title: 'Noch keine Firma',
		text: 'Kalender, Urlaub und Saldo gibt es in einer Firma. Du kannst eine anlegen oder einer beitreten.',
		select: 'Für welche Firma arbeitest du gerade?',
		create: 'Firma anlegen',
		join: 'Beitreten'
	}
};
