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

test('storage settings can change the home folder, allow it, and pick Drive', async () => {
	const env = (globalThis as typeof globalThis & { __cadEnv: { VITE_GOOGLE_CLIENT_ID: string; VITE_GOOGLE_API_KEY: string; VITE_GOOGLE_APP_ID: string } }).__cadEnv;
	env.VITE_GOOGLE_CLIENT_ID = 'client.apps.googleusercontent.com';
	env.VITE_GOOGLE_API_KEY = 'key';
	env.VITE_GOOGLE_APP_ID = '123';
	const { rememberComputerDirectory, forgetComputerDirectory } = await import('@/service/disk');
	const { directory } = await import('../../fixtures/directoryHandle.ts');
	const settings = await shown('cad-settings') as HTMLElement & { computerKind: string; computerRoot: string; computerDocuments: string; computerAccess: string; pickingFolder: boolean; pickingDrive: boolean; chooseFolder: () => Promise<void>; allowFolder: () => Promise<void>; useDocuments: () => Promise<void> };
	settings.computerKind = 'disk';
	settings.computerRoot = 'Home';
	settings.computerDocuments = 'Documents';
	settings.computerAccess = 'granted';
	(window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker = async () => directory({ kind: 'directory', name: 'Home', kids: new Map() });
	settings.pickingFolder = true;
	settings.pickingDrive = true;
	await new Promise((resolve) => setTimeout(resolve, 30));
	expect(settings.shadowRoot?.textContent).toContain('Google Drive');
	expect(settings.shadowRoot?.textContent).toContain('Waiting for the folder window');
	const notes: string[] = [];
	settings.addEventListener('folder', () => notes.push('folder'));
	settings.addEventListener('drive', () => notes.push('drive'));
	settings.addEventListener('problem', (event) => notes.push((event as CustomEvent).detail.message));
	(window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker = async () => directory({ kind: 'directory', name: 'Home', kids: new Map() });
	settings.pickingFolder = false;
	await settings.chooseFolder();
	expect(notes).toContain('folder');
	const denied = directory({ kind: 'directory', name: 'Home', kids: new Map() }) as FileSystemDirectoryHandle & { requestPermission?: () => Promise<string> };
	denied.requestPermission = async () => 'denied';
	await rememberComputerDirectory(denied);
	settings.computerAccess = 'prompt';
	await settings.allowFolder();
	expect(notes.some((item) => item.includes('Allow Cad'))).toBe(true);
	await settings.useDocuments();
	expect(notes).toContain('Documents could not be opened.');
	settings.pickingDrive = false;
	await new Promise((resolve) => setTimeout(resolve, 30));
	[...settings.shadowRoot?.querySelectorAll('button') || []].find((button) => button.textContent === 'Change folder' && button.closest('section')?.textContent?.includes('Google Drive'))?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
	(settings as HTMLElement & { chooseDrive: () => void }).chooseDrive();
	expect(notes).toContain('drive');
	await forgetComputerDirectory();
	env.VITE_GOOGLE_CLIENT_ID = '';
	env.VITE_GOOGLE_API_KEY = '';
	env.VITE_GOOGLE_APP_ID = '';
	settings.remove();
});
