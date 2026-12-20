import { beforeEach, expect, test } from '@jest/globals';
import { apiConfigured, cloud, deskName, forgetHome, guestPerson, isDirty, isGuest, isOnline, isUnsaved, knownHome, markDirty, markSaved, markUnsaved, networkError, onConnectivity, rememberHome, servesLocal, setMode, setOnline } from '@/service/mode';

beforeEach(() => {
	localStorage.clear();
	setMode('guest');
	setOnline(true);
});

test('a broken store leaves the part on this computer for this visit', () => {
	const storage = localStorage;
	const broken = {
		getItem: () => {
			throw new Error('blocked');
		},
		setItem: () => {
			throw new Error('blocked');
		},
	};
	Object.assign(globalThis, { localStorage: broken });
	try {
		expect(knownHome('part-9')).toBeNull();
		expect(rememberHome('part-9', 'computer')).toBeUndefined();
		expect(isDirty('part-9')).toBe(false);
	} finally {
		Object.assign(globalThis, { localStorage: storage });
		forgetHome('part-9');
	}
});

test('a part remembers whether it lives on this computer', () => {
	expect(rememberHome('', 'computer')).toBeUndefined();
	rememberHome('part-1', 'computer');
	expect(knownHome('part-1')).toBe('computer');
	rememberHome('part-1', 'account');
	expect(knownHome('part-1')).toBe('account');
	localStorage.setItem('cad-homes', '{');
	expect(knownHome('part-1')).toBe('account');
	rememberHome('part-1', 'drive');
	expect(knownHome('part-1')).toBe('drive');
	forgetHome('part-1');
	expect(knownHome('part-1')).toBeNull();
	expect(knownHome('missing')).toBeNull();
});

test('the home list drops the oldest entry past two hundred', () => {
	for (let index = 0; index < 250; index += 1) rememberHome(`cap-${index}`, index % 2 ? 'account' : 'computer');
	expect(knownHome('cap-249')).toBe('account');
});

test('a dirty part stays dirty until it is saved', () => {
	expect(markDirty('')).toBeUndefined();
	markDirty('part-1');
	markDirty('part-1');
	markUnsaved('part-1');
	expect(isDirty('part-1')).toBe(true);
	expect(isUnsaved('part-1')).toBe(true);
	markSaved('part-1');
	expect(isDirty('part-1')).toBe(false);
	expect(isUnsaved('part-1')).toBe(false);
	localStorage.setItem('cad-dirty', '{');
	expect(isDirty('part-1')).toBe(false);
	localStorage.setItem('cad-dirty', JSON.stringify([1, 'part-2']));
	expect(isDirty('part-2')).toBe(true);
});

test('the cloud is on only when an address is set, the account is signed in, and the network is up', () => {
	expect(apiConfigured()).toBe(false);
	expect(cloud()).toBe(false);
	expect(isGuest()).toBe(true);
	expect(deskName()).toBe('guest');
	setMode('account');
	expect(isGuest()).toBe(false);
	expect(cloud()).toBe(false);
	const seen: boolean[] = [];
	onConnectivity((online) => seen.push(online));
	setOnline(true);
	expect(seen).toEqual([]);
	setOnline(false);
	expect(isOnline()).toBe(false);
	expect(seen).toEqual([false]);
	expect(guestPerson().guest).toBe(true);
	expect(servesLocal('/documents')).toBe(true);
	expect(servesLocal('/session')).toBe(false);
	expect(servesLocal('/account/me')).toBe(false);
	expect(servesLocal('/oauth/start')).toBe(false);
	expect(networkError(new Error('down'))).toBe(true);
	expect(networkError({ status: 500 })).toBe(false);
});
