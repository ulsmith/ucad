/** @jest-environment jsdom */
import { expect, test } from '@jest/globals';
import '@/component/template/workspace/status-bar';

/** Attach a control and wait until its shadow markup has been drawn. */
async function shown(tag: string): Promise<HTMLElement> {
	const element = document.createElement(tag);
	document.body.appendChild(element);
	await new Promise((resolve) => setTimeout(resolve, 40));
	return element;
}

test('the status bar shows the note, the log, and the end of a mode', async () => {
	const bar = await shown('cad-status-bar');
	const events: string[] = [];
	bar.addEventListener('how', () => events.push('how'));
	bar.addEventListener('end', () => events.push('end'));
	bar.addEventListener('toggle', () => events.push('toggle'));
	bar.addEventListener('next', () => events.push('next'));
	bar.mode = 'Sketch';
	bar.status = 'Draw a line';
	bar.cursor = '12, 4';
	bar.how = 'lines';
	bar.log = ['Opened', 'Draw a line'];
	bar.working = true;
	bar.workingLabel = 'Rebuilding';
	await new Promise((resolve) => setTimeout(resolve, 20));
	const root = bar.shadowRoot as ShadowRoot;
	expect(root.textContent).toContain('Rebuilding');
	expect(bar.classList.contains('working')).toBe(true);
	const buttons = [...root.querySelectorAll('button.end')] as HTMLButtonElement[];
	buttons.find((button) => button.textContent === 'How')?.click();
	buttons.find((button) => button.textContent === 'End')?.click();
	(root.querySelector('button.expand') as HTMLButtonElement).click();
	expect(events).toEqual(['how', 'end', 'toggle']);
	bar.next = 'Continue';
	bar.nextOff = true;
	await new Promise((resolve) => setTimeout(resolve, 20));
	const continueOff = [...root.querySelectorAll('button.end')] as HTMLButtonElement[];
	expect(continueOff.find((button) => button.textContent === 'Continue')?.disabled).toBe(true);
	bar.nextOff = false;
	await new Promise((resolve) => setTimeout(resolve, 20));
	([...root.querySelectorAll('button.end')] as HTMLButtonElement[]).find((button) => button.textContent === 'Continue')?.click();
	expect(events).toEqual(['how', 'end', 'toggle', 'next']);
	bar.open = true;
	bar.working = false;
	bar.error = 'Draw a line';
	await new Promise((resolve) => setTimeout(resolve, 20));
	expect(root.querySelector('.log')?.textContent).toContain('Opened');
	bar.classList.add('float');
	expect(bar.classList.contains('float')).toBe(true);
	expect(root.querySelector('style')?.textContent).toContain(':host(.float)');
	expect(root.querySelector('style')?.textContent).toContain(':host(.float.dim)');
	expect(root.querySelector('style')?.textContent).toContain('backdrop-filter: var(--cad-panel-blur, blur(14px))');
	bar.remove();
});

