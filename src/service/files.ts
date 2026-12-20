import { forgetHandle, handleFor, rememberHandle } from '@/service/desk';

type Picked = { file: File; handle?: FileSystemFileHandle };

/** The system file window, when this browser has it. Otherwise the caller uses its own file input. Electron hosts such as Cursor's browser refuse to read the file this window returns, so they use the input. */
export async function pickCadFile(): Promise<Picked | 'cancel' | null> {
	const picker = (window as unknown as { showOpenFilePicker?: (options: unknown) => Promise<FileSystemFileHandle[]> }).showOpenFilePicker;

	if (!picker || navigator.userAgent.includes('Electron/')) return null;
	try {
		const [handle] = await picker({
			multiple: false,
			types: [
				{ description: 'Cad part', accept: { 'application/json': ['.cad.json', '.json'] } },
				{ description: 'STL', accept: { 'model/stl': ['.stl'] } },
				{ description: 'STEP', accept: { 'application/step': ['.step', '.stp'] } },
			],
		});
		return { file: await handle.getFile(), handle };
	} catch (error) {
		if ((error as { name?: string }).name === 'AbortError') return 'cancel';
		return null;
	}
}

type SaveChoice = FileSystemFileHandle | 'same' | 'download' | 'cancel';
type PermissionedFile = FileSystemFileHandle & {
	queryPermission?: (options: { mode: 'readwrite' }) => Promise<PermissionState>;
};

const heldWriters = new Map<string, FileSystemWritableFileStream>();
const keepFile = { keepExistingData: true };

/** Write the whole file, and leave the previous bytes if the write does not finish. */
async function commitWrite(writable: FileSystemWritableFileStream, text: string): Promise<void> {
	try {
		if (!text) throw new Error('Nothing to save.');

		await writable.write(text);
		await writable.truncate(new TextEncoder().encode(text).length);
		await writable.close();
	} catch (error) {
		try {
			await writable.abort();
		} catch {
			/* The browser may already have closed the stream. */
		}
		throw error;
	}
}

/** The browser's save window. Electron hosts such as Cursor's browser empty the chosen file and then refuse to write it, so Save and Export download there. */
function savePicker(): ((options: unknown) => Promise<FileSystemFileHandle>) | undefined {

	if (navigator.userAgent.includes('Electron/')) return undefined;

	return (window as unknown as { showSaveFilePicker?: (options: unknown) => Promise<FileSystemFileHandle> }).showSaveFilePicker;
}

function gesture(): boolean {
	const activation = navigator.userActivation;
	if (!activation) return true;
	return activation.isActive;
}

function activationError(error: unknown): boolean {
	return String((error as { message?: string }).message || '').includes('User activation is required');
}

async function writePermission(handle: FileSystemFileHandle): Promise<PermissionState | 'unknown'> {
	const query = (handle as PermissionedFile).queryPermission;
	if (!query) return 'unknown';
	try {
		const state = await query.call(handle, { mode: 'readwrite' });
		return state === 'granted' || state === 'denied' ? state : 'prompt';
	} catch {
		return 'unknown';
	}
}

/** Drop a writer opened during Save when that save does not finish. */
export async function abortHeldWrite(id: string): Promise<void> {
	const writer = heldWriters.get(id);

	if (!writer) return;

	heldWriters.delete(id);
	try {
		await writer.abort();
	} catch {
		/* The browser may already have closed the stream. */
	}
}

/** Ask for a file now, while the click is still active. `fresh` always shows the save window. */
export function beginDiskSave(id: string, suggested: string, fresh: boolean): Promise<SaveChoice> {
	const picker = savePicker();
	return (async () => {
		const existing = id ? await handleFor(id) : null;
		if (!fresh && existing) {
			const state = await writePermission(existing);
			const ask = state === 'prompt';
			if (state !== 'denied' && (!ask || gesture())) {
				try {
					heldWriters.set(id, await existing.createWritable(keepFile));
					return 'same';
				} catch (error) {
					heldWriters.delete(id);
					const name = (error as { name?: string }).name;
					if (name === 'AbortError') return 'cancel';
					if (!activationError(error) && !(ask && name === 'NotAllowedError')) throw error;
				}
			}
		}
		if (!picker) return 'download';
		const options = {
			suggestedName: suggested,
			types: [{ description: 'Cad part', accept: { 'application/json': ['.cad.json'] } }],
		};
		try {
			return await picker(existing ? { ...options, startIn: existing } : options);
		} catch (error) {
			if ((error as { name?: string }).name === 'AbortError') return 'cancel';
			if (!existing) return 'download';
			try {
				return await picker(options);
			} catch (again) {
				if ((again as { name?: string }).name === 'AbortError') return 'cancel';
				return 'download';
			}
		}
	})();
}

/** Open part files while the click is still active. The first file that still needs permission can show Save changes. The rest wait for another save. */
export async function beginPartWrites(ids: string[]): Promise<Map<string, FileSystemWritableFileStream>> {
	const open = new Map<string, FileSystemWritableFileStream>();
	try {
		for (const id of ids) {
			const handle = await handleFor(id);

			if (!handle) continue;

			const state = await writePermission(handle);
			if (state === 'denied' || (state === 'prompt' && !gesture())) continue;
			try {
				open.set(id, await handle.createWritable(keepFile));
			} catch (error) {
				const name = (error as { name?: string }).name;
				if (name === 'AbortError' || name === 'NotAllowedError' || activationError(error)) continue;
				throw error;
			}
		}
	} catch (error) {
		for (const writer of open.values()) {
			try {
				await writer.abort();
			} catch {
				/* The browser may already have closed the stream. */
			}
		}
		throw error;
	}
	return open;
}

/** Write the bytes from a choice `beginDiskSave` already made. */
export async function finishDiskSave(id: string, filename: string, text: string, choice: SaveChoice): Promise<'written' | 'download' | 'cancel'> {
	if (choice === 'cancel') {
		if (id) await abortHeldWrite(id);

		return 'cancel';
	}
	if (choice === 'download') {
		downloadText(filename, text);
		return 'download';
	}
	const held = choice === 'same' && id ? heldWriters.get(id) : undefined;
	if (choice === 'same' && id) heldWriters.delete(id);
	const handle = choice === 'same' ? await handleFor(id) : choice;
	const writable = held ?? (handle ? await handle.createWritable(keepFile) : null);
	if (!writable) {
		downloadText(filename, text);
		return 'download';
	}
	await commitWrite(writable, text);
	if (id && handle) await rememberHandle(id, handle);
	return 'written';
}

export function downloadBlob(filename: string, data: BlobPart, mime: string) {
	const url = URL.createObjectURL(new Blob([data], { type: mime }));
	const link = document.createElement('a');
	link.href = url;
	link.download = filename;
	link.click();
	URL.revokeObjectURL(url);
}

export function downloadText(filename: string, text: string) {
	downloadBlob(filename, text, 'application/json');
}

export type ExportKind = { description: string; mime: string; extension: string };
export type ExportChoice = FileSystemFileHandle | 'download' | 'cancel';

function cleanExportName(filename: string): string {
	const cleaned = filename
		.trim()
		.replace(/[\\/:*?"<>|]+/g, '-')
		.replace(/^\.+/, '')
		.slice(0, 180);
	return cleaned || 'export';
}

/** Ask where to write an export while the click is still active. The window starts in the open file's folder when this browser still has that file. */
export function beginExport(id: string, suggested: string, kind: ExportKind, fallbackId = ''): Promise<ExportChoice> {
	const picker = savePicker();
	const name = cleanExportName(suggested);
	return (async () => {
		const existing = (id ? await handleFor(id) : null) || (fallbackId ? await handleFor(fallbackId) : null);
		if (!picker) return 'download';
		const extension = kind.extension.startsWith('.') ? kind.extension : `.${kind.extension}`;
		const options = {
			suggestedName: name,
			types: [{ description: kind.description, accept: { [kind.mime]: [extension] } }],
		};
		try {
			return await picker(existing ? { ...options, startIn: existing } : options);
		} catch (error) {
			if ((error as { name?: string }).name === 'AbortError') return 'cancel';
			if (!existing) return 'download';
			try {
				return await picker(options);
			} catch (again) {
				if ((again as { name?: string }).name === 'AbortError') return 'cancel';
				return 'download';
			}
		}
	})();
}

/** Write the bytes from a choice `beginExport` already made. */
export async function finishExport(filename: string, data: BlobPart, mime: string, choice: ExportChoice): Promise<'written' | 'download' | 'cancel'> {
	const name = cleanExportName(filename);
	if (choice === 'cancel') return 'cancel';
	if (choice === 'download') {
		downloadBlob(name, data, mime);
		return 'download';
	}
	const writable = await choice.createWritable();
	await writable.write(data);
	await writable.close();
	return 'written';
}

/** Remove a file the save window created when the export has nothing to write. */
export async function dropExport(choice: ExportChoice): Promise<void> {
	if (choice === 'cancel' || choice === 'download') return;
	try {
		await (choice as FileSystemFileHandle & { remove?: () => Promise<void> }).remove?.();
	} catch {
		/* The browser may keep the file when it cannot delete it. */
	}
}

/** Update a file this part was already opened from. Never asks for a new path. `blocked` means the browser would not show Save changes. */
export async function writeKnownFile(id: string, text: string): Promise<'written' | 'missing' | 'blocked'> {
	const existing = await handleFor(id);

	if (!existing) return 'missing';

	try {
		await commitWrite(await existing.createWritable(keepFile), text);
		return 'written';
	} catch (error) {
		if (activationError(error)) return 'blocked';
		throw error;
	}
}

/** Drop the saved file when a part leaves this computer. The part list is updated by the caller. */
export async function releaseFile(id: string): Promise<void> {
	const handle = await handleFor(id);
	const removable = handle as (FileSystemFileHandle & { remove?: () => Promise<void> }) | null;
	try {
		await removable?.remove?.();
	} catch {
		/* The browser may keep the file on disk when it cannot delete it. */
	}
	await forgetHandle(id);
}
