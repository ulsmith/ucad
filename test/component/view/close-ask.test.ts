/** @jest-environment jsdom */
import { expect, test } from '@jest/globals';
import '@/component/view/close-ask';

/** Attach a control and wait until its shadow markup has been drawn. */
async function shown(tag: string): Promise<HTMLElement> {
	const element = document.createElement(tag);
	document.body.appendChild(element);
	await new Promise((resolve) => setTimeout(resolve, 40));
	return element;
}

test('close ask names the dirty part and offers cancel or close', async () => {
	const ask = await shown('cad-close-ask') as HTMLElement & { name: string };
	ask.name = 'Bracket';
	await new Promise((resolve) => setTimeout(resolve, 30));
	expect(ask.shadowRoot?.textContent).toContain('Bracket has changes that are not saved.');
	const events: string[] = [];
	ask.addEventListener('dismiss', () => events.push('dismiss'));
	ask.addEventListener('confirm', () => events.push('confirm'));
	const buttons = [...ask.shadowRoot?.querySelectorAll('button') || []] as HTMLButtonElement[];
	buttons.find((button) => button.textContent === 'Cancel')?.click();
	buttons.find((button) => button.textContent === 'Close')?.click();
	expect(events).toEqual(['dismiss', 'confirm']);
	ask.remove();
});
