import CustomHTMLElement from 'custom-web-component';
import { html } from 'lit-html';
import { api } from '@/service/Api';
import { removePart } from '@/service/desk';
import { cadFileName, chooseComputerDirectory, computerPickFailure, diskFolderOf, diskPathFor, documentForDiskPath, forgetDiskPath, makeDiskFolder, moveDiskEntry, readDiskText, rememberDiskPath, removeDisk, removeDiskFolder, renameDiskEntry, requestCachedPermission, requestComputerPermission, useDocumentsDirectory, writeDiskText } from '@/service/disk';
import { beginDriveAccess, documentForDriveFile, driveFileFor, driveFolderFor, driveFolderName, driveFolderParent, ensureDriveHome, forgetDriveFile, knownDriveHome, makeDriveFolder, moveDriveEntry, pickDriveFile, pickDriveFolder, readDriveText, rememberDriveFile, removeDrive, removeDriveFolder, renameDriveEntry, scanDrive, writeDriveText } from '@/service/drive';
import { writeKnownFile } from '@/service/files';
import { loadDiskPart, localCall } from '@/service/localApi';
import { cloud, forgetHome, knownHome, rememberHome } from '@/service/mode';
import type { ContextItem } from '../common/context-menu';
import { cadFileJson, libraryFolders } from './workspace-lib';

/**
 * @view @component CadViewShelf
 *
 * The file library, folders, and Drive or disk browsing.
 */
export class CadShelf extends CustomHTMLElement {
	constructor() {
		super();
		this.setAttribute('data-component', 'CadViewShelf');
		this.page = null;
	}

	static template() {
		return html`<style>:host { display: none; }</style>`;
	}

	async afterComputerFolder() {
		if (this.page.filePlace === 'computer') this.page.shelf = '';
		await this.page.refreshComputer();
	}

	placeFolders() {
		if (this.page.filePlace === 'account' && this.page.user?.guest) return [];
		const source = this.page.filePlace === 'account' ? this.page.library : this.page.computerFolders;
		return libraryFolders(source || []);
	}

	partHome(id: string): 'computer' | 'account' | 'drive' {
		const marked = knownHome(id);
		if (marked) return marked;
		if (driveFileFor(id) || (this.page.driveFiles || []).some((part: { id: string }) => part.id === id)) return 'drive';
		if ((this.page.computerFiles || []).some((part: { id: string }) => part.id === id)) return 'computer';
		return 'account';
	}

	browserFolders(): { id: string; name: string; parent?: string }[] {
		const shelf = String(this.page.shelf || '');
		const source = this.page.filePlace === 'account' ? (this.page.user?.guest ? [] : (this.page.library || [])) : this.page.filePlace === 'drive' ? (this.page.driveFolders || []) : (this.page.computerFolders || []);
		return source.filter((folder: { parent?: string }) => (folder.parent || '') === shelf);
	}

	browserFiles(): { id: string; name: string; folder?: string; updated?: string; kind?: string; shared?: boolean }[] {
		const shelf = String(this.page.shelf || '');
		const source = this.page.filePlace === 'account' ? (this.page.user?.guest ? [] : (this.page.documents || [])) : this.page.filePlace === 'drive' ? (this.page.driveFiles || []) : (this.page.computerFiles || []);
		return source.filter((item: { folder?: string }) => (item.folder || '') === shelf);
	}

	browserCrumbs(): { id: string; name: string }[] {
		const shelf = String(this.page.shelf || '');
		if (this.page.filePlace === 'drive') {
			const chain: { id: string; name: string }[] = [];
			let cursor = shelf;
			const seen = new Set<string>();
			while (cursor && !seen.has(cursor)) {
				seen.add(cursor);
				const name = driveFolderName(cursor);
				if (!name) break;
				chain.unshift({ id: cursor, name });
				cursor = driveFolderParent(cursor);
			}
			return [{ id: '', name: this.page.driveRoot || 'Google Drive' }, ...chain];
		}
		if (this.page.filePlace === 'account') {
			const chain: { id: string; name: string }[] = [];
			let cursor = shelf;
			const seen = new Set<string>();
			while (cursor && !seen.has(cursor)) {
				seen.add(cursor);
				const folder = (this.page.library || []).find((item: { id: string; name: string; parent?: string }) => item.id === cursor);
				if (!folder) break;
				chain.unshift({ id: folder.id, name: folder.name });
				cursor = folder.parent || '';
			}
			return [{ id: '', name: 'Cloud account' }, ...chain];
		}
		if (!this.page.computerAbsolute) {
			const chain = [{ id: '', name: this.page.computerRoot || 'This computer' }];
			let path = '';
			for (const part of shelf.split('/').filter(Boolean)) {
				path = path ? `${path}/${part}` : part;
				chain.push({ id: path, name: part });
			}
			return chain;
		}
		const chain = [{ id: '/', name: '/' }];
		let path = '';
		for (const part of shelf.split('/').filter(Boolean)) {
			path = `${path}/${part}`;
			chain.push({ id: path, name: part });
		}
		return chain;
	}

	selectBrowserRow(id: string, directory: boolean) {
		this.page.libraryPick = id;
		this.page.libraryFolder = directory ? id : '';
		this.page.libraryMode = '';
	}

	openBrowserRow(id: string, directory: boolean) {
		if (directory) {
			this.page.browseLibrary(id);
			return;
		}
		if (this.page.fileIntent === 'save' || this.page.fileIntent === 'save-as') {
			const file = this.page.browserFiles().find((item) => item.id === id);
			if (file) this.page.saveAsName = file.name;
			void this.page.saveHere();
			return;
		}
		this.page.openLibrary(id);
	}

	browserActivate() {

		if (this.page.filePlace === 'drive' && this.page.working) return;
		const folder = this.page.browserFolders().find((item) => item.id === this.page.libraryPick);
		if (folder) {
			this.page.browseLibrary(folder.id);
			return;
		}
		if (this.page.fileIntent === 'save' || this.page.fileIntent === 'save-as') {
			if (this.page.filePlace === 'computer' && this.page.computerAccess === 'prompt') {
				void this.page.allowComputerFolder().then(() => { if (this.page.computerAccess === 'ready') return this.page.saveHere(); });
				return;
			}
			if (this.page.filePlace === 'drive' && this.page.driveAccess !== 'ready') {
				void this.page.allowDrive().then(() => { if (this.page.driveAccess === 'ready') return this.page.saveHere(); });
				return;
			}
			void this.page.saveHere();
			return;
		}
		if (this.page.libraryPick) this.page.openLibrary(String(this.page.libraryPick));
	}

	upDirectory() {
		const shelf = String(this.page.shelf || '');
		if (this.page.filePlace === 'account') {
			if (!shelf) return;
			const folder = (this.page.library || []).find((item: { id: string; parent?: string }) => item.id === shelf);
			this.page.browseLibrary(folder?.parent || '');
			return;
		}
		if (this.page.filePlace === 'drive') {
			if (!shelf) return;
			this.page.browseLibrary(driveFolderParent(shelf));
			return;
		}
		if (this.page.computerAbsolute) {
			if (!shelf || shelf === '/') return;
			this.page.browseLibrary(diskFolderOf(shelf));
			return;
		}
		if (!shelf) return;
		const bits = shelf.split('/').filter(Boolean);
		bits.pop();
		this.page.browseLibrary(bits.join('/'));
	}

	toggleLibrary(id: string) {
		const open = new Set<string>(this.page.libraryOpen || []);
		if (open.has(id)) open.delete(id);
		else open.add(id);
		this.page.libraryOpen = [...open];
	}

	revealLibrary(id: string) {
		const open = new Set<string>(this.page.libraryOpen || []);
		const folders = this.page.placeFolders();
		let cursor = id;
		const seen = new Set<string>();
		while (cursor && !seen.has(cursor)) {
			seen.add(cursor);
			open.add(cursor);
			cursor = folders.find((folder) => folder.id === cursor)?.parent || '';
		}
		this.page.libraryOpen = [...open];
	}

	rememberFolder(place: 'computer' | 'account' | 'drive', folder: string) {
		localStorage.setItem(place === 'account' ? 'cad-account-dir' : place === 'drive' ? 'cad-drive-dir' : 'cad-computer-dir', folder);
	}

	browseLibrary(id: string) {
		this.page.shelf = id;
		this.page.libraryPick = '';
		this.page.libraryFolder = '';
		this.page.libraryMode = '';
		this.page.libraryMenu = null;
		this.page.rememberFolder(this.page.filePlace === 'account' ? 'account' : this.page.filePlace === 'drive' ? 'drive' : 'computer', id);
		if (this.page.filePlace === 'drive') void this.page.refreshDrive().catch((error) => { this.page.error = (error as Error).message; });
		else if (this.page.filePlace !== 'account') void this.page.refreshComputer().catch((error) => { this.page.error = (error as Error).message; });
	}

	openLibraryMenu(event: MouseEvent, kind: 'part' | 'folder' | 'place', id: string) {
		event.preventDefault();
		event.stopPropagation();
		if (kind === 'part') {
			this.page.libraryPick = id;
			this.page.libraryFolder = '';
		} else if (kind === 'folder') {
			this.page.libraryFolder = id;
			this.page.libraryPick = '';
		} else {
			this.page.libraryFolder = '';
			this.page.libraryPick = '';
		}
		if (kind !== 'place') this.page.libraryMode = '';
		this.page.libraryMenu = { x: event.clientX, y: event.clientY, kind, id };
	}

	libraryMenuItems(): ContextItem[] {
		const menu = this.page.libraryMenu as { kind?: string; id?: string } | null;
		if (!menu) return [];
		if (menu.kind === 'place') return (this.page.filePlace === 'account' && !cloud()) || (this.page.filePlace === 'computer' && this.page.computerAccess !== 'ready') || (this.page.filePlace === 'drive' && this.page.driveAccess !== 'ready') ? [] : [{ id: 'new-folder', label: 'New folder' }];
		if (menu.kind === 'folder') return [
			{ id: 'open-folder', label: 'Open' },
			{ id: 'new-folder', label: 'New folder' },
			{ id: 'rename-folder', label: 'Rename' },
			{ id: 'delete-folder', label: 'Delete' },
		];
		const part = (this.page.filePlace === 'account' && !this.page.user?.guest ? this.page.documents : this.page.filePlace === 'drive' ? this.page.driveFiles || [] : this.page.computerFiles || []).find((item: { id: string; folder?: string }) => item.id === menu.id);
		const folders = this.page.browserFolders();
		const moves: ContextItem[] = [
			{ id: 'move:none', label: this.page.filePlace === 'account' ? 'Cloud account' : this.page.filePlace === 'drive' ? 'Google Drive' : 'Home', disabled: !part?.folder },
			...folders.map((folder) => ({ id: `move:${folder.id}`, label: folder.name, disabled: folder.id === part?.folder })),
		].filter((item) => !item.disabled);
		return [
			{ id: 'open', label: 'Open' },
			{ id: 'rename', label: 'Rename' },
			{ id: 'duplicate', label: 'Duplicate' },
			{ id: 'delete', label: 'Delete' },
			...(moves.length ? [{ id: 'move', label: 'Move to folder', children: moves }] : []),
		];
	}

	actLibrary(id: string) {
		this.page.libraryMenu = null;
		if (id === 'open' && this.page.libraryPick) this.page.openBrowserRow(String(this.page.libraryPick), false);
		else if (id === 'rename') this.page.startLibrary('rename');
		else if (id === 'duplicate') void this.page.duplicateLibrary();
		else if (id === 'delete') this.page.libraryMode = 'delete';
		else if (id === 'new-folder') this.page.startLibrary('folder');
		else if (id === 'open-folder') this.page.browseLibrary(String(this.page.libraryFolder || ''));
		else if (id === 'rename-folder') this.page.startLibrary('rename-folder');
		else if (id === 'delete-folder') this.page.libraryMode = 'delete-folder';
		else if (id === 'copy-account') void this.page.copyToAccount(String(this.page.libraryPick || ''));
		else if (id === 'move-account') this.page.libraryMode = 'move-account';
		else if (id === 'copy-computer') void this.page.copyToComputer(String(this.page.libraryPick || ''));
		else if (id === 'move-computer') this.page.libraryMode = 'move-computer';
		else if (id.startsWith('move:')) void this.page.moveLibrary(id.slice(5));
	}

	libraryNameKey(event: KeyboardEvent) {
		if (event.key === 'Enter') {
			event.preventDefault();
			event.stopPropagation();
			void this.page.commitLibrary();
		}
		if (event.key === 'Escape') {
			event.preventDefault();
			event.stopPropagation();
			this.page.libraryMode = '';
		}
	}

	diskFile(id: string) {
		return (this.page.computerFiles || []).some((file: { id: string }) => file.id === id);
	}

	driveFile(id: string) {
		return (this.page.driveFiles || []).some((file: { id: string }) => file.id === id);
	}

	openLibrary(id: string) {
		if (this.page.fileIntent === 'save' || this.page.fileIntent === 'save-as') {
			this.page.libraryPick = id;
			return;
		}
		this.page.rememberOpened(id);
		if (this.page.inserting) {
			void this.page.insertPart(id);
			return;
		}
		if (this.page.driveFile(id) || this.page.filePlace === 'drive') {
			this.page.chooser = false;
			void this.page.trackFile('Opening…', async () => {
				const created = await this.page.openDrive(id);
				this.page.adopt(created);
			}).catch((error) => { this.page.error = (error as Error).message; });
			return;
		}
		if (this.page.diskFile(id)) {
			this.page.chooser = false;
			void this.page.trackFile('Opening…', async () => {
				const created = await this.page.openDisk(id);
				this.page.adopt(created);
			}).catch((error) => { this.page.error = (error as Error).message; });
			return;
		}
		rememberHome(id, this.page.filePlace === 'account' && !this.page.user?.guest ? 'account' : 'computer');
		this.page.chooser = false;
		void this.page.openTab(id);
	}

	rememberOpened(id: string) {
		if (this.page.filePlace === 'account') {
			const part = (this.page.documents || []).find((item: { id: string; folder?: string }) => item.id === id);
			this.page.rememberFolder('account', part?.folder || String(this.page.shelf || ''));
			return;
		}
		if (this.page.filePlace === 'drive') {
			const part = (this.page.driveFiles || []).find((item: { id: string; folder?: string }) => item.id === id);
			this.page.rememberFolder('drive', part?.folder || String(this.page.shelf || ''));
			return;
		}
		this.page.rememberFolder('computer', this.page.diskFile(id) ? diskFolderOf(id) : String(this.page.shelf || ''));
	}

	async openDisk(path: string) {
		const text = await readDiskText(path);

		if (!text.trim()) throw new Error('That file is empty.');

		const created = await loadDiskPart(cadFileJson(text));
		rememberHome(created.id, 'computer');
		rememberDiskPath(created.id, path);
		return created;
	}

	async refreshDrive() {
		const started = !this.page.working;
		if (started) this.page.markWorking('Loading Google Drive…');
		try {
			const home = ensureDriveHome();
			this.page.driveRoot = home.name;
			const listed = await scanDrive(String(this.page.shelf || ''));

			if (!listed) return;
			this.page.driveAccess = listed.access;
			this.page.driveFiles = listed.access === 'ready' ? listed.files : [];
			this.page.driveFolders = listed.access === 'ready' ? listed.folders : [];
		} finally {
			if (started) this.page.clearWorking();
		}
	}

	async openDrive(fileId: string) {
		const created = await loadDiskPart(JSON.parse(await readDriveText(fileId)));
		const listed = (this.page.driveFiles || []).find((item: { id: string; folder?: string }) => item.id === fileId);
		rememberHome(created.id, 'drive');
		rememberDriveFile(created.id, fileId, listed?.folder || String(this.page.shelf || ''));
		return created;
	}

	async chooseDriveFolder() {
		this.page.error = '';
		this.page.pickingDrive = true;
		try {
			const access = await beginDriveAccess();
			if (access === 'cancel') return;
			const picked = await pickDriveFolder();
			if (picked === 'cancel') return;
			localStorage.setItem('cad-drive-dir', '');
			if (this.page.filePlace === 'drive') this.page.shelf = '';
			await this.page.refreshDrive();
		} catch (error) {
			this.page.error = (error as Error).message;
		} finally {
			this.page.pickingDrive = false;
		}
	}

	async allowDrive() {
		this.page.error = '';
		try {
			const access = await beginDriveAccess();
			if (access === 'cancel') return;
			await this.page.refreshDrive();
		} catch (error) {
			this.page.error = (error as Error).message;
		}
	}

	driveWhere(folder = ''): string {
		const home = this.page.driveRoot || knownDriveHome()?.name || 'Google Drive';
		const name = folder ? driveFolderName(folder) : '';
		return name ? `${home} / ${name}` : home;
	}

	async chooseComputerFolder() {
		this.page.error = '';
		this.page.pickingFolder = true;
		const picked = await chooseComputerDirectory();
		this.page.pickingFolder = false;
		if (picked === 'cancel') return;
		if (!picked) {
			this.page.error = computerPickFailure() || 'The folder window did not open.';
			return;
		}
		localStorage.setItem('cad-computer-dir', '');
		if (this.page.filePlace === 'computer') this.page.shelf = '';
		await this.page.refreshComputer();
	}

	async allowComputerFolder() {
		this.page.error = '';
		const allowed = await requestComputerPermission().catch(() => false);
		if (!allowed) {
			this.page.error = `Allow Cad to open ${this.page.computerRoot}.`;
			return;
		}
		await this.page.refreshComputer();
	}

	async useDocumentsFolder() {
		this.page.error = '';
		const opened = await useDocumentsDirectory();
		if (!opened) {
			this.page.error = 'Documents could not be opened.';
			return;
		}
		localStorage.setItem('cad-computer-dir', '');
		if (this.page.filePlace === 'computer') this.page.shelf = '';
		await this.page.refreshComputer();
	}

	startLibrary(mode: string) {
		this.page.libraryMenu = null;
		if (mode === 'rename') {
			const listed = this.page.filePlace === 'account' && !this.page.user?.guest ? this.page.documents : this.page.filePlace === 'drive' ? this.page.driveFiles : this.page.filePlace === 'all' ? [...(this.page.computerFiles || []), ...(this.page.documents || [])] : this.page.computerFiles;
			const item = (listed || []).find((part: { id: string; name: string }) => part.id === this.page.libraryPick);
			if (!item) return;
			this.page.libraryDraft = item.name;
		} else if (mode === 'rename-folder') {
			const folders = this.page.filePlace === 'account' && !this.page.user?.guest ? this.page.library : this.page.filePlace === 'drive' ? this.page.driveFolders : this.page.computerFolders;
			const folder = (folders || []).find((item: { id: string; name: string }) => item.id === (this.page.libraryFolder || this.page.shelf));
			if (!folder) return;
			this.page.libraryFolder = folder.id;
			this.page.libraryDraft = folder.name;
		} else if (mode === 'folder') {
			this.page.libraryDraft = 'Folder';
			this.page.libraryParent = String(this.page.shelf || '');
		}
		this.page.libraryMode = mode;
	}

	async commitLibrary() {

		if (this.page.filePlace === 'drive' && this.page.working) return;
		const name = String(this.page.libraryDraft || '').trim();
		const mode = String(this.page.libraryMode || '');
		try {
			if (mode === 'folder') {
				const parent = String(this.page.libraryParent || '');
				if (this.page.filePlace === 'computer') {
					const created = await makeDiskFolder(parent, name || 'Folder');
					await this.page.refreshComputer();
					this.page.libraryFolder = created;
					this.page.revealLibrary(created);
				} else if (this.page.filePlace === 'drive') {
					await this.page.trackFile('Creating folder…', async () => {
						const created = await makeDriveFolder(parent, name || 'Folder');
						await this.page.refreshDrive();
						this.page.libraryFolder = created;
						this.page.revealLibrary(created);
					});
				} else {
					const created = await this.page.fileApi('/library', { method: 'POST', body: { name: name || 'Folder', ...(parent ? { parent } : {}) } });
					await this.page.refreshOpenPlace();
					this.page.libraryFolder = created.id;
				}
				this.page.libraryParent = '';
			} else if (mode === 'rename-folder' && (this.page.libraryFolder || this.page.shelf)) {
				const id = String(this.page.libraryFolder || this.page.shelf);
				if (this.page.filePlace === 'computer') {
					const renamed = await renameDiskEntry(id, name || 'Folder', false);
					if (this.page.shelf === id) this.page.shelf = renamed;
					this.page.libraryFolder = renamed;
					await this.page.refreshComputer();
				} else if (this.page.filePlace === 'drive') {
					await renameDriveEntry(id, name || 'Folder', false);
					this.page.libraryFolder = id;
					await this.page.refreshDrive();
				} else {
					await this.page.fileApi('/library/' + id, { method: 'PATCH', body: { name: name || 'Folder' } });
					await this.page.refreshOpenPlace();
				}
			} else if (mode === 'rename' && this.page.libraryPick) {
				await this.page.renameLibrary(this.page.libraryPick, name);
			}
			this.page.libraryMode = '';
		} catch (error) {
			this.page.error = (error as Error).message;
		}
	}

	async fileApi(path: string, options: { method?: string; body?: unknown } = {}) {
		const library = path.startsWith('/library');
		const match = /^\/document\/([^/?]+)/.exec(path.split('?')[0]);
		const id = match ? decodeURIComponent(match[1]) : '';
		const account = library ? this.page.filePlace === 'account' : id ? this.page.partHome(id) === 'account' : this.page.filePlace === 'account';
		if (account && !this.page.user?.guest) return api(path, options);
		return localCall(path, options, 'guest');
	}

	async refreshOpenPlace() {
		if (this.page.filePlace === 'drive') {
			await this.page.refreshDrive();
			return;
		}
		if (this.page.filePlace !== 'computer' && !this.page.user?.guest) await this.page.refreshDocuments();
		if (this.page.filePlace !== 'account') await this.page.refreshComputer();
	}

	choosePlace(place: 'all' | 'computer' | 'account') {
		const next = place === 'account' ? 'account' : 'computer';
		const grant = next === 'computer' ? this.page.homeFolderGrant() : null;
		this.page.filePlace = next;
		this.page.shelf = localStorage.getItem(next === 'account' ? 'cad-account-dir' : 'cad-computer-dir') || '';
		this.page.libraryPick = '';
		this.page.libraryFolder = '';
		this.page.libraryMode = '';
		this.page.libraryMenu = null;
		this.page.error = '';
		if (next === 'account' && !this.page.user?.guest) void this.page.refreshDocuments().catch((error) => { this.page.error = (error as Error).message; });
		if (next === 'computer') void this.page.refreshComputer().catch((error) => { this.page.error = (error as Error).message; });
		this.page.afterGrant(grant);
	}

	afterGrant(grant: Promise<unknown> | null) {
		if (!grant) return;
		void grant.then(() => this.page.refreshComputer()).catch((error) => { this.page.error = (error as Error).message; });
	}

	openManager(intent: 'open' | 'save-as', place?: 'computer' | 'account') {
		const home = this.page.document ? (knownHome(this.page.document.id) || (this.page.user?.guest ? 'computer' : 'account')) : 'computer';
		const next = place || (intent === 'open' || home !== 'account' ? 'computer' : 'account');
		this.page.afterGrant(next === 'computer' ? this.page.homeFolderGrant() : null);
		return this.page.showFiles(intent);
	}

	async showDriveFiles(intent: 'open' | 'save' | 'save-as') {
		if (intent !== 'open') this.page.inserting = false;
		this.page.fileIntent = intent;
		this.page.naming = false;
		this.page.error = '';
		this.page.libraryMode = '';
		this.page.libraryMenu = null;
		this.page.libraryPick = '';
		this.page.libraryFolder = '';
		this.page.filePlace = 'drive';
		this.page.shelf = localStorage.getItem('cad-drive-dir') || '';
		if ((intent === 'save' || intent === 'save-as') && this.page.document) this.page.saveAsName = intent === 'save-as' ? `${this.page.document.name} copy` : this.page.document.name;
		this.page.chooser = true;
		try {
			const access = await beginDriveAccess();
			if (access === 'cancel') {
				this.page.chooser = false;
				return;
			}
			ensureDriveHome();
			await this.page.refreshDrive();
		} catch (error) {
			this.page.error = (error as Error).message;
		}
	}

	async pickDriveOpen() {
		try {
			const access = await beginDriveAccess();
			if (access === 'cancel') return;
			const picked = await pickDriveFile();
			if (picked === 'cancel') return;
			this.page.chooser = false;
			await this.page.trackFile('Opening…', async () => {
				const created = await this.page.openDrive(picked.id);
				this.page.adopt(created);
			});
		} catch (error) {
			this.page.error = (error as Error).message;
		}
	}

	async showFiles(intent: 'open' | 'save' | 'save-as') {
		if (intent !== 'open') this.page.inserting = false;
		this.page.fileIntent = intent;
		this.page.naming = false;
		this.page.error = '';
		this.page.libraryMode = '';
		this.page.libraryMenu = null;
		this.page.libraryPick = '';
		this.page.libraryFolder = '';
		this.page.filePlace = 'account';
		const remembered = localStorage.getItem('cad-account-dir');
		this.page.shelf = remembered || '';
		if ((intent === 'save' || intent === 'save-as') && this.page.document) this.page.saveAsName = intent === 'save-as' ? `${this.page.document.name} copy` : this.page.document.name;
		this.page.chooser = true;
		try {
			await this.page.refreshComputer();
			if (!this.page.user?.guest) await this.page.refreshDocuments();
		} catch (error) {
			this.page.error = (error as Error).message;
		}
	}

	async renameLibrary(id: string, name: string) {
		if (!name) return;
		if (this.page.diskFile(id)) {
			const renamed = await renameDiskEntry(id, name, true);
			this.page.libraryPick = renamed;
			const linked = documentForDiskPath(renamed);
			if (linked) this.page.renameFile(name, linked, { disk: false });
			await this.page.refreshComputer();
			return;
		}
		if (this.page.driveFile(id) || this.page.filePlace === 'drive') {
			await renameDriveEntry(id, name, true);
			const linked = documentForDriveFile(id);
			if (linked) this.page.renameFile(name, linked, { disk: false });
			await this.page.refreshDrive();
			return;
		}
		this.page.renameFile(name, id, { disk: false });
		if (this.page.document?.id !== id && knownHome(id) === 'account') {
			const current = await this.page.fileApi('/document/' + id + '?mesh=0');
			await this.page.fileApi('/document/' + id, { method: 'PATCH', body: { version: current.version, op: { type: 'title', name } } });
		}
		await this.page.refreshOpenPlace();
	}

	async duplicateLibrary() {
		const id = String(this.page.libraryPick || '');
		const listed = this.page.filePlace === 'account' && !this.page.user?.guest ? this.page.documents : this.page.filePlace === 'drive' ? this.page.driveFiles : this.page.filePlace === 'all' ? [...(this.page.computerFiles || []), ...(this.page.documents || [])] : this.page.computerFiles;
		const item = (listed || []).find((part: { id: string; name: string; folder?: string }) => part.id === id);
		if (!item) return;
		try {
			if (this.page.driveFile(id) || this.page.filePlace === 'drive') {
				const parsed = JSON.parse(await readDriveText(id)) as { name?: string; document?: { id?: string; name?: string } };
				const copyName = `${item.name} copy`;
				if (parsed.document) {
					parsed.document.id = crypto.randomUUID();
					parsed.document.name = copyName;
				}
				parsed.name = copyName;
				const file = await writeDriveText(item.folder || '', copyName, JSON.stringify(parsed, null, 2));
				await this.page.refreshDrive();
				this.page.libraryPick = file;
				this.page.status = `Duplicated ${copyName}`;
				return;
			}
			if (this.page.diskFile(id)) {
				const parsed = JSON.parse(await readDiskText(id)) as { name?: string; document?: { id?: string; name?: string } };
				const copyName = `${item.name} copy`;
				if (parsed.document) {
					parsed.document.id = crypto.randomUUID();
					parsed.document.name = copyName;
				}
				parsed.name = copyName;
				const path = await writeDiskText(item.folder || '', copyName, JSON.stringify(parsed, null, 2));
				await this.page.refreshComputer();
				this.page.libraryPick = path;
				this.page.status = `Duplicated ${copyName}`;
				return;
			}
			const created = await this.page.fileApi('/document/' + id + '/copy', { method: 'POST', body: { name: `${item.name} copy` } });
			rememberHome(created.id, this.page.partHome(id));
			await this.page.refreshOpenPlace();
			this.page.libraryPick = created.id;
			this.page.status = `Duplicated ${created.name}`;
		} catch (error) {
			this.page.error = (error as Error).message;
		}
	}

	async closeLinked(ids: string[]) {
		for (const partId of ids) {
			forgetHome(partId);
			await removePart('guest', partId);
			if ((this.page.tabs || []).some((tab: { id: string }) => tab.id === partId)) await this.page.closeTab(partId, true);
		}
	}

	async deleteLibrary() {
		const id = String(this.page.libraryPick || '');
		if (!id) return;
		if (this.page.libraryMode !== 'delete') {
			this.page.libraryMode = 'delete';
			return;
		}
		try {
			if (this.page.diskFile(id)) {
				await removeDisk(id);
				await this.page.closeLinked(forgetDiskPath(id));
				this.page.libraryMode = '';
				this.page.libraryPick = '';
				await this.page.refreshComputer();
				this.page.status = 'Deleted the part from this computer';
				return;
			}
			if (this.page.driveFile(id) || this.page.filePlace === 'drive') {
				await removeDrive(id);
				const linked = documentForDriveFile(id);
				if (linked) {
					forgetDriveFile(linked);
					await this.page.closeLinked([linked]);
				}
				this.page.libraryMode = '';
				this.page.libraryPick = '';
				await this.page.refreshDrive();
				this.page.status = 'Deleted the part from Google Drive';
				return;
			}
			const computer = this.page.partHome(id) !== 'account' || !!this.page.user?.guest;
			await this.page.fileApi('/document/' + id, { method: 'DELETE' });
			forgetHome(id);
			this.page.libraryMode = '';
			this.page.libraryPick = '';
			if ((this.page.tabs || []).some((tab: { id: string }) => tab.id === id)) await this.page.closeTab(id, true);
			await this.page.refreshOpenPlace();
			this.page.status = computer ? 'Deleted the part from this computer' : 'Deleted the part from your account';
		} catch (error) {
			this.page.error = (error as Error).message;
		}
	}

	async deleteShelf() {
		const id = String(this.page.libraryFolder || this.page.shelf || '');
		if (!id || this.page.libraryMode !== 'delete-folder') return;
		try {
			const parent = this.page.placeFolders().find((folder) => folder.id === id)?.parent || '';
			if (this.page.filePlace === 'computer') {
				await this.page.closeLinked(await removeDiskFolder(id));
				if (this.page.shelf === id || String(this.page.shelf || '').startsWith(`${id}/`)) this.page.shelf = parent;
			} else if (this.page.filePlace === 'drive') {
				await this.page.closeLinked(await removeDriveFolder(id));
				if (this.page.shelf === id) this.page.shelf = parent;
			} else {
				await this.page.fileApi('/library/' + id, { method: 'DELETE' });
				if (this.page.shelf === id) this.page.shelf = parent;
			}
			this.page.libraryFolder = '';
			this.page.libraryMode = '';
			await this.page.refreshOpenPlace();
		} catch (error) {
			this.page.error = (error as Error).message;
		}
	}

	async moveLibrary(folder: string) {
		const id = String(this.page.libraryPick || '');
		if (!id || !folder) return;
		try {
			if (this.page.diskFile(id)) {
				const moved = await moveDiskEntry(id, folder === 'none' ? '' : folder);
				this.page.libraryPick = moved;
				await this.page.refreshComputer();
				return;
			}
			if (this.page.driveFile(id) || this.page.filePlace === 'drive') {
				await moveDriveEntry(id, folder === 'none' ? '' : folder);
				const linked = documentForDriveFile(id);
				if (linked) rememberDriveFile(linked, id, folder === 'none' ? '' : folder);
				await this.page.refreshDrive();
				return;
			}
			await this.page.fileApi('/document/' + id + '/folder', { method: 'POST', body: { folder: folder === 'none' ? '' : folder } });
			await this.page.refreshOpenPlace();
		} catch (error) {
			this.page.error = (error as Error).message;
		}
	}

	async persistDiskName(id: string, name: string) {
		try {
			let path = diskPathFor(id);
			const text = await this.page.localPartText(id, name);
			if (await writeKnownFile(id, text)) {
				const handlePath = diskPathFor(id);
				if (handlePath && handlePath.split('/').pop() !== cadFileName(name) && this.page.computerAccess === 'ready') {
					try {
						path = await renameDiskEntry(handlePath, name, true);
						rememberDiskPath(id, path);
					} catch {
						/* The handle write already stored the new title inside the file. */
					}
				}
				return;
			}
			if (!path || this.page.computerAccess !== 'ready') return;
			if (path.split('/').pop() !== cadFileName(name)) path = await renameDiskEntry(path, name, true);
			path = await writeDiskText(diskFolderOf(path), name, text);
			rememberDiskPath(id, path);
			void this.page.refreshComputer().catch(() => undefined);
		} catch (error) {
			this.page.error = (error as Error).message;
		}
	}

	async persistDriveName(id: string, name: string) {
		try {
			const file = driveFileFor(id);
			if (!file) return;
			const text = await this.page.localPartText(id, name);
			await writeDriveText(driveFolderFor(id), name, text, file);
			await renameDriveEntry(file, name, true);
			void this.page.refreshDrive().catch(() => undefined);
		} catch (error) {
			this.page.error = (error as Error).message;
		}
	}

	homeFolderGrant(): Promise<unknown> | null {
		if (this.page.computerAccess !== 'prompt') return null;
		return requestCachedPermission();
	}

	computerWhere(folder = ''): string {
		if (folder.startsWith('/')) return folder;
		if (folder) return `${this.page.computerRoot || 'This computer'} / ${folder}`;
		return this.page.computerRoot || 'This computer';
	}
}

if (!customElements.get('cad-shelf')) customElements.define('cad-shelf', CadShelf);
