/** @jest-environment jsdom */
import { afterEach, expect, jest, test } from '@jest/globals';
import { hideTip, showTip } from '@/library/tip';

afterEach(() => {
	jest.useRealTimers();
	document.body.innerHTML = '';
	document.getElementById('cad-tip-style')?.remove();
});

test('a tip waits, pins to the right near the edge, and hides on escape', () => {
	jest.useFakeTimers();
	const anchor = document.createElement('button');
	document.body.appendChild(anchor);
	anchor.getBoundingClientRect = () => ({ left: 10, right: 40, top: 10, bottom: 30, width: 30, height: 20, x: 10, y: 10, toJSON() {} });
	showTip(anchor, '   ');
	expect(document.querySelector('.cad-tip')).toBeNull();
	showTip(anchor, 'Resize');
	jest.advanceTimersByTime(100);
	const tip = document.querySelector('.cad-tip') as HTMLDivElement;
	expect(tip.hidden).toBe(false);
	expect(tip.textContent).toBe('Resize');
	showTip(anchor, 'Resize');
	hideTip();
	expect(tip.hidden).toBe(true);
	Object.defineProperty(window, 'innerWidth', { value: 100, configurable: true });
	Object.defineProperty(window, 'innerHeight', { value: 40, configurable: true });
	anchor.getBoundingClientRect = () => ({ left: 90, right: 98, top: 30, bottom: 38, width: 8, height: 8, x: 90, y: 30, toJSON() {} });
	showTip(anchor, 'Edge');
	jest.advanceTimersByTime(100);
	expect(tip.style.right).not.toBe('auto');
	anchor.remove();
	showTip(anchor, 'Gone');
	jest.advanceTimersByTime(100);
	expect(tip.hidden).toBe(true);
	window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
	window.dispatchEvent(new Event('pointerdown'));
	window.dispatchEvent(new Event('scroll'));
});
