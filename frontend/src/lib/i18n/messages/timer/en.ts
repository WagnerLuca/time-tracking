import type { de } from './de';

export const en: typeof de = {
	start: 'Start timer',
	stop: 'Stop timer',
	startFailed: 'Could not start the timer.',
	alreadyRunning: 'A timer is already running – it is shown now.',
	stopFailed: 'Could not stop the timer.',
	personal: 'Personal (no organization)',
	anotherOrg: 'another organization',
	switchTo: 'Switch to {org}',
	switchTitle: 'Switch timer?',
	switchMessage: 'The running timer for {from} is stopped and a new timer starts for {to}.',
	switchConfirm: 'Switch timer',
};
