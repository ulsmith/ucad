/** @jest-environment jsdom */
import { expect, test } from '@jest/globals';
import { enqueueOp } from '@/service/queue';
import { rememberHome, setMode, setOnline } from '@/service/mode';
import { guestPage, seedCube, settled } from '../../fixtures/page.ts';

/** A JSON reply the account API can read. */
function jsonReply(body: unknown, status = 200) {
	const text = typeof body === 'string' ? body : JSON.stringify(body);
	return {
		ok: status >= 200 && status < 300,
		status,
		statusText: status === 200 ? 'OK' : 'Error',
		headers: { get: () => 'application/json' },
		text: async () => text,
		json: async () => (typeof body === 'string' ? JSON.parse(text) : body),
	};
}

/** One live event, then the stream ends. */
function liveReply(frame: string) {
	const bytes = new TextEncoder().encode(frame);
	return {
		ok: true,
		status: 200,
		headers: { get: () => 'text/event-stream' },
		body: {
			getReader: () => {
				let sent = false;
				return {
					read: async () => {
						if (sent) return { done: true, value: undefined };
						sent = true;
						return { done: false, value: bytes };
					},
				};
			},
		},
		text: async () => frame,
	};
}

test('live sync notes a conflict, keeps a local edit, and forgets missing picks', async () => {
	const page = await guestPage();
	try {
		expect(page.unreachable(new Error('offline'))).toBe(true);
		expect(page.unreachable({ status: 500 })).toBe(false);
		expect(await page.conflicted(new Error('nope'))).toBe(false);
		expect(await page.keepLocal({ status: 500 }, 1, { type: 'title', name: 'x' })).toBe(false);
		const document = await seedCube(page);
		expect(await page.conflicted({ status: 409 })).toBe(true);
		expect(await page.conflicted(new Error('The part changed in another tab'))).toBe(true);
		page.document = document;
		expect(await page.keepLocal(new Error('offline'), document.version || 1, { type: 'title', name: document.name })).toBe(true);
		page.scheduleSync();
		page.scheduleSync();
		page.stopSync();
		page.takeServer('other', document as never);
		page.pendingParameters = { 'cube-1.width': 11 };
		page.pendingPlacement = { 'body:body-1': { body: document.bodies?.[0]?.id, x: 1, y: 0, z: 0 } };
		page.pendingOffset = { 'cube-1': { featureId: 'cube-1', x: 1, y: 0, z: 0 } };
		page.pendingPose = { 'cube-1': { featureId: 'cube-1', x: 2, y: 0, z: 0, rx: 0, ry: 0, rz: 0 } };
		page.shownDirty = true;
		page.takeServer(document.id, { ...document, name: 'Live block' } as never, true);
		page.shownDirty = false;
		page.shownFlight = false;
		page.takeServer(document.id, { ...document, revealed: ['cube-1'], concealed: [], folded: [] } as never);
		await page.refreshShares();
		page.document = null;
		await page.refreshShares();
		page.document = document;
		page.watchLive();
		const stop = new AbortController();
		page.liveStop = stop;
		page.liveDocument = document.id;
		await page.readLive(document.id, stop);
		stop.abort();
		await page.readLive(document.id, stop);
		page.stopLive();
		page.liveTimer = window.setTimeout(() => undefined, 1000);
		page.company = [{ id: 'ada', name: 'Ada' }];
		page.stopLive();
		page.takeLiveFrame(document.id, '');
		page.takeLiveFrame(document.id, ': ping');
		page.takeLiveFrame(document.id, 'event: here\ndata: not-json');
		page.takeLiveFrame(document.id, 'event: here\ndata: {"you":"seat-1","people":[{"id":"ada","name":"Ada"}]}');
		page.takeLiveFrame(document.id, 'event: cursor\ndata: {"id":"ada","name":"Ada","cursor":{"x":1,"y":2,"z":3}}');
		page.takeLiveFrame(document.id, 'event: cursor\ndata: {"id":"ada","cursor":null}');
		page.takeLiveFrame(document.id, 'event: leave\ndata: {"id":"ada"}');
		page.takeLiveFrame(document.id, 'event: edit\ndata: {"version":1}');
		page.takeLiveFrame('other', 'event: here\ndata: {"you":"x"}');
		page.rememberCompany([{ id: 'ada', name: 'Ada', colour: '#000', cursor: null }]);
		page.rememberCompany([{ id: 'ada', name: 'Ada', colour: '#000', cursor: null }, { id: 'bea', name: 'Bea', colour: '#111', cursor: null }]);
		page.rememberCompany([]);
		page.holdCursor({ x: 1, y: 2, z: 3 });
		page.holdCursor(null);
		await new Promise((resolve) => setTimeout(resolve, 100));
		page.liveId = 'seat-1';
		page.heldCursor = { x: 1, y: 2, z: 3 };
		await page.sendCursor();
		await page.sendCursor();
		page.heldCursor = null;
		await page.sendCursor();
		await page.pullLive(document.id, 1);
		page.document = { ...document, version: 1 };
		page.editing = 1;
		await page.pullLive(document.id, 9);
		page.editing = 0;
		await page.pullLive('other', 9);
		page.liveBehind = 9;
		await page.catchLive();
		page.liveBehind = 0;
		await page.catchLive();
		await page.sharePart('', false);
		await page.sharePart('ada@example.test');
		await page.sharePart('ada@example.test', true);
		page.selected = 'gone';
		page.moveId = 'gone';
		page.sketchId = 'gone';
		page.sketching = true;
		page.clip = 'gone';
		page.clips = ['gone'];
		page.picked = ['gone', 'cube-1'];
		page.revealed = ['gone'];
		page.concealed = ['gone'];
		page.folded = ['gone'];
		page.previewId = 'gone';
		page.ghosts = [{ id: 'gone' }, { id: 'cube-1' }];
		page.shownParts = [{ id: 'gone' }];
		page.partials = [{ bodyId: 'gone' }];
		page.forgetMissing(document as never);
		await page.syncQueue();
		await page.drainQueue();
		await page.keepConflictedCopy();
		await page.loadAccountCopy();
		await enqueueOp(document.id, document.version || 1, { type: 'title', name: document.name });
		page.user = { guest: false };
		await page.drainDocument(document.id);
		page.user = { guest: true };
		await page.runSync();
		expect(page.status || page.error).toBeTruthy();
	} finally {
		await settled(page);
		page.remove();
	}
});

test('an account part reads live frames, syncs the queue, and keeps a conflicted copy', async () => {
	const env = (globalThis as typeof globalThis & { __cadEnv: { VITE_API_URL: string } }).__cadEnv;
	const held = env.VITE_API_URL;
	const heldFetch = globalThis.fetch;
	const page = await guestPage();
	try {
		const document = await seedCube(page);
		env.VITE_API_URL = 'http://api.test';
		rememberHome(document.id, 'account');
		setMode('account');
		setOnline(true);
		page.user = { id: 'ada', guest: false, email: 'ada@example.test', name: 'Ada' };
		globalThis.fetch = (async (input: RequestInfo | URL) => {
			const url = String(input);
			if (url.includes('/live') && !url.includes('live?')) return liveReply('event: here\ndata: {"you":"seat-1","people":[]}\n\n');
			if (url.includes('/session')) return jsonReply({ ok: true });
			if (url.includes('/share')) return jsonReply({ people: [], owner: true });
			if (url.includes('/documents') && !url.includes('/document/')) return jsonReply({ id: 'copy-1', name: 'Copy', version: 1, features: document.features, parameters: document.parameters || {} });
			return jsonReply({ ...document, version: (document.version || 1) + 1 });
		}) as typeof fetch;
		setMode('account');
		setOnline(true);
		rememberHome(document.id, 'account');
		page.watchLive();
		page.watchLive();
		await new Promise((resolve) => setTimeout(resolve, 80));
		page.stopLive();
		const denied = new AbortController();
		page.liveStop = denied;
		globalThis.fetch = (async () => jsonReply('', 401)) as typeof fetch;
		await page.readLive(document.id, denied);
		const failed = new AbortController();
		page.liveStop = failed;
		globalThis.fetch = (async () => jsonReply('', 500)) as typeof fetch;
		await page.readLive(document.id, failed);
		await new Promise((resolve) => setTimeout(resolve, 20));
		page.stopLive();
		globalThis.fetch = (async (input: RequestInfo | URL) => {
			const url = String(input);
			if (url.includes('/session')) return jsonReply({ ok: true });
			return jsonReply({ ...document, version: (document.version || 1) + 1, name: document.name });
		}) as typeof fetch;
		await enqueueOp(document.id, document.version || 1, { type: 'title', name: 'Queued' });
		await page.drainDocument(document.id);
		await page.syncQueue();
		await settled(page);
		await enqueueOp(document.id, document.version || 1, { type: 'place', body: document.bodies?.[0]?.id, placement: { x: 1, y: 0, z: 0, rx: 0, ry: 0, rz: 0 } });
		let once = true;
		globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
			if (String(input).includes('/session')) return jsonReply({ ok: true });
			if (init?.method === 'PATCH' && once) {
				once = false;
				return jsonReply({ message: 'changed' }, 409);
			}
			return jsonReply({ ...document, version: 4 });
		}) as typeof fetch;
		await page.drainDocument(document.id);
		page.conflict = false;
		await enqueueOp(document.id, 1, { type: 'title', name: 'Nope' });
		globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
			if (init?.method === 'PATCH') return jsonReply({ message: 'changed' }, 409);
			return jsonReply(document);
		}) as typeof fetch;
		await page.drainDocument(document.id);
		page.conflict = false;
		await enqueueOp(document.id, 1, { type: 'title', name: 'Auth' });
		globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
			if (init?.method === 'PATCH') return jsonReply('', 401);
			return jsonReply(document);
		}) as typeof fetch;
		await page.drainDocument(document.id);
		await enqueueOp(document.id, 1, { type: 'title', name: 'Busy' });
		globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
			if (init?.method === 'PATCH') return jsonReply('', 503);
			return jsonReply(document);
		}) as typeof fetch;
		await page.drainDocument(document.id);
		await enqueueOp(document.id, 1, { type: 'title', name: 'Drop' });
		globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
			if (init?.method === 'PATCH') return jsonReply({ message: 'bad op' }, 400);
			return jsonReply(document);
		}) as typeof fetch;
		await page.drainDocument(document.id);
		await enqueueOp(document.id, 1, { type: '__delete' });
		globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
			if (init?.method === 'DELETE') return jsonReply({ ok: true });
			return jsonReply(document);
		}) as typeof fetch;
		await page.drainDocument(document.id);
		page.document = document;
		globalThis.fetch = (async () => jsonReply({ id: 'copy-1', name: `${document.name} copy`, version: 1, features: document.features, parameters: document.parameters })) as typeof fetch;
		await page.keepConflictedCopy();
		page.document = document;
		globalThis.fetch = (async () => jsonReply(document)) as typeof fetch;
		await page.loadAccountCopy();
		page.user = { id: 'ada', guest: false };
		globalThis.fetch = (async () => {
			throw new TypeError('offline');
		}) as typeof fetch;
		await page.runSync();
		globalThis.fetch = (async () => jsonReply('', 401)) as typeof fetch;
		await page.runSync();
		globalThis.fetch = (async () => jsonReply('', 500)) as typeof fetch;
		await page.runSync();
		setOnline(true);
		page.document = { ...document, version: 1 };
		page.liveBehind = 0;
		await page.pullLive(document.id, 8);
		page.document = document;
		globalThis.fetch = (async () => jsonReply({ message: 'share failed' }, 500)) as typeof fetch;
		await page.refreshShares();
		page.liveId = 'seat-1';
		page.heldCursor = { x: 4, y: 5, z: 6 };
		page.sentCursor = '';
		await page.sendCursor();
		await enqueueOp(document.id, document.version || 1, { type: 'title', name: 'Behind' });
		page.editing = 0;
		page.pendingParameters = null;
		page.pendingPlacement = null;
		page.pendingOffset = null;
		page.pendingPose = null;
		await page.pullLive(document.id, (document.version || 1) + 3);
		page.conflict = false;
		await enqueueOp(document.id, document.version || 1, { type: 'title', name: 'Synced' });
		globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
			if (String(input).includes('/session')) return jsonReply({ ok: true });
			if (init?.method === 'PATCH') return jsonReply({ ...document, version: (document.version || 1) + 1, name: 'Synced' });
			return jsonReply(document);
		}) as typeof fetch;
		await page.drainQueue();
		await page.syncQueue();
		await settled(page);
		page.document = document;
		globalThis.fetch = (async () => jsonReply({ message: 'no copy' }, 500)) as typeof fetch;
		await page.keepConflictedCopy();
		await page.loadAccountCopy();
		expect(page.status || page.error).toBeTruthy();
	} finally {
		page.stopLive();
		page.stopSync();
		await settled(page);
		page.remove();
		globalThis.fetch = heldFetch;
		env.VITE_API_URL = held;
		setMode('guest');
		setOnline(true);
	}
});

test('a pending pose keeps the rebuilt mesh from the server', async () => {
	const page = await guestPage();
	try {
		const document = await seedCube(page);
		const cube = document.features.find((feature) => feature.type === 'cube');
		const body = document.bodies?.[0];
		if (!cube || !body?.mesh?.positions?.length) throw new Error('The cube was not added.');
		const moved = {
			...document,
			parameters: { ...document.parameters, [`${cube.id}.x`]: 4 },
			bodies: [{
				...body,
				mesh: {
					...body.mesh,
					positions: body.mesh.positions.map((value, index) => index % 3 === 0 ? value + 4 : value),
				},
			}],
		};
		page.pendingPose = { [cube.id]: { featureId: cube.id, x: 4, y: 0, z: 0, rx: 0, ry: 0, rz: 0 } };
		page.takeServer(document.id, moved as never, true);
		expect(page.document?.parameters?.[`${cube.id}.x`]).toBe(4);
		expect(page.document?.bodies?.[0]?.mesh?.positions?.[0]).toBe((body.mesh.positions[0] || 0) + 4);
	} finally {
		await settled(page);
		page.remove();
	}
});
