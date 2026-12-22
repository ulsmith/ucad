import { expect, test } from '@jest/globals';
import { session } from '@/store/session';

test('the session store tells listeners when the signed-in user changes', () => {
	const seen: string[] = [];
	const stop = session.subscribe(() => seen.push(session.user?.email || ''));
	session.setUser({ id: 'u1', email: 'ada@example.com', name: 'Ada' });
	session.setConsent({ clientName: 'Printer', redirectUri: 'https://printer.example/back' });
	session.setSigning(true);
	session.setOffline(true);
	expect(session.user?.email).toBe('ada@example.com');
	expect(session.consent?.clientName).toBe('Printer');
	expect(session.signing).toBe(true);
	expect(session.offline).toBe(true);
	expect(seen).toContain('ada@example.com');
	stop();
	session.setUser(null);
	session.setConsent(null);
	session.setSigning(false);
	session.setOffline(false);
	expect(seen.filter((email) => email === '').length).toBe(0);
});
