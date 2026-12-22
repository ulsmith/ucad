/** @jest-environment jsdom */
import { expect, test } from '@jest/globals';
import '@/component/view/file-ask';

/** Attach a control and wait until its shadow markup has been drawn. */
async function shown(tag: string): Promise<HTMLElement> {
	const element = document.createElement(tag);
	document.body.appendChild(element);
	await new Promise((resolve) => setTimeout(resolve, 40));
	return element;
}

test('file ask offers this computer, and Google Drive when Drive is set up', async () => {
	const ask = await shown('cad-file-ask') as HTMLElement & { ask: string; guest: boolean };
	ask.ask = 'open';
	ask.guest = true;
	await new Promise((resolve) => setTimeout(resolve, 30));
	expect(ask.shadowRoot?.textContent).toContain('Local file');
	const sources: string[] = [];
	ask.addEventListener('source', (event) => sources.push((event as CustomEvent).detail.source));
	ask.addEventListener('close', () => sources.push('close'));
	([...ask.shadowRoot?.querySelectorAll('button') || []] as HTMLButtonElement[]).find((button) => button.textContent === 'Local file')?.click();
	const env = (globalThis as typeof globalThis & { __cadEnv: { VITE_GOOGLE_CLIENT_ID: string; VITE_GOOGLE_API_KEY: string; VITE_GOOGLE_APP_ID: string } }).__cadEnv;
	env.VITE_GOOGLE_CLIENT_ID = 'client.apps.googleusercontent.com';
	env.VITE_GOOGLE_API_KEY = 'key';
	env.VITE_GOOGLE_APP_ID = '123';
	ask.ask = 'save-as';
	await new Promise((resolve) => setTimeout(resolve, 30));
	expect(ask.shadowRoot?.textContent).toContain('Save to Google Drive');
	([...ask.shadowRoot?.querySelectorAll('button') || []] as HTMLButtonElement[]).find((button) => button.textContent === 'Save to Google Drive')?.click();
	([...ask.shadowRoot?.querySelectorAll('button') || []] as HTMLButtonElement[]).find((button) => button.textContent === 'Close')?.click();
	expect(sources).toEqual(['local', 'drive', 'close']);
	env.VITE_GOOGLE_CLIENT_ID = '';
	env.VITE_GOOGLE_API_KEY = '';
	env.VITE_GOOGLE_APP_ID = '';
	ask.remove();
});
