/** @jest-environment jsdom */
import { expect, test } from '@jest/globals';
import '@/component/view/plane-ask';

/** Attach a control and wait until its shadow markup has been drawn. */
async function shown(tag: string): Promise<HTMLElement> {
	const element = document.createElement(tag);
	document.body.appendChild(element);
	await new Promise((resolve) => setTimeout(resolve, 40));
	return element;
}

test('plane ask starts a sketch on the chosen face', async () => {
	const ask = await shown('cad-plane-ask');
	expect(ask.shadowRoot?.textContent).toContain('Sketch on which face?');
	const planes: string[] = [];
	ask.addEventListener('plane', (event) => planes.push((event as CustomEvent).detail.plane));
	ask.addEventListener('close', () => planes.push('close'));
	const buttons = [...ask.shadowRoot?.querySelectorAll('button') || []] as HTMLButtonElement[];
	buttons.find((button) => button.textContent?.includes('Top'))?.click();
	buttons.find((button) => button.textContent?.includes('Front'))?.click();
	buttons.find((button) => button.textContent?.includes('Right'))?.click();
	buttons.find((button) => button.textContent?.includes('The face I picked'))?.click();
	buttons.find((button) => button.textContent === 'Close')?.click();
	expect(planes).toEqual(['xy', 'xz', 'yz', 'face', 'close']);
	ask.remove();
});
