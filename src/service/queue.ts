import { openDB, type DBSchema } from 'idb';

export type QueuedOp = {
	id?: number;
	documentId: string;
	version: number;
	op: { type: string; [key: string]: unknown };
	at: number;
};

interface EditLog extends DBSchema {
	queue: {
		key: number;
		value: QueuedOp;
		indexes: { 'by-document': string };
	};
}

const database = openDB<EditLog>('cad-edits', 1, {
	upgrade(db) {
		const store = db.createObjectStore('queue', { keyPath: 'id', autoIncrement: true });
		store.createIndex('by-document', 'documentId');
	},
});

export async function enqueueOp(documentId: string, version: number, op: QueuedOp['op']): Promise<number> {
	const db = await database;
	return db.add('queue', { documentId, version, op, at: Date.now() });
}

export async function queuedOps(documentId: string): Promise<QueuedOp[]> {
	const db = await database;
	const rows = await db.getAllFromIndex('queue', 'by-document', documentId);
	return rows.sort((a, b) => (a.id || 0) - (b.id || 0));
}

export async function dropOp(id: number): Promise<void> {
	const db = await database;
	await db.delete('queue', id);
}

export async function queuedDocumentIds(): Promise<string[]> {
	const db = await database;
	const rows = await db.getAll('queue');
	return [...new Set(rows.map((row) => row.documentId))];
}

export async function dropDocumentOps(documentId: string): Promise<void> {
	const rows = await queuedOps(documentId);
	for (const row of rows) {
		if (row.id) await dropOp(row.id);
	}
}
