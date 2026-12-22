/** @jest-environment jsdom */
import { expect, test } from '@jest/globals';
import '@/component/view/share';

/** Attach a control and wait until its shadow markup has been drawn. */
async function shown(tag: string): Promise<HTMLElement> {
	const element = document.createElement(tag);
	document.body.appendChild(element);
	await new Promise((resolve) => setTimeout(resolve, 40));
	return element;
}

test('share asks for a part, then lists people the owner can remove', async () => {
	const share = await shown('cad-share') as HTMLElement & { openPart: boolean; owner: boolean; people: { email: string }[]; email: string };
	expect(share.shadowRoot?.textContent).toContain('Open a part first.');
	share.openPart = true;
	share.owner = false;
	await new Promise((resolve) => setTimeout(resolve, 30));
	expect(share.shadowRoot?.textContent).toContain('shared with you');
	share.owner = true;
	share.people = [{ email: 'kim@example.com' }];
	await new Promise((resolve) => setTimeout(resolve, 30));
	const events: string[] = [];
	share.addEventListener('share', (event) => events.push(`${(event as CustomEvent).detail.email}:${(event as CustomEvent).detail.remove}`));
	share.addEventListener('close', () => events.push('close'));
	(share.shadowRoot?.querySelector('button[aria-label="Remove kim@example.com"]') as HTMLButtonElement).click();
	const form = share.shadowRoot?.querySelector('form') as HTMLFormElement;
	(form.querySelector('input') as HTMLInputElement).value = 'ada@example.com';
	form.querySelector('input')?.dispatchEvent(new Event('input', { bubbles: true }));
	form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
	([...share.shadowRoot?.querySelectorAll('button') || []] as HTMLButtonElement[]).find((button) => button.textContent === 'Close')?.click();
	expect(events).toEqual(['kim@example.com:true', 'ada@example.com:false', 'close']);
	share.remove();
});
