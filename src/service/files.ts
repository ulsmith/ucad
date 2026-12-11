import { forgetHandle, handleFor, rememberHandle } from '@/service/desk';

type Picked = { file: File; handle?: FileSystemFileHandle };

/** The system file window, when this browser has it. Otherwise the caller uses its own file input. */
export async function pickCadFile(): Promise<Picked | 'cancel' | null> {
	const picker = (window as unknown as { showOpenFilePicker?: (options: unknown) => Promise<FileSystemFileHandle[]> }).showOpenFilePicker;
	if (!picker) return null;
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

function savePicker(): ((options: unknown) => Promise<FileSystemFileHandle>) | undefined {
	return (window as unknown as { showSaveFilePicker?: (options: unknown) => Promise<FileSystemFileHandle> }).showSaveFilePicker;
}

async function allowWrite(handle: FileSystemFileHandle): Promise<boolean> {
	const ask = (handle as FileSystemFileHandle & { requestPermission?: (options: { mode: 'readwrite' }) => Promise<PermissionState> }).requestPermission;
	if (!ask) return true;
	try {
		return (await ask.call(handle, { mode: 'readwrite' })) === 'granted';
	} catch {
		return false;
	}
}

/** Ask for a file now, while the click is still active. `fresh` always shows the save window. */
export function beginDiskSave(id: string, suggested: string, fresh: boolean): Promise<SaveChoice> {
	const picker = savePicker();
	return (async () => {
		const existing = id ? await handleFor(id) : null;
		if (!fresh && existing && await allowWrite(existing)) return 'same';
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

/** Write the bytes from a choice `beginDiskSave` already made. */
export async function finishDiskSave(id: string, filename: string, text: string, choice: SaveChoice): Promise<'written' | 'download' | 'cancel'> {
	if (choice === 'cancel') return 'cancel';
	if (choice === 'download') {
		downloadText(filename, text);
		return 'download';
	}
	const handle = choice === 'same' ? await handleFor(id) : choice;
	if (!handle) {
		downloadText(filename, text);
		return 'download';
	}
	const writable = await handle.createWritable();
	await writable.write(text);
	await writable.close();
	if (id) await rememberHandle(id, handle);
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
	const cleaned = filename.trim().replace(/[\\/:*?"<>|]+/g, '-').replace(/^\.+/, '').slice(0, 180);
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

/** Update a file this part was already opened from. Never asks for a new path. */
export async function writeKnownFile(id: string, text: string): Promise<boolean> {
	const existing = await handleFor(id);
	if (!existing) return false;
	const writable = await existing.createWritable();
	await writable.write(text);
	await writable.close();
	return true;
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
