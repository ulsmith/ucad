import type { SessionUser } from '@/types/document';

type Listener = () => void;

/**
 * Session state that the template, account gate, and file views all read.
 */
class SessionStore {
	user: SessionUser | { id: string; email: string; name: string; guest?: boolean } | null = null;
	consent: { clientName?: string; redirectUri?: string } | null = null;
	signing = false;
	offline = false;
	private listeners = new Set<Listener>();

	/** Hear when the signed-in user or the connection changes. */
	subscribe(listener: Listener): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	/** Store the signed-in person, or clear it on sign-out. */
	setUser(user: SessionStore['user']) {
		this.user = user;
		this.notify();
	}

	/** Store an OAuth consent request, or clear it when the choice is made. */
	setConsent(consent: SessionStore['consent']) {
		this.consent = consent;
		this.notify();
	}

	/** Remember whether the account screen is showing. */
	setSigning(signing: boolean) {
		this.signing = signing;
		this.notify();
	}

	/** Remember whether the account is unreachable. */
	setOffline(offline: boolean) {
		this.offline = offline;
		this.notify();
	}

	private notify() {
		for (const listener of this.listeners) listener();
	}
}

export const session = new SessionStore();
