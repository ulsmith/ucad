import { expect, test } from '@jest/globals';
import { menuTools, toolbarItemIds, toolbarLabels, toolGroups } from '@/library/toolCatalog';

test('the toolbar and the menus share one tool list', () => {
	expect(toolbarLabels()).toEqual(toolGroups.map((group) => group.label));
	expect(toolbarItemIds()).toContain('line');
	expect(toolbarItemIds()).toContain('extrude');
	expect(menuTools('Sketch', 'tool').map(([id]) => id)).toEqual(['line', 'curve', 'arc', 'center-arc', 'circle', 'rectangle', 'polygon', 'text', 'trim']);
	expect(menuTools('Constraints', 'solid-constraint').map(([id]) => id)).toEqual(['flush', 'centre', 'gap', 'coaxial', 'pin']);
	expect(menuTools('missing')).toEqual([]);
});
