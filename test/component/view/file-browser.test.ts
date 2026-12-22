/** @jest-environment jsdom */
import { expect, test } from '@jest/globals';
import '@/component/view/file-browser';

/** Attach a control and wait until its shadow markup has been drawn. */
async function shown(tag: string): Promise<HTMLElement> {
	const element = document.createElement(tag);
	document.body.appendChild(element);
	await new Promise((resolve) => setTimeout(resolve, 40));
	return element;
}

type Browser = HTMLElement & {
	filePlace: string;
	fileIntent: string;
	computerFiles: { id: string; name: string; folder?: string; updated?: string }[];
	computerFolders: { id: string; name: string; parent?: string }[];
	computerRoot: string;
	computerAccess: string;
	libraryPick: string;
	libraryFolder: string;
	libraryMode: string;
	libraryDraft: string;
	saveAsName: string;
	working: boolean;
	workingLabel: string;
	driveAccess: string;
	guest: boolean;
	cloud: boolean;
};

test('the file browser lists a folder, opens a part, and asks before a replace', async () => {
	const browser = await shown('cad-file-browser') as Browser;
	browser.filePlace = 'computer';
	browser.fileIntent = 'open';
	browser.computerRoot = 'Home';
	browser.computerAccess = 'ready';
	browser.computerFolders = [{ id: 'Bits', name: 'Bits' }];
	browser.computerFiles = [{ id: 'part-1', name: 'Block', updated: new Date().toISOString() }];
	browser.guest = true;
	await new Promise((resolve) => setTimeout(resolve, 40));
	expect(browser.shadowRoot?.textContent).toContain('Block');
	expect(browser.shadowRoot?.textContent).toContain('Bits');
	const events: string[] = [];
	for (const name of ['select', 'open', 'browse', 'up', 'activate', 'close', 'draft', 'save-name', 'act', 'menu']) {
		browser.addEventListener(name, (event) => events.push(`${name}:${(event as CustomEvent).detail?.id || (event as CustomEvent).detail?.value || ''}`));
	}
	const file = [...browser.shadowRoot?.querySelectorAll('button.file') || []].find((button) => button.textContent?.includes('Block')) as HTMLButtonElement;
	file.click();
	file.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
	const folder = [...browser.shadowRoot?.querySelectorAll('button.file.dir') || []].find((button) => button.textContent?.includes('Bits')) as HTMLButtonElement;
	folder.click();
	folder.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
	browser.libraryPick = 'part-1';
	browser.fileIntent = 'save-as';
	browser.saveAsName = 'Copy';
	await new Promise((resolve) => setTimeout(resolve, 40));
	expect(browser.shadowRoot?.textContent).toContain('Save as');
	const name = browser.shadowRoot?.querySelector('input[aria-label="File name"]') as HTMLInputElement;
	name.value = 'Saved';
	name.dispatchEvent(new Event('input', { bubbles: true }));
	browser.libraryMode = 'replace';
	await new Promise((resolve) => setTimeout(resolve, 40));
	expect(browser.shadowRoot?.textContent).toContain('already in this folder');
	browser.libraryMode = 'rename';
	browser.libraryDraft = 'Renamed';
	await new Promise((resolve) => setTimeout(resolve, 40));
	const draft = browser.shadowRoot?.querySelector('input.library-name') as HTMLInputElement;
	draft.value = 'Named';
	draft.dispatchEvent(new Event('input', { bubbles: true }));
	draft.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
	browser.filePlace = 'drive';
	browser.driveAccess = 'signed-out';
	browser.working = true;
	browser.workingLabel = 'Saving to Google Drive…';
	browser.fileIntent = 'save-as';
	await new Promise((resolve) => setTimeout(resolve, 40));
	expect(browser.shadowRoot?.textContent).toContain('Saving to Google Drive…');
	expect(browser.shadowRoot?.textContent).toContain('Sign in to Google Drive');
	([...browser.shadowRoot?.querySelectorAll('button') || []] as HTMLButtonElement[]).find((button) => button.textContent === 'Close')?.click();
	expect(events.some((item) => item.startsWith('select:'))).toBe(true);
	expect(events).toContain('close:');
	browser.remove();
});
