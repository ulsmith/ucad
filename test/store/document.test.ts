import { expect, test } from '@jest/globals';
import { cadDocument } from '@/store/document';
import type { CadDocument } from '@/types/document';

test('the document store keeps the open part, tabs, and selection', () => {
	const seen: string[] = [];
	const stop = cadDocument.subscribe(() => seen.push(cadDocument.selected));
	const part = { id: 'part-1', name: 'Block', features: [], parameters: {} } as CadDocument;
	cadDocument.setDocument(part);
	cadDocument.setDocuments([{ id: 'part-1', name: 'Block' }]);
	cadDocument.setTabs([{ id: 'part-1', name: 'Block' }]);
	cadDocument.setSelection('cube-1', ['cube-1', 'cube-2']);
	expect(cadDocument.document?.id).toBe('part-1');
	expect(cadDocument.documents[0]?.name).toBe('Block');
	expect(cadDocument.tabs[0]?.id).toBe('part-1');
	expect(cadDocument.picked).toEqual(['cube-1', 'cube-2']);
	expect(seen).toContain('cube-1');
	stop();
	cadDocument.setDocument(null);
	cadDocument.setDocuments([]);
	cadDocument.setTabs([]);
	cadDocument.setSelection('');
	expect(cadDocument.document).toBeNull();
});
