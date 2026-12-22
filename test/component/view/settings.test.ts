/** @jest-environment jsdom */
import { expect, test } from '@jest/globals';
import '@/component/view/settings';

/** Attach a control and wait until its shadow markup has been drawn. */
async function shown(tag: string): Promise<HTMLElement> {
	const element = document.createElement(tag);
	document.body.appendChild(element);
	await new Promise((resolve) => setTimeout(resolve, 40));
	return element;
}

test('storage settings show the home folder and report a folder window that cannot open', async () => {
	const settings = await shown('cad-settings') as HTMLElement & { computerKind: string; computerRoot: string; computerDocuments: string; computerAccess: string; pickingDrive: boolean; error: string };
	settings.computerKind = 'disk';
	settings.computerRoot = 'Home';
	settings.computerDocuments = 'Documents';
	settings.computerAccess = 'prompt';
	await new Promise((resolve) => setTimeout(resolve, 30));
	expect(settings.shadowRoot?.textContent).toContain('Home');
	expect(settings.shadowRoot?.textContent).toContain('Allow');
	const help = settings.shadowRoot?.querySelector('cad-help') as HTMLElement & { text: string };
	expect(help.text).toMatch(/last folder you used/);
	const problems: string[] = [];
	settings.addEventListener('problem', (event) => problems.push((event as CustomEvent).detail.message));
	settings.addEventListener('folder', () => problems.push('folder'));
	settings.addEventListener('drive', () => problems.push('drive'));
	settings.addEventListener('close', () => problems.push('close'));
	const buttons = () => [...settings.shadowRoot?.querySelectorAll('button') || []] as HTMLButtonElement[];
	buttons().find((button) => button.textContent === 'Allow')?.click();
	await new Promise((resolve) => setTimeout(resolve, 30));
	settings.computerAccess = 'denied';
	await new Promise((resolve) => setTimeout(resolve, 30));
	expect(settings.shadowRoot?.textContent).toContain('closed to Cad');
	(window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker = undefined;
	await (settings as HTMLElement & { chooseFolder: () => Promise<void> }).chooseFolder();
	expect(problems.some((item) => item.includes('folder') || item.includes('Folder') || item === 'folder')).toBe(true);
	settings.pickingDrive = true;
	settings.error = 'Drive is closed.';
	await new Promise((resolve) => setTimeout(resolve, 30));
	expect(settings.shadowRoot?.textContent).toContain('Drive is closed.');
	buttons().find((button) => button.textContent === 'Close')?.click();
	expect(problems).toContain('close');
	settings.computerKind = '';
	await new Promise((resolve) => setTimeout(resolve, 30));
	expect(settings.shadowRoot?.textContent).toContain("This computer's folders");
	settings.remove();
});
