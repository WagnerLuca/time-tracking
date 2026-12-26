/** Strings for org invitations (members page panel + /invite accept page). Add keys to both objects. */
export const de = {
	title: 'Einladen',
	intro: 'Die Person erhält eine E-Mail mit einem Link. Sie tritt bei, sobald sie sich mit genau dieser Adresse anmeldet oder registriert und den Link öffnet.',
	open: { one: '1 Einladung offen', other: '{count} Einladungen offen' },
	byMail: 'per E-Mail',
	email: 'E-Mail-Adresse',
	emailInvalid: 'Bitte eine gültige E-Mail-Adresse eingeben.',
	role: 'Rolle',
	send: 'Einladen',
	sent: 'Einladung an {email} gesendet.',
	sendFailed: 'Die Einladung konnte nicht gesendet werden.',
	loadFailed: 'Die offenen Einladungen konnten nicht geladen werden.',
	pending: 'Offene Einladungen ({count})',
	expires: 'gültig bis {date}',
	revoke: 'Zurückziehen',
	revokeLabel: 'Einladung an {email} zurückziehen',
	revokeTitle: 'Einladung zurückziehen?',
	revokeMessage: 'Der Link in der E-Mail an {email} funktioniert danach nicht mehr.',
	revoked: 'Einladung zurückgezogen.',
	revokeFailed: 'Die Einladung konnte nicht zurückgezogen werden.',
	accept: {
		pageTitle: 'Einladung',
		accepting: 'Einladung wird angenommen…',
		joined: 'Willkommen bei {org}!',
		failed: 'Die Einladung konnte nicht angenommen werden.',
		missingToken: 'Der Einladungslink ist unvollständig. Öffne den Link aus der E-Mail erneut.',
		signedInAs: 'Du bist als {email} angemeldet.',
		switchAccount: 'Mit einem anderen Konto anmelden',
		askAgain: 'Bitte einen Admin der Organisation, dich erneut einzuladen.',
		toOrgs: 'Zu den Organisationen'
	}
};
