import CustomHTMLElement from 'custom-web-component';
import { html } from 'lit-html';
import { cadFileName } from '@/service/disk';
import { driveFolderName, driveFolderParent } from '@/service/drive';
import { hideTip, showTip } from '@/library/tip';
import type { ContextItem } from '../common/context-menu';
import '../common/context-menu';
import '../common/sheet';

type Folder = { id: string; name: string; parent?: string };
type Part = { id: string; name: string; folder?: string; updated?: string; kind?: string; shared?: boolean };

/** Folders in the folder that is open. */
function foldersIn(source: Folder[], shelf: string): Folder[] {
	return source.filter((folder) => (folder.parent || '') === shelf);
}

/** Parts in the folder that is open. */
function filesIn(source: Part[], shelf: string): Part[] {
	return source.filter((item) => (item.folder || '') === shelf);
}

/** The path from the home folder to the folder that is open. */
function crumbsOf(place: string, shelf: string, folders: Folder[], computerRoot: string, computerAbsolute: boolean, driveRoot: string): { id: string; name: string }[] {
	if (place === 'drive') {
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
		return [{ id: '', name: driveRoot || 'Google Drive' }, ...chain];
	}
	if (place === 'account') {
		const chain: { id: string; name: string }[] = [];
		let cursor = shelf;
		const seen = new Set<string>();
		while (cursor && !seen.has(cursor)) {
			seen.add(cursor);
			const folder = folders.find((item) => item.id === cursor);
			if (!folder) break;
			chain.unshift({ id: folder.id, name: folder.name });
			cursor = folder.parent || '';
		}
		return [{ id: '', name: 'Cloud account' }, ...chain];
	}
	if (!computerAbsolute) {
		const chain = [{ id: '', name: computerRoot || 'This computer' }];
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

/** When a part was last saved. */
function partWhen(value?: string): string {
	if (!value) return '';
	const date = new Date(value);
	if (Number.isNaN(date.getTime())) return '';
	const time = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
	const now = new Date();
	if (date.toDateString() === now.toDateString()) return `Today, ${time}`;
	const yesterday = new Date(now);
	yesterday.setDate(now.getDate() - 1);
	if (date.toDateString() === yesterday.toDateString()) return `Yesterday, ${time}`;
	const day = date.toLocaleDateString([], { day: 'numeric', month: 'short', year: date.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
	return `${day}, ${time}`;
}

/**
 * @view @component CadViewFileBrowser
 *
 * Open, save, or insert a part from this computer, Google Drive, or the account.
 */
class CadFileBrowser extends CustomHTMLElement {
	constructor() {
		super();
		this.setAttribute('data-component', 'CadViewFileBrowser');
		this.inserting = false;
		this.fileIntent = 'open';
		this.filePlace = 'computer';
		this.shelf = '';
		this.library = [];
		this.documents = [];
		this.computerFiles = [];
		this.computerFolders = [];
		this.computerRoot = '';
		this.computerAbsolute = false;
		this.computerAccess = '';
		this.driveFiles = [];
		this.driveFolders = [];
		this.driveRoot = '';
		this.driveAccess = '';
		this.libraryPick = '';
		this.libraryFolder = '';
		this.libraryParent = '';
		this.libraryDraft = '';
		this.libraryMode = '';
		this.libraryMenu = null;
		this.saveAsName = '';
		this.error = '';
		this.guest = true;
		this.cloud = false;
		this.working = false;
		this.workingLabel = '';
		this.assemblyId = '';
	}

	static get observedProperties() {
		return ['inserting', 'fileIntent', 'filePlace', 'shelf', 'library', 'documents', 'computerFiles', 'computerFolders', 'computerRoot', 'computerAbsolute', 'computerAccess', 'driveFiles', 'driveFolders', 'driveRoot', 'driveAccess', 'libraryPick', 'libraryFolder', 'libraryParent', 'libraryDraft', 'libraryMode', 'libraryMenu', 'saveAsName', 'error', 'guest', 'cloud', 'working', 'workingLabel', 'assemblyId'];
	}

	static template(this: CadFileBrowser) {
		const shelf = String(this.shelf || '');
		const directories = this.browserFolders();
		const shown = this.browserFiles().filter((item) => !(this.inserting && (item.kind === 'assembly' || item.id === this.assemblyId)));
		const picked = shown.find((item) => item.id === this.libraryPick);
		const folderTarget = directories.find((folder) => folder.id === this.libraryFolder) || directories.find((folder) => folder.id === this.libraryPick);
		const mode = String(this.libraryMode || '');
		const naming = (kind: 'part' | 'folder', id: string) => (kind === 'part' ? mode === 'rename' && id === this.libraryPick : mode === 'rename-folder' && id === this.libraryFolder);
		const nameField = (label: string) => html`<input class="library-name" aria-label=${label} .value=${this.libraryDraft || ''} @click=${(event: Event) => event.stopPropagation()} @input=${(event: Event) => this.draft((event.target as HTMLInputElement).value)} @keydown=${(event: KeyboardEvent) => this.nameKey(event)} />`;
		const pendingParent = mode === 'folder' ? String(this.libraryParent || '') : '';
		const nested = folderTarget ? (this.library || []).some((folder: Folder) => folder.parent === folderTarget.id) : false;
		const saving = this.fileIntent === 'save' || this.fileIntent === 'save-as';
		const title = this.inserting ? 'Insert part' : saving ? 'Save as' : 'Open';
		const folderSelected = directories.some((folder) => folder.id === this.libraryPick);
		const crumbs = this.browserCrumbs();
		const canMakeFolder = this.filePlace === 'drive' || (!this.guest && this.cloud);
		const actionLabel = folderSelected || !saving ? 'Open' : 'Save';
		const driveBusy = this.filePlace === 'drive' && !!this.working;
		const actionDisabled = driveBusy || (folderSelected ? false : saving ? (this.filePlace !== 'drive' && !!this.guest) : !picked);
		const where = this.filePlace === 'drive' ? 'Google Drive' : this.filePlace === 'computer' ? 'this computer' : 'your account';
		return html`
			<style>
				:host { display: contents; }
				.browser-bar { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
				.browser-bar strong { font-size: 16px; }
				.browser-title { display: flex; align-items: center; gap: 10px; min-width: 0; }
				.browser-title .busy { display: flex; align-items: center; gap: 8px; min-width: 0; color: var(--cad-muted); font-size: 13px; font-weight: 400; }
				.busy-mark { flex: none; width: 14px; height: 14px; border: 2px solid color-mix(in srgb, var(--cad-accent) 35%, var(--cad-border)); border-top-color: var(--cad-accent); border-radius: 50%; animation: cad-drive-spin 0.7s linear infinite; }
				@keyframes cad-drive-spin { to { transform: rotate(360deg); } }
				@media (prefers-reduced-motion: reduce) { .busy-mark { animation: none; } }
				.browser-tools { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; }
				.browser-tools button { background: var(--cad-hover); color: var(--cad-text); border: 1px solid var(--cad-border); border-radius: 4px; padding: 6px 10px; font: inherit; cursor: pointer; }
				.browser-tools button.quiet { background: transparent; }
				.location { display: flex; align-items: center; gap: 8px; min-width: 0; }
				.location .up { flex: none; height: 32px; padding: 0 10px; background: var(--cad-hover); color: var(--cad-text); border: 1px solid var(--cad-border); border-radius: 4px; font: inherit; cursor: pointer; }
				.location .up:disabled { opacity: 0.4; cursor: default; }
				.crumbs { display: flex; flex-wrap: wrap; align-items: center; gap: 2px; min-width: 0; }
				.crumbs button { background: transparent; color: var(--cad-text); border: 0; border-radius: 4px; padding: 4px 6px; font: inherit; cursor: pointer; }
				.crumbs button:hover, .crumbs button.on { background: var(--cad-hover); }
				.crumbs .sep { color: var(--cad-muted); }
				p { margin: 0; color: var(--cad-muted); font-size: 13px; }
				p.problem { color: var(--cad-error); }
				p.confirm { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
				p.confirm button { background: var(--cad-hover); color: var(--cad-text); border: 1px solid var(--cad-border); border-radius: 4px; padding: 4px 8px; font: inherit; cursor: pointer; }
				p.confirm button.quiet { background: transparent; }
				.browser { display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; min-height: 320px; }
				.files { min-height: 280px; max-height: 420px; overflow: auto; border: 1px solid var(--cad-line); border-radius: 6px; }
				.files .head, .file { display: grid; grid-template-columns: minmax(0, 1fr) 168px; gap: 12px; align-items: center; width: 100%; padding: 7px 10px; box-sizing: border-box; text-align: left; }
				.files .head { position: sticky; top: 0; background: var(--cad-panel); color: var(--cad-muted); font-size: 12px; border-bottom: 1px solid var(--cad-line); }
				.file { background: transparent; color: var(--cad-text); border: 0; font: inherit; cursor: pointer; }
				.file:hover, .file.on { background: var(--cad-hover); }
				.file.dir .name { font-weight: 600; }
				.file .name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
				.file .when { color: var(--cad-muted); font-size: 12px; }
				.files .empty { margin: 0; padding: 16px 10px; }
				.files input.library-name { width: 100%; box-sizing: border-box; background: var(--cad-inset); color: var(--cad-text); border: 1px solid var(--cad-accent); border-radius: 4px; padding: 4px 6px; font: inherit; }
				.save-row { display: flex; gap: 8px; align-items: center; justify-content: flex-end; }
				.save-row input, .save-row button { box-sizing: border-box; height: 38px; }
				.save-row input { flex: 1; min-width: 0; background: var(--cad-inset); color: var(--cad-text); border: 1px solid var(--cad-border); border-radius: 4px; padding: 8px; font: inherit; }
				.save-row button { flex: none; background: var(--cad-hover); color: var(--cad-text); border: 1px solid var(--cad-border); border-radius: 4px; padding: 0 12px; font: inherit; cursor: pointer; white-space: nowrap; }
				.save-row button:disabled { opacity: 0.45; cursor: default; }
			</style>
			<cad-sheet .label=${title} .kind=${'library'} @close=${() => this.close()}>
				<div class="browser-bar">
					<div class="browser-title">
						<strong>${title}</strong>
						${driveBusy ? html`<span class="busy" role="status"><span class="busy-mark" aria-hidden="true"></span>${this.workingLabel || 'Working…'}</span>` : ''}
					</div>
					<div class="browser-tools">
						${canMakeFolder ? html`<button class="quiet" type="button" ?disabled=${driveBusy} @click=${() => this.emit('new-folder')}>New folder</button>` : ''}
						${this.filePlace === 'drive' && !saving ? html`<button class="quiet" type="button" @click=${() => this.emit('pick-drive')}>Choose file</button>` : ''}
					</div>
				</div>
				<div class="location">
					<button class="up" type="button" ?disabled=${!shelf} @click=${() => this.emit('up')}>Up</button>
					<div class="crumbs" @pointerenter=${(event: PointerEvent) => showTip(event.currentTarget as HTMLElement, this.filePlace === 'drive' ? (this.driveRoot || 'Google Drive') : this.filePlace === 'computer' ? (this.computerRoot || 'This computer') : 'Cloud account')} @pointerleave=${() => hideTip()}>
						${crumbs.map((crumb, index) => html`${index ? html`<span class="sep">›</span>` : ''}<button type="button" class=${crumb.id === shelf ? 'on' : ''} @click=${() => this.browse(crumb.id)}>${crumb.name}</button>`)}
					</div>
				</div>
				${this.error ? html`<p class="problem" role="alert">${this.error}</p>` : ''}
				${mode === 'delete' && picked ? html`<p class="confirm">Delete ${picked.name}? This removes it from ${where}. <button type="button" @click=${() => this.emit('delete')}>Delete</button><button class="quiet" type="button" @click=${() => this.emit('cancel-mode')}>Cancel</button></p>` : ''}
				${this.filePlace === 'drive' && this.driveAccess !== 'ready' ? html`<p class="confirm">Sign in to Google Drive to see this folder. <button type="button" @click=${() => this.emit('allow-drive')}>Sign in</button></p>` : ''}
				${this.filePlace === 'drive' && saving ? html`<p class="confirm">Saving in ${this.driveRoot || 'My Drive'}. <button type="button" ?disabled=${driveBusy} @click=${() => this.emit('choose-drive')}>Choose folder</button></p>` : ''}
				${mode === 'delete-folder' && folderTarget ? html`<p class="confirm">Delete ${folderTarget.name}? Parts in it go back to the folder above.${nested ? ' Folders inside it move up.' : ''} <button type="button" @click=${() => this.emit('delete-folder')}>Delete folder</button><button class="quiet" type="button" @click=${() => this.emit('cancel-mode')}>Cancel</button></p>` : ''}
				${mode === 'replace' ? html`<p class="confirm">${cadFileName(String(this.saveAsName || ''))} is already in this folder. Replace it? <button type="button" @click=${() => this.emit('replace')}>Replace</button><button class="quiet" type="button" @click=${() => this.emit('cancel-mode')}>Cancel</button></p>` : ''}
				<div class="browser cloud" @contextmenu=${(event: MouseEvent) => { event.preventDefault(); if ((event.target as HTMLElement).closest?.('.files')) return; this.menu(event, 'place', ''); }}>
					<div class="files" @contextmenu=${(event: MouseEvent) => this.menu(event, 'place', '')}>
						<div class="head"><span>Name</span><span>Modified</span></div>
						${mode === 'folder' && pendingParent === shelf ? html`<div class="file dir on"><span class="name">${nameField('Folder name')}</span><span class="when">Folder</span></div>` : ''}
						${directories.map((folder) => html`
							<button type="button" class=${folder.id === this.libraryPick ? 'file dir on' : 'file dir'} @click=${() => this.select(folder.id, true)} @dblclick=${() => this.browse(folder.id)} @contextmenu=${(event: MouseEvent) => this.menu(event, 'folder', folder.id)} @keydown=${(event: KeyboardEvent) => { if (event.key === 'Enter' && !naming('folder', folder.id)) { event.preventDefault(); event.stopPropagation(); this.browse(folder.id); } }}>
								<span class="name">${naming('folder', folder.id) ? nameField('Folder name') : folder.name}</span>
								<span class="when">Folder</span>
							</button>
						`)}
						${shown.map((item) => html`
							<button type="button" class=${item.id === this.libraryPick ? 'file on' : 'file'} @click=${() => this.select(item.id, false)} @dblclick=${() => this.open(item.id, false)} @contextmenu=${(event: MouseEvent) => this.menu(event, 'part', item.id)} @keydown=${(event: KeyboardEvent) => { if (event.key === 'Enter' && !naming('part', item.id)) { event.preventDefault(); event.stopPropagation(); this.open(item.id, false); } }}>
								<span class="name">${naming('part', item.id) ? nameField('Part name') : item.shared ? `${item.name} · shared` : item.name}</span>
								<span class="when">${partWhen(item.updated)}</span>
							</button>
						`)}
						${!directories.length && !shown.length ? html`<p class="empty">This folder is empty.</p>` : ''}
					</div>
				</div>
				<div class="save-row">
					${saving && !this.inserting ? html`<input aria-label="File name" .value=${this.saveAsName || ''} @input=${(event: Event) => this.saveName((event.target as HTMLInputElement).value)} @keydown=${(event: KeyboardEvent) => { if (event.key === 'Enter') { event.preventDefault(); this.emit('activate'); } }} />` : ''}
					<button type="button" ?disabled=${actionDisabled} @click=${() => this.emit('activate')}>${actionLabel}</button>
					<button type="button" @click=${() => this.close()}>Close</button>
				</div>
			</cad-sheet>
			<cad-context-menu .open=${!!this.libraryMenu} .x=${this.libraryMenu?.x || 0} .y=${this.libraryMenu?.y || 0} .items=${this.menuItems()} @pick=${(event: CustomEvent) => this.emit('act', { id: String(event.detail.id || '') })} @close=${() => this.emit('menu-close')}></cad-context-menu>
		`;
	}

	propertyChanged() {
		this.updateTemplate();
	}

	templateUpdated() {
		const input = this.shadowRoot?.querySelector('input.library-name') as HTMLInputElement | null;
		if (!input || input.dataset.ready) return;
		input.dataset.ready = '1';
		input.focus();
		input.select();
	}

	/** Folders in the open folder. */
	browserFolders(): Folder[] {
		const shelf = String(this.shelf || '');
		const source = this.filePlace === 'account' ? (this.guest ? [] : (this.library || [])) : this.filePlace === 'drive' ? (this.driveFolders || []) : (this.computerFolders || []);
		return foldersIn(source, shelf);
	}

	/** Parts in the open folder. */
	browserFiles(): Part[] {
		const shelf = String(this.shelf || '');
		const source = this.filePlace === 'account' ? (this.guest ? [] : (this.documents || [])) : this.filePlace === 'drive' ? (this.driveFiles || []) : (this.computerFiles || []);
		return filesIn(source, shelf);
	}

	/** The path shown above the listing. */
	browserCrumbs(): { id: string; name: string }[] {
		const folders = this.filePlace === 'account' ? (this.library || []) : this.filePlace === 'drive' ? (this.driveFolders || []) : (this.computerFolders || []);
		return crumbsOf(String(this.filePlace || ''), String(this.shelf || ''), folders, String(this.computerRoot || ''), !!this.computerAbsolute, String(this.driveRoot || ''));
	}

	/** Items for the open context menu. */
	menuItems(): ContextItem[] {
		const menu = this.libraryMenu as { kind?: string; id?: string } | null;
		if (!menu) return [];
		if (menu.kind === 'place') return (this.filePlace === 'account' && !this.cloud) || (this.filePlace === 'computer' && this.computerAccess !== 'ready') || (this.filePlace === 'drive' && this.driveAccess !== 'ready') ? [] : [{ id: 'new-folder', label: 'New folder' }];
		if (menu.kind === 'folder') return [
			{ id: 'open-folder', label: 'Open' },
			{ id: 'new-folder', label: 'New folder' },
			{ id: 'rename-folder', label: 'Rename' },
			{ id: 'delete-folder', label: 'Delete' },
		];
		const listed = this.filePlace === 'account' && !this.guest ? this.documents : this.filePlace === 'drive' ? this.driveFiles || [] : this.computerFiles || [];
		const part = (listed || []).find((item: Part) => item.id === menu.id);
		const folders = this.browserFolders();
		const moves: ContextItem[] = [
			{ id: 'move:none', label: this.filePlace === 'account' ? 'Cloud account' : this.filePlace === 'drive' ? 'Google Drive' : 'Home', disabled: !part?.folder },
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

	/** Tell the workspace about a browser action. */
	emit(name: string, detail?: Record<string, unknown>) {
		this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true }));
	}

	/** Close the file browser. */
	close() {
		this.emit('close');
	}

	/** Open this folder. */
	browse(id: string) {
		this.emit('browse', { id });
	}

	/** Select a folder or a part. */
	select(id: string, directory: boolean) {
		this.emit('select', { id, directory });
	}

	/** Open a folder, or open or save the chosen part. */
	open(id: string, directory: boolean) {
		this.emit('open', { id, directory });
	}

	/** Remember the name being typed. */
	draft(value: string) {
		this.emit('draft', { value });
	}

	/** Remember the save name. */
	saveName(value: string) {
		this.emit('save-name', { value });
	}

	/** Finish or cancel a rename. */
	nameKey(event: KeyboardEvent) {
		this.emit('name-key', { key: event.key });
		if (event.key === 'Enter' || event.key === 'Escape') {
			event.preventDefault();
			event.stopPropagation();
		}
	}

	/** Open the context menu for a part, a folder, or the listing. */
	menu(event: MouseEvent, kind: 'part' | 'folder' | 'place', id: string) {
		event.preventDefault();
		event.stopPropagation();
		this.emit('menu', { x: event.clientX, y: event.clientY, kind, id });
	}
}

if (!customElements.get('cad-file-browser')) customElements.define('cad-file-browser', CadFileBrowser);
