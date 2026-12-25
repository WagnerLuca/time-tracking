/** Strings for the orgs area. Add keys to both objects; `en` is typed against `de`. */
export const de = {
	title: 'Organisationen',
	loading: 'Organisationen werden geladen…',
	loadFailed: 'Die Organisationen konnten nicht geladen werden.',
	pendingLoadFailed: 'Offene Beitrittsanträge konnten nicht geladen werden.',
	newOrg: '+ Neue Organisation',
	members: { one: '{count} Mitglied', other: '{count} Mitglieder' },
	selected: 'Ausgewählt',
	welcome: {
		title: 'Mit einer Organisation starten',
		text: 'Zeiteinträge, Arbeitszeitmodelle, Abwesenheiten und Berichte gehören zu einer Organisation – deiner Firma, deinem Team oder Verein. Eigene Organisation erstellen oder einer bestehenden beitreten.',
		createTitle: 'Organisation erstellen',
		createText: 'Du wirst Inhaber und kannst Mitglieder einladen und Regeln festlegen.',
		create: 'Organisation erstellen'
	},
	mine: 'Meine Organisationen',
	others: 'Weitere Organisationen',
	join: {
		title: 'Organisation beitreten',
		text: 'Die Kennung der Organisation eingeben (der Teil nach /organizations/ in ihrem Link). Je nach Einstellung muss ein Admin den Beitritt genehmigen.',
		label: 'Kennung der Organisation',
		placeholder: 'meine-firma',
		invalid: 'Nur Kleinbuchstaben, Ziffern und Bindestriche.',
		submit: 'Beitreten',
		request: 'Beitritt beantragen',
		joining: 'Wird beigetreten…',
		joined: 'Der Organisation beigetreten.',
		requested: 'Antrag gesendet. Ein Admin muss ihn genehmigen.',
		alreadyMember: 'Du bist bereits Mitglied dieser Organisation.',
		failed: 'Beitritt fehlgeschlagen.',
		pending: 'Antrag offen',
		inviteOnly: 'Nur auf Einladung'
	},
	create: {
		pageTitle: 'Neue Organisation',
		title: 'Organisation erstellen',
		back: '← Zurück zu den Organisationen',
		name: 'Name',
		namePlaceholder: 'Meine Organisation',
		nameRequired: 'Der Name ist ein Pflichtfeld.',
		slug: 'Kennung (Slug)',
		slugHint: 'Wird in Links verwendet. Nur Kleinbuchstaben, Ziffern und Bindestriche. Bleibt das Feld leer, wird sie aus dem Namen abgeleitet.',
		slugMissing: 'Kennung eingeben (der Name enthält keine verwendbaren Zeichen).',
		description: 'Beschreibung',
		descriptionPlaceholder: 'Eine kurze Beschreibung der Organisation…',
		website: 'Website',
		websiteInvalid: 'Eine vollständige Adresse mit https:// eingeben.',
		submit: 'Organisation erstellen',
		created: 'Organisation „{name}“ erstellt.',
		failed: 'Die Organisation konnte nicht erstellt werden.'
	},
	select: {
		pageTitle: 'Organisation auswählen',
		title: 'Organisation auswählen',
		subtitle: 'Mit welcher Organisation möchtest du arbeiten?',
		none: 'Du bist noch in keiner Organisation Mitglied.',
		createOrJoin: 'Organisation erstellen oder beitreten',
		withoutOrg: 'Ohne Organisation fortfahren'
	},
	tabs: {
		terminal: 'Terminal',
	}
};
