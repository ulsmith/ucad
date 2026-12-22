/** @jest-environment jsdom */
import { expect, test } from '@jest/globals';
import type { CadDocument } from '@/types/document';
import '@/component/view/configurations';

/** Attach a control and wait until its shadow markup has been drawn. */
async function shown(tag: string): Promise<HTMLElement> {
	const element = document.createElement(tag);
	document.body.appendChild(element);
	await new Promise((resolve) => setTimeout(resolve, 40));
	return element;
}

test('part versions switch, rename, add, and remove a saved size', async () => {
	const sheet = await shown('cad-configurations') as HTMLElement & { document: CadDocument | null };
	expect(sheet.shadowRoot?.textContent).toContain('Open a part first.');
	sheet.document = { id: 'asm', name: 'Rig', kind: 'assembly', features: [], parameters: {} } as CadDocument;
	await new Promise((resolve) => setTimeout(resolve, 30));
	expect(sheet.shadowRoot?.textContent).toContain('inserted parts');
	sheet.document = {
		id: 'part-1',
		name: 'Block',
		features: [],
		parameters: { width: 10 },
		configurations: { active: 'config-1', rows: [{ id: 'config-1', name: 'Short', values: { width: 10 } }, { id: 'config-2', name: 'Long', values: { width: 20 } }] },
	} as CadDocument;
	await new Promise((resolve) => setTimeout(resolve, 30));
	const events: string[] = [];
	sheet.addEventListener('use', (event) => events.push(`use:${(event as CustomEvent).detail.id}`));
	sheet.addEventListener('rename', (event) => events.push(`rename:${(event as CustomEvent).detail.name}`));
	sheet.addEventListener('remove', (event) => events.push(`remove:${(event as CustomEvent).detail.id}`));
	sheet.addEventListener('add', () => events.push('add'));
	sheet.addEventListener('close', () => events.push('close'));
	([...sheet.shadowRoot?.querySelectorAll('button') || []] as HTMLButtonElement[]).find((button) => button.textContent === 'Long')?.click();
	const name = sheet.shadowRoot?.querySelector('input[aria-label="Name of Short"]') as HTMLInputElement;
	name.value = 'Small';
	name.dispatchEvent(new Event('change', { bubbles: true }));
	(sheet.shadowRoot?.querySelector('button[aria-label="Remove Long"]') as HTMLButtonElement).click();
	([...sheet.shadowRoot?.querySelectorAll('button') || []] as HTMLButtonElement[]).find((button) => button.textContent === 'Add')?.click();
	([...sheet.shadowRoot?.querySelectorAll('button') || []] as HTMLButtonElement[]).find((button) => button.textContent === 'Close')?.click();
	expect(events).toEqual(['use:config-2', 'rename:Small', 'remove:config-2', 'add', 'close']);
	sheet.document = { id: 'part-2', name: 'Plain', features: [], parameters: {} } as CadDocument;
	await new Promise((resolve) => setTimeout(resolve, 30));
	expect(sheet.shadowRoot?.textContent).toContain('This part has one version.');
	sheet.remove();
});
