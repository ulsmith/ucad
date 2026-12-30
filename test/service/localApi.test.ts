import { expect, test } from '@jest/globals';
import { setGeometryTransport } from '@/kernel/Geometry';
import { guestDocuments, loadDiskPart, localCall, uploadBornParts } from '@/service/localApi';
import { savePart } from '@/service/desk';
import { createBlank } from '@/kernel/Part';
import { CommitError } from '@/kernel/LocalCommit';

const mesh = { positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], indices: [0, 1, 2], groups: [] };

test('guest documents can be created, renamed, copied, and removed', async () => {
	setGeometryTransport({
		connected: () => true,
		close: async () => undefined,
		post: async () => ({ bodies: [mesh], step: 'STEP', timings: { totalMs: 1 } }),
	});
	const created = await localCall('/documents', { method: 'POST', body: { name: 'Block', kind: 'plate' } }, 'guest');
	expect(created.name).toBe('Block');
	const listed = await localCall('/documents', {}, 'guest');
	expect(listed.documents.some((item: { id: string }) => item.id === created.id)).toBe(true);
	const renamed = await localCall(`/document/${created.id}`, { method: 'PATCH', body: { version: 1, op: { type: 'title', name: 'Renamed' } } }, 'guest');
	expect(renamed.name).toBe('Renamed');
	const undone = await localCall(`/document/${created.id}/undo`, { method: 'POST' }, 'guest');
	expect(undone.name).toBe('Block');
	const redone = await localCall(`/document/${created.id}/redo`, { method: 'POST' }, 'guest');
	expect(redone.name).toBe('Renamed');
	const featured = await localCall(`/document/${created.id}/feature`, { method: 'POST', body: { command: 'cube', version: redone.version } }, 'guest');
	expect(featured.features.some((feature: { type: string }) => feature.type === 'cube')).toBe(true);
	const rebuilt = await localCall(`/document/${created.id}/rebuild`, { method: 'POST' }, 'guest');
	expect(rebuilt.mesh.indices.length).toBeGreaterThan(0);
	expect(await localCall(`/document/${created.id}/stl`, { method: 'GET' }, 'guest')).toMatch(/solid/);
	expect(await localCall(`/document/${created.id}/step`, { method: 'GET' }, 'guest')).toBe('STEP');
	const shown = await localCall(`/document/${created.id}/shown`, { method: 'POST', body: { body: rebuilt.bodies[0].id, hidden: [] } }, 'guest');
	expect(shown.indices.length).toBeGreaterThan(0);
	const assembly = await localCall('/documents', { method: 'POST', body: { name: 'Asm', kind: 'assembly' } }, 'guest');
	const inserted = await localCall(`/document/${assembly.id}/insert`, { method: 'POST', body: { source: created.id } }, 'guest');
	expect(inserted.instances).toHaveLength(1);
	const body = await localCall('/documents', { method: 'POST', body: { name: 'Body', kind: 'assembly' } }, 'guest');
	const nested = await localCall(`/document/${body.id}/insert`, { method: 'POST', body: { source: assembly.id } }, 'guest');
	expect(nested.instances).toHaveLength(1);
	expect(nested.instances[0].source).toBe(assembly.id);
	expect(nested.instances[0].bodies.length).toBeGreaterThan(0);
	await expect(localCall(`/document/${assembly.id}/insert`, { method: 'POST', body: { source: body.id } }, 'guest')).rejects.toThrow(/itself/);
	const refreshed = await localCall(`/document/${assembly.id}/instance`, { method: 'POST', body: { instance: inserted.instances[0].id } }, 'guest');
	expect(refreshed.instances[0].source).toBe(created.id);
	const moved = await localCall(`/document/${created.id}/copy`, { method: 'POST', body: { name: 'Moved' } }, 'guest');
	const relinked = await localCall(`/document/${assembly.id}/instance`, { method: 'POST', body: { instance: inserted.instances[0].id, source: moved.id } }, 'guest');
	expect(relinked.instances[0].source).toBe(moved.id);
	const copy = await localCall(`/document/${created.id}/copy`, { method: 'POST', body: { name: 'Copy' } }, 'guest');
	expect(copy.name).toBe('Copy');
	const folder = await localCall('/library', { method: 'POST', body: { name: 'Jobs' } }, 'guest');
	expect(folder.name).toBe('Jobs');
	await localCall(`/library/${folder.id}`, { method: 'PATCH', body: { name: 'Done' } }, 'guest');
	await localCall(`/document/${created.id}/folder`, { method: 'POST', body: { folder: folder.id } }, 'guest');
	expect(await localCall(`/document/${created.id}/live`, { method: 'GET' }, 'guest')).toEqual({ ok: true });
	await expect(localCall(`/document/${created.id}/share`, { method: 'POST' }, 'guest')).rejects.toThrow(CommitError);
	await expect(localCall('/library', { method: 'POST', body: { name: 'Nope' } }, 'account')).rejects.toThrow(/signed in/);
	const guests = await guestDocuments();
	expect(guests.some((item) => item.id === created.id)).toBe(true);
	expect(await localCall(`/document/${created.id}`, { method: 'DELETE' }, 'guest')).toEqual({ ok: true });
	await localCall(`/library/${folder.id}`, { method: 'DELETE' }, 'guest');
	await expect(localCall('/missing', {}, 'guest')).rejects.toThrow(CommitError);
});

test('a part born on this computer can be uploaded', async () => {
	const document = createBlank('born-1', 'Born');
	await savePart({
		key: '',
		id: document.id,
		desk: 'account',
		name: document.name,
		folder: '',
		updated: document.updated,
		kind: 'part',
		version: 1,
		serverVersion: 1,
		shared: false,
		bornLocal: true,
		document,
		history: [],
		redo: [],
	});
	const moved = await uploadBornParts(async () => ({ id: 'cloud-born', name: 'Born', features: [], version: 1 }));
	expect(moved).toEqual([{ from: 'born-1', to: 'cloud-born', document: { id: 'cloud-born', name: 'Born', features: [], version: 1 } }]);
});

test('moving, updating, undoing, and redoing a leg leaves frozen triangle lists alone', async () => {
	setGeometryTransport({
		connected: () => true,
		close: async () => undefined,
		post: async () => ({ bodies: [mesh], step: 'STEP', timings: { totalMs: 1 } }),
	});
	const part = await localCall('/documents', { method: 'POST', body: { name: 'Foot', kind: 'plate' } }, 'guest');
	const assembly = await localCall('/documents', { method: 'POST', body: { name: 'Legs', kind: 'assembly' } }, 'guest');
	const inserted = await localCall(`/document/${assembly.id}/insert`, { method: 'POST', body: { source: part.id } }, 'guest');
	const lists = [];
	for (const body of inserted.instances[0].bodies) {
		Object.freeze(body.mesh.positions);
		Object.freeze(body.mesh.indices);
		lists.push(body.mesh.positions, body.mesh.indices);
	}
	const moved = await localCall(`/document/${assembly.id}`, { method: 'PATCH', body: { version: inserted.version, placement: { instance: inserted.instances[0].id, x: 4, y: 0, z: 0 } } }, 'guest');
	expect(moved.instances[0].placement.x).toBe(4);
	expect(moved.instances[0].bodies[0].mesh).toBeUndefined();
	const updated = await localCall(`/document/${assembly.id}/instance`, { method: 'POST', body: { instance: inserted.instances[0].id } }, 'guest');
	expect(updated.instances[0].bodies[0].mesh.indices.length).toBeGreaterThan(0);
	const undone = await localCall(`/document/${assembly.id}/undo`, { method: 'POST' }, 'guest');
	expect(undone.instances[0].bodies[0].mesh.indices.length).toBeGreaterThan(0);
	const redone = await localCall(`/document/${assembly.id}/redo`, { method: 'POST' }, 'guest');
	expect(redone.instances[0].bodies[0].mesh.indices.length).toBeGreaterThan(0);
	expect(lists.every((list) => Object.isFrozen(list))).toBe(true);
	await localCall(`/document/${assembly.id}`, { method: 'DELETE' }, 'guest');
	await localCall(`/document/${part.id}`, { method: 'DELETE' }, 'guest');
});

test('opening a saved part keeps the version stored in the file', async () => {
	setGeometryTransport({
		connected: () => true,
		close: async () => undefined,
		post: async () => ({ bodies: [mesh], step: 'STEP', timings: { totalMs: 1 } }),
	});
	const document = createBlank('file-1', 'Bracket');
	document.version = 7;
	const opened = await loadDiskPart({ cad: 1, name: 'Bracket', document });
	expect(opened.version).toBe(7);
});
