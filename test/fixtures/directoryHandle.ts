export type FileRec = { kind: 'file'; name: string; text: string; lastModified: number };
export type DirRec = { kind: 'directory'; name: string; kids: Map<string, DirRec | FileRec> };

/** A directory handle backed by a map, enough for the computer-folder calls. */
export function directory(node: DirRec): FileSystemDirectoryHandle & { kids: DirRec['kids'] } {
	const handle = {
		kind: 'directory' as const,
		name: node.name,
		kids: node.kids,
		async *entries() {
			for (const [name, child] of node.kids) yield [name, child.kind === 'directory' ? directory(child) : file(child, node.kids)] as [string, FileSystemHandle];
		},
		async getDirectoryHandle(name: string, options?: { create?: boolean }) {
			let child = node.kids.get(name);
			if (!child && options?.create) {
				child = { kind: 'directory', name, kids: new Map() };
				node.kids.set(name, child);
			}
			if (!child || child.kind !== 'directory') throw new Error(`Missing folder ${name}`);
			return directory(child);
		},
		async getFileHandle(name: string, options?: { create?: boolean }) {
			let child = node.kids.get(name);
			if (!child && options?.create) {
				child = { kind: 'file', name, text: '', lastModified: Date.now() };
				node.kids.set(name, child);
			}
			if (!child || child.kind !== 'file') throw new Error(`Missing file ${name}`);
			return file(child, node.kids);
		},
		async removeEntry(name: string) {
			node.kids.delete(name);
		},
	};
	return handle as unknown as FileSystemDirectoryHandle & { kids: DirRec['kids'] };
}

/** A file handle that can be read, written, renamed, and moved. */
export function file(node: FileRec, parent: Map<string, DirRec | FileRec>): FileSystemFileHandle {
	return {
		kind: 'file',
		name: node.name,
		getFile: async () => ({ text: async () => node.text, size: node.text.length, lastModified: node.lastModified }) as File,
		createWritable: async (options?: { keepExistingData?: boolean }) => {
			const previous = node.text;
			let text = options?.keepExistingData ? node.text : '';
			if (!options?.keepExistingData) node.text = '';
			return {
				write: async (data: string) => { text = String(data); },
				truncate: async (size: number) => { text = text.slice(0, size); },
				close: async () => { node.text = text; node.lastModified = Date.now(); },
				abort: async () => { node.text = previous; },
			};
		},
		move: async (dest: string | (FileSystemDirectoryHandle & { kids: DirRec['kids'] }), name?: string) => {
			parent.delete(node.name);
			if (typeof dest === 'string') {
				node.name = dest;
				parent.set(dest, node);
				return;
			}
			node.name = name || node.name;
			dest.kids.set(node.name, node);
		},
		remove: async () => { parent.delete(node.name); },
	} as unknown as FileSystemFileHandle;
}

