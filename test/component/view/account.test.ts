/** @jest-environment jsdom */
import { expect, test } from '@jest/globals';
import '@/component/view/account';

/** Attach a control and wait until its shadow markup has been drawn. */
async function shown(tag: string): Promise<HTMLElement> {
	const element = document.createElement(tag);
	document.body.appendChild(element);
	await new Promise((resolve) => setTimeout(resolve, 40));
	return element;
}

/** Wait for a debounced redraw. */
async function paint() {
	await new Promise((resolve) => setTimeout(resolve, 30));
}

test('the account panel registers, signs in, and answers a consent request', async () => {
	const account = await shown('cad-account');
	const accounts: string[] = [];
	account.addEventListener('account', (event) => accounts.push((event as CustomEvent).detail.mode));
	account.addEventListener('consent', (event) => accounts.push((event as CustomEvent).detail.decision));
	(account.shadowRoot?.querySelector('button.link') as HTMLButtonElement).click();
	await paint();
	expect(account.shadowRoot?.textContent).toContain('Create account');
	const form = account.shadowRoot?.querySelector('form') as HTMLFormElement;
	(form.querySelector('input[name="name"]') as HTMLInputElement).value = 'Ada';
	(form.querySelector('input[name="email"]') as HTMLInputElement).value = 'ada@example.com';
	(form.querySelector('input[name="password"]') as HTMLInputElement).value = 'secret';
	form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
	expect(accounts).toContain('register');
	account.consent = { clientName: 'Printer', redirectUri: 'https://printer.example/back' };
	await paint();
	(account.shadowRoot?.querySelector('button.primary') as HTMLButtonElement).click();
	expect(accounts).toContain('approve');
	account.error = 'That client is not known.';
	await paint();
	(account.shadowRoot?.querySelectorAll('button')[1] as HTMLButtonElement).click();
	expect(accounts).toContain('deny');
	account.consent = null;
	account.mode = 'login';
	account.error = 'Wrong password';
	await paint();
	expect(account.shadowRoot?.textContent).toContain('Wrong password');
	const signIn = account.shadowRoot?.querySelector('form') as HTMLFormElement;
	signIn.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
	expect(accounts).toContain('login');
	account.remove();
});
