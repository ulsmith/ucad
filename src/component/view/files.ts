import CustomHTMLElement from 'custom-web-component';
import { html } from 'lit-html';
import { api, apiBuffer, apiNetwork } from '@/service/Api';
import { handleFor, listSummaries, noteNetwork, readPart, rememberHandle } from '@/service/desk';
import { cadFileName, diskChild, diskFolderOf, diskPathFor, documentForDiskPath, forgetDiskPath, knownDiskBytes, moveDiskEntry, readDiskBytes, readDiskText, rememberDiskPath, removeDisk, renameDiskEntry, scanComputer, writeDiskText } from '@/service/disk';
import { beginDriveAccess, driveConfigured, driveFileFor, driveFolderFor, ensureDriveHome, ensureDriveScripts, rememberDriveFile, writeDriveText } from '@/service/drive';
import { abortHeldWrite, beginDiskSave, finishDiskSave, pickCadFile, writeKnownFile } from '@/service/files';
import { loadDiskPart, localCall } from '@/service/localApi';
import { apiConfigured, cloud, forgetHome, isDirty, knownHome, markDirty, markSaved, rememberHome } from '@/service/mode';
import { unpackMeshes } from '@/kernel/meshPack';
import { CadDocument } from '@/types/document';
import { attachMeshes, cadFileJson, readOpenTabs, writeOpenTabs, readRecent, rememberRecent, assemblySolids, formatBytes, partWhen } from './workspace-lib';

/**
 * @view @component CadViewFiles
 *
 * Open, save, tabs, and the parts on this computer.
 */
export class CadFiles extends CustomHTMLElement {
	constructor() {
		super();
		this.setAttribute('data-component', 'CadViewFiles');
		this.page = null;
		this.closeQueue = [];
		this.closeKeep = '';
	}

	static template() {
		return html`<style>:host { display: none; }</style>`;
	}

	async openWorkspace() {
		if (driveConfigured()) void ensureDriveScripts().catch(() => undefined);
		void this.page.refreshComputer().catch(() => undefined);
		await this.page.refreshDocuments();
		const saved = readOpenTabs(this.page.user?.id || 'guest');
		if (saved?.tabs.length) await this.page.restoreTabs(saved.tabs, saved.active);
		else if (saved) {
			this.page.document = null;
			this.page.tabs = [];
			this.page.releaseView();
			this.page.status = 'No part open';
		} else {
			const last = readRecent().find((item) => !(knownHome(item.id) === 'account' && this.page.user?.guest));
			if (!(await this.page.restoreOpenPart(last?.id || ''))) {
				this.page.document = null;
				this.page.tabs = [];
				this.page.releaseView();
				this.page.storeTabs();
				this.page.status = last?.id ? `Could not open ${last.name}.` : 'No part open';
			}
		}
		void this.page.warmKernel();
		this.page.scheduleSync();
	}

	async restoreTabs(tabs: { id: string; name: string }[], active: string) {
		return this.page.trackFile('Opening…', () => this.page.restoreTabsNow(tabs, active));
	}

	/** Show the saved tabs at once, then load the active part first and the rest after. */
	async restoreTabsNow(tabs: { id: string; name: string }[], active: string) {
		const pending = tabs.filter((tab) => tab.id);
		this.page.tabs = pending.map((tab) => ({ id: tab.id, name: tab.name }));
		this.page.loadingTabs = pending.map((tab) => tab.id);
		this.page.failedTabs = [];
		const loaded = new Map<string, CadDocument>();
		const failed: string[] = [];
		let skippedCloud = false;
		let shown = this.page.document?.id || '';
		const sequence = [...pending];
		const activeAt = sequence.findIndex((tab) => tab.id === active);
		if (activeAt > 0) sequence.unshift(...sequence.splice(activeAt, 1));
		try {
			for (const tab of sequence) {
				if (knownHome(tab.id) === 'account' && this.page.user?.guest) {
					skippedCloud = true;
					this.dropLoadingTab(tab.id);
					continue;
				}
				const document = await this.page.fetchOpenPart(tab.id);
				if (document) {
					loaded.set(tab.id, document);
					this.page.rememberKind(tab.id, document.kind);
					this.page.tabs = (this.page.tabs || []).map((item: { id: string; name: string }) => item.id === tab.id ? { id: tab.id, name: document.name || tab.name } : item);
					const current = this.page.document?.id || '';
					if ((!current || current === shown) && (!current || tab.id === active)) {
						this.page.adopt(document);
						shown = document.id;
					}
					this.clearTabFailed(tab.id);
				} else if (knownHome(tab.id) === 'account' && this.page.user?.guest) {
					skippedCloud = true;
					this.dropLoadingTab(tab.id);
				} else {
					failed.push(tab.name || 'Part');
					this.markTabFailed(tab.id);
				}
				this.clearTabLoading(tab.id);
			}
		} finally {
			this.page.loadingTabs = [];
		}
		const opened = pending.filter((tab) => loaded.has(tab.id));
		this.page.tabs = (this.page.tabs || []).map((tab: { id: string; name: string }) => ({ id: tab.id, name: loaded.get(tab.id)?.name || tab.name }));
		if (!opened.length) {
			if (this.page.document && this.page.document.id !== shown) {
				this.page.storeTabs();

				return;
			}
			this.page.document = null;
			this.page.releaseView();
			this.page.storeTabs();
			this.page.status = skippedCloud && !failed.length ? 'Sign in to open a cloud part.' : failed.length ? `Could not open ${failed[0]}.` : 'No part open';

			return;
		}
		const show = loaded.get(active) || loaded.get(opened[opened.length - 1].id);
		if (show && (!this.page.document || this.page.document.id === shown)) this.page.adopt(show);
		this.page.storeTabs();
		if (!loaded.has(active) && skippedCloud && knownHome(active) === 'account') this.page.status = 'Sign in to open a cloud part.';
		else if (failed.length === 1) this.page.status = `Could not open ${failed[0]}.`;
		else if (failed.length) this.page.status = `Could not open ${failed.length} parts.`;
	}

	/** Drop a tab that could not be restored, and clear its spinner. */
	dropLoadingTab(id: string) {
		this.page.tabs = (this.page.tabs || []).filter((tab: { id: string }) => tab.id !== id);
		this.clearTabLoading(id);
	}

	/** Mark a tab as loading so the strip can show a spinner. */
	markTabLoading(id: string) {

		if (!id) return;

		const loading = [...(this.page.loadingTabs || [])] as string[];

		if (loading.includes(id)) return;

		this.page.loadingTabs = [...loading, id];
	}

	/** Clear the spinner on one tab. */
	clearTabLoading(id: string) {
		this.page.loadingTabs = ((this.page.loadingTabs || []) as string[]).filter((item) => item !== id);
	}

	/** Keep a tab that could not be opened, and mark it on the strip. */
	markTabFailed(id: string) {

		if (!id) return;

		const failed = [...(this.page.failedTabs || [])] as string[];

		if (failed.includes(id)) return;

		this.page.failedTabs = [...failed, id];
	}

	/** Clear the error mark on one tab. */
	clearTabFailed(id: string) {
		this.page.failedTabs = ((this.page.failedTabs || []) as string[]).filter((item) => item !== id);
	}

	async restoreOpenPart(id: string): Promise<boolean> {
		return this.page.trackFile('Opening…', async () => {
			const document = await this.page.fetchOpenPart(id);
			if (!document) return false;
			this.page.adopt(document);
			return this.page.document?.id === id;
		});
	}

	async fetchOpenPart(id: string): Promise<CadDocument | null> {
		if (!id) return null;
		const home = await this.page.ensureHome(id);
		if (home === 'account' && this.page.user?.guest) return null;
		if (!home) return null;
		try {
			if (home === 'computer') return await this.page.loadComputerPart(id);
			if (home === 'drive') return await this.page.loadDrivePart(id);
			const opened = await this.page.loadPart(id) as CadDocument;
			return opened?.id === id ? opened : null;
		} catch {
			return null;
		}
	}

	async ensureHome(id: string): Promise<'computer' | 'account' | 'drive' | null> {
		const marked = knownHome(id);
		if (marked) return marked;
		if (diskPathFor(id)) {
			rememberHome(id, 'computer');
			return 'computer';
		}
		if (driveFileFor(id)) {
			rememberHome(id, 'drive');
			return 'drive';
		}
		if ((await readPart('guest', id))?.document) {
			rememberHome(id, 'computer');
			return 'computer';
		}
		if (!this.page.user?.guest && (this.page.documents || []).some((item: { id: string }) => item.id === id)) {
			rememberHome(id, 'account');
			return 'account';
		}
		return null;
	}

	/** Open a computer part from its file when that file still has this id, otherwise from the copy stored here. */
	async loadComputerPart(id: string): Promise<CadDocument | null> {
		const path = diskPathFor(id);
		if (path) {
			try {
				const opened = await this.page.openDisk(path);

				if (opened?.id === id) return opened;
			} catch {
				/* The copy stored on this computer can still open the tab. */
			}
		}
		const handle = await handleFor(id);
		if (handle?.kind === 'file') {
			try {
				const text = await (await handle.getFile()).text();

				if (!text.trim()) throw new Error('That file is empty.');

				const created = await loadDiskPart(cadFileJson(text));
				rememberHome(created.id, 'computer');
				await rememberHandle(created.id, handle);

				if (created.id === id) return created;
			} catch {
				/* The copy stored on this computer can still open the tab. */
			}
		}
		try {
			const opened = await this.page.loadPart(id) as CadDocument;
			return opened?.id === id ? opened : null;
		} catch {
			return null;
		}
	}

	async loadDrivePart(id: string): Promise<CadDocument | null> {
		const file = driveFileFor(id);
		if (file) {
			const opened = await this.page.openDrive(file);
			return opened?.id === id ? opened : null;
		}
		try {
			const opened = await this.page.loadPart(id) as CadDocument;
			return opened?.id === id ? opened : null;
		} catch {
			return null;
		}
	}

	async refreshDocuments() {
		if (this.page.user?.guest) {
			this.page.documents = await listSummaries('guest');
		} else {
			const listed = await api('/documents');
			this.page.documents = listed.documents || [];
			this.page.library = listed.folders || [];
		}
		await this.page.resolveSources();
	}

	async refreshComputer() {
		const scan = (this.page.computerScan || 0) + 1;
		this.page.computerScan = scan;
		const browsing = !!this.page.chooser && this.page.filePlace === 'computer';
		const remembered = localStorage.getItem('cad-computer-dir') || '';
		const folder = browsing ? String(this.page.shelf || '') : remembered;
		let listed;
		try {
			listed = await scanComputer(folder);
		} catch (error) {
			if ((error as { name?: string }).name !== 'NotFoundError' || !folder) throw error;
			if (browsing) this.page.shelf = '';
			localStorage.setItem('cad-computer-dir', '');
			listed = await scanComputer('');
		}
		if (scan !== this.page.computerScan) return;
		if (!listed) {
			this.page.computerRoot = '';
			this.page.computerDocuments = '';
			this.page.computerAbsolute = false;
			this.page.computerKind = '';
			this.page.computerAccess = 'unsupported';
			this.page.computerFiles = [];
			this.page.computerFolders = [];
			return;
		}
		this.page.computerDocuments = listed.documents || '';
		this.page.computerAbsolute = listed.here.startsWith('/') || listed.path.startsWith('/');
		this.page.computerRoot = listed.path || listed.name;
		this.page.computerKind = listed.kind;
		if (browsing && listed.here && this.page.shelf !== listed.here) {
			this.page.shelf = listed.here;
			localStorage.setItem('cad-computer-dir', listed.here);
		}
		this.page.computerAccess = listed.access === 'ready' ? 'ready' : listed.access === 'denied' ? 'denied' : 'prompt';
		this.page.computerFiles = listed.access === 'ready' ? listed.files : [];
		this.page.computerFolders = listed.access === 'ready' ? listed.folders : [];
	}

	/** Show a tab. An already open part comes from the copy on this computer, so unsaved work stays. */
	async openTab(id: string, keep: boolean = false) {

		if (!id) return;

		if (!keep && id === this.page.document?.id) return;
		this.markTabLoading(id);
		return this.page.trackFile('Opening…', async () => {
			try {
				if (this.page.document && this.page.document.id !== id) await this.page.flushWork();
				const home = await this.page.ensureHome(id);
				if (home === 'account' && this.page.user?.guest) {
					this.page.error = 'Sign in to open a cloud part.';
					this.markTabFailed(id);
					return;
				}
				try {
					const held = (this.page.tabs || []).some((tab: { id: string }) => tab.id === id);
					if (held) {
						const stored = await readPart(home === 'account' ? 'account' : 'guest', id);
						if (stored?.document?.id === id) {
							this.page.adopt(stored.document as CadDocument);
							this.clearTabFailed(id);

							return;
						}
					}
					if (home === 'computer') {
						const opened = await this.page.loadComputerPart(id);
						if (!opened) throw new Error('That part could not be opened.');
						this.page.adopt(opened);
						this.clearTabFailed(id);
						return;
					}
					if (home === 'drive') {
						const opened = await this.page.loadDrivePart(id);
						if (!opened) throw new Error('That part could not be opened.');
						this.page.adopt(opened);
						this.clearTabFailed(id);
						return;
					}
					if (home !== 'account') throw new Error('That part could not be opened.');
					this.page.adopt(await this.page.loadPart(id));
					this.clearTabFailed(id);
				} catch (error) {
					this.page.error = (error as Error).message;
					this.markTabFailed(id);
				}
			} finally {
				this.clearTabLoading(id);
			}
		});
	}

	async loadPart(id: string) {
		const [document, buffer] = await Promise.all([
			api('/document/' + id + '?mesh=0'),
			apiBuffer('/document/' + id + '/mesh').catch(() => null),
		]);
		if (buffer instanceof ArrayBuffer) {
			try {
				const attached = attachMeshes(document as CadDocument, unpackMeshes(buffer));
				if (assemblySolids(attached)) return attached;
			} catch {
				/* A bad mesh payload falls through to the stored document. */
			}
		}
		return api('/document/' + id);
	}

	documentTabs() {
		const loading = new Set<string>(this.page.loadingTabs || []);
		const failed = new Set<string>(this.page.failedTabs || []);
		return (this.page.tabs || []).map((tab: { id: string; name: string }) => ({ ...tab, ...this.page.tabMark(tab.id), kind: this.page.tabKind(tab.id), loading: loading.has(tab.id), failed: failed.has(tab.id) }));
	}

	rememberKind(id: string, kind?: string) {
		if (!id) return;
		this.page.kinds = { ...(this.page.kinds || {}), [id]: kind === 'assembly' ? 'assembly' : 'part' };
	}

	tabKind(id: string): 'part' | 'assembly' {
		if (this.page.document?.id === id) return this.page.document.kind === 'assembly' ? 'assembly' : 'part';
		const remembered = (this.page.kinds || {})[id];
		if (remembered === 'assembly' || remembered === 'part') return remembered;
		const listed = (this.page.documents || []).find((item: { id: string; kind?: string }) => item.id === id);
		return listed?.kind === 'assembly' ? 'assembly' : 'part';
	}

	tabMark(id: string): { place: 'cloud' | 'disk' | 'drive'; where: string; dirty: boolean } {
		const dirty = !!id && isDirty(id);
		const home = knownHome(id);
		const path = diskPathFor(id);
		if (home === 'account') return { place: 'cloud', where: 'Cloud account', dirty };
		if (home === 'drive' || driveFileFor(id)) {
			if (!home && driveFileFor(id)) rememberHome(id, 'drive');
			return { place: 'drive', where: this.page.driveWhere(driveFolderFor(id)), dirty };
		}
		if (home === 'computer' || path) {
			if (!home && path) rememberHome(id, 'computer');
			return { place: 'disk', where: path ? this.page.computerWhere(diskFolderOf(path)) : (this.page.computerRoot || 'This computer'), dirty };
		}
		const listed = (this.page.documents || []).some((item: { id: string }) => item.id === id);
		if (listed && !this.page.user?.guest) {
			rememberHome(id, 'account');
			return { place: 'cloud', where: 'Cloud account', dirty };
		}
		return { place: 'disk', where: this.page.computerRoot || 'This computer', dirty };
	}

	touchPart() {
		const id = this.page.document?.id || '';
		if (!id || isDirty(id)) return;
		markDirty(id);
		this.page.tabs = (this.page.tabs || []).map((tab: { id: string; name: string }) => ({ ...tab }));
	}

	noteSaved(id: string) {
		markSaved(id);
		this.page.tabs = (this.page.tabs || []).map((tab: { id: string; name: string }) => ({ ...tab }));
	}

	adopt(document: CadDocument) {
		if (this.page.document && this.page.document.id !== document.id) this.page.dropPosePreview();
		this.page.ghostStamp = (this.page.ghostStamp || 0) + 1;
		clearTimeout(this.page.ghostTimer);
		const tabs = [...(this.page.tabs || [])];
		const index = tabs.findIndex((tab) => tab.id === document.id);
		this.page.rememberKind(document.id, document.kind);
		if (index >= 0) tabs[index] = { id: document.id, name: document.name };
		else tabs.push({ id: document.id, name: document.name });
		this.page.tabs = tabs;
		this.clearTabFailed(document.id);
		this.page.document = document;
		this.page.recent = rememberRecent(document.id, document.name);
		this.page.storeTabs();
		this.page.error = '';
		this.page.tool = 'select';
		this.page.face = '';
		this.page.faceStart = null;
		this.page.faceTriangle = null;
		this.page.selected = '';
		this.page.picked = [];
		this.page.compoundPick = '';
		this.page.compoundAnchor = '';
		this.page.edgeMarks = [];
		this.page.stopEdge();
		this.page.activeBody = '';
		this.page.stopMove();
		this.page.applyShown(document);
		this.page.previewId = '';
		this.page.ghosts = [];
		this.page.shownParts = [];
		this.page.ghostCache = new Map();
		this.page.partials = [];
		this.page.sketchId = '';
		this.page.sketching = false;
		this.page.measuring = false;
		this.page.measurePoints = [];
		this.page.measureText = '';
		this.page.selection = { points: [], entities: [] };
		if (this.page.panelOpen('section')) this.page.armSection();
		this.page.revision += 1;
		this.page.status = this.page.kernelNote();
		void this.page.refreshShares();
		this.page.watchLive();
		if (document.kind === 'assembly') void this.page.refreshDocuments().finally(() => { void this.page.rememberPartTrees(); });
		else {
			void this.page.rememberPartTrees();
			void this.page.warmPart();
		}
	}

	applyShown(document: CadDocument) {
		this.page.revealed = [...(document.revealed || [])];
		this.page.concealed = [...(document.concealed || [])];
		this.page.folded = [...(document.folded || [])];
	}

	/** Close a tab, asking first when it has unsaved changes. */
	async closeTab(id: string, sure = false) {
		if (!sure && id && isDirty(id)) {
			this.page.closeAsk = id;

			return;
		}
		const batch = !!(this.closeQueue || []).length || !!this.closeKeep;
		await this.page.trackFile('Closing…', () => this.page.closeTabNow(id));

		if (!batch) return;
		this.closeQueue = (this.closeQueue || []).filter((item: string) => item !== id);
		await this.page.trackFile('Closing…', () => this.drainCloseQueue());
	}

	/** Remove a tab and open the kept tab, or the last remaining tab. */
	async closeTabNow(id: string) {
		if (this.page.closeAsk === id) this.page.closeAsk = '';
		const tabs = (this.page.tabs || []).filter((tab) => tab.id !== id);
		this.page.tabs = tabs;
		this.clearTabFailed(id);
		this.clearTabLoading(id);
		if (this.page.document?.id !== id) {
			this.page.storeTabs();

			return;
		}
		await this.page.flushWork();

		if (this.page.document?.id !== id) return;
		this.page.dropPosePreview();
		this.page.stopMotion();
		this.page.document = null;
		this.page.releaseView();
		if (tabs.length) {
			const keep = this.closeKeep && tabs.some((tab: { id: string }) => tab.id === this.closeKeep) ? this.closeKeep : tabs[tabs.length - 1].id;
			await this.page.openTab(keep, true);
			if (!this.page.document) this.page.storeTabs();
		} else {
			this.page.storeTabs();
			this.page.status = 'No part open';
			this.page.watchLive();
		}
	}

	/** Close every tab except the one that was right-clicked. */
	async closeOtherTabs(id: string) {

		if (!id || !(this.page.tabs || []).some((tab: { id: string }) => tab.id === id)) return;

		this.closeKeep = id;
		await this.closeTabs((this.page.tabs || []).filter((tab: { id: string }) => tab.id !== id).map((tab: { id: string }) => tab.id));
	}

	/** Close every open tab. */
	async closeAllTabs() {
		this.closeKeep = '';
		await this.closeTabs((this.page.tabs || []).map((tab: { id: string }) => tab.id));
	}

	/** Close the listed tabs, asking once for each unsaved part. */
	async closeTabs(ids: string[]) {
		if (!ids.length) {
			await this.finishCloseKeep();

			return;
		}
		const active = this.page.document?.id || '';
		const dirty = ids.filter((item) => isDirty(item));
		const clean = ids.filter((item) => !isDirty(item));
		this.closeQueue = [...dirty.filter((item) => item !== active), ...dirty.filter((item) => item === active), ...clean.filter((item) => item !== active), ...clean.filter((item) => item === active)];
		await this.page.trackFile('Closing…', () => this.drainCloseQueue());
	}

	/** Close the next queued tab, or ask when that tab is unsaved. */
	async drainCloseQueue() {
		while ((this.closeQueue || []).length) {
			const id = this.closeQueue[0];
			if (!(this.page.tabs || []).some((tab: { id: string }) => tab.id === id)) {
				this.closeQueue.shift();
				continue;
			}
			if (isDirty(id)) {
				this.page.closeAsk = id;

				return;
			}
			this.closeQueue.shift();
			await this.closeTabNow(id);
		}
		await this.finishCloseKeep();
	}

	/** After Close others, show the tab that was kept. */
	async finishCloseKeep() {
		const keep = this.closeKeep;
		this.closeKeep = '';
		this.closeQueue = [];

		if (!keep || this.page.document?.id === keep) return;

		if (!(this.page.tabs || []).some((tab: { id: string }) => tab.id === keep)) return;

		await this.page.openTab(keep, true);
	}

	/** Leave the unsaved tab open and stop a Close others or Close all run. */
	dismissCloseAsk() {
		this.page.closeAsk = '';
		this.closeQueue = [];
		this.closeKeep = '';
	}

	closeAskName(): string {
		const id = String(this.page.closeAsk || '');
		const tab = (this.page.tabs || []).find((item: { id: string; name?: string }) => item.id === id);
		return tab?.name || 'This part';
	}

	releaseView() {
		this.page.ghostStamp = (this.page.ghostStamp || 0) + 1;
		clearTimeout(this.page.ghostTimer);
		clearTimeout(this.page.partialTimer);
		this.page.ghosts = [];
		this.page.shownParts = [];
		this.page.partials = [];
		this.page.previewId = '';
		this.page.picked = [];
		this.page.selected = '';
		this.page.compoundPick = '';
		this.page.compoundAnchor = '';
		this.page.face = '';
		this.page.faceStart = null;
		this.page.faceTriangle = null;
		this.page.edgeMarks = [];
		this.page.edgePick = '';
		this.page.sketchId = '';
		this.page.sketching = false;
		this.page.measuring = false;
		this.page.measurePoints = [];
		this.page.measureText = '';
		this.page.revision += 1;
	}

	orderTabs(ids: string[]) {
		const current = [...(this.page.tabs || [])] as { id: string; name: string }[];
		const byId = new Map(current.map((tab) => [tab.id, tab]));
		const next = ids.map((id) => byId.get(id)).filter((tab): tab is { id: string; name: string } => !!tab);
		for (const tab of current) if (!next.includes(tab)) next.push(tab);
		if (next.length !== current.length || next.every((tab, index) => tab === current[index])) return;
		this.page.tabs = next;
		this.page.storeTabs();
	}

	storeTabs() {
		const tabs = (this.page.tabs || []).map((tab: { id: string; name: string }) => ({ id: tab.id, name: tab.name }));
		const stored = this.page.user?.guest ? tabs.filter((tab: { id: string }) => knownHome(tab.id) !== 'account') : tabs;
		const active = this.page.document?.id && stored.some((tab: { id: string }) => tab.id === this.page.document.id) ? this.page.document.id : (stored[0]?.id || '');
		writeOpenTabs(this.page.user?.id || 'guest', stored, active);
	}

	/** Opens a new part that holds the selected body or solid, and leaves the current part as it is. */
	async saveAsPart(id = '') {
		const document = this.page.document as CadDocument | null;

		if (!document) return;

		if (this.page.isAssembly(document)) {
			this.page.status = 'Open a part to save a piece of it.';

			return;
		}

		const anchor = id || String(this.page.selected || '');
		const ids = this.page.chosenIds(anchor) as string[];

		if (ids.some((item) => this.page.insidePart(item))) {
			this.page.status = this.page.partTabNote();

			return;
		}

		const built = this.page.partFromIds(ids) as CadDocument | null;

		if (!built) {
			this.page.status = 'Select a body or a solid to save as a part.';

			return;
		}

		return this.page.trackFile('Saving…', async () => {
			const name = built.name || 'Part';
			const created = await api('/documents', { method: 'POST', body: { name, file: { cad: 1, name, document: { ...built, name } } } });
			rememberHome(created.id, this.page.user?.guest ? 'computer' : 'account');
			await this.page.refreshDocuments();
			this.page.adopt(created);
			this.page.status = `Saved ${created.name} as its own part.`;

			return created;
		});
	}

	async createDocument(kind: string) {
		return this.page.trackFile('Creating…', async () => {
			const names: Record<string, string> = { blank: 'Part', assembly: 'Assembly' };
			const created = await api('/documents', { method: 'POST', body: { kind, name: names[kind] || 'Part' } });
			rememberHome(created.id, this.page.user?.guest ? 'computer' : 'account');
			await this.page.refreshDocuments();
			this.page.adopt(created);
			return created;
		});
	}

	/** Write a linked source to its file. An assembly keeps its triangles, because a nested leg has no tree to rebuild from. */
	async persistPartDisk(sourceId: string) {
		try {
			if (knownHome(sourceId) === 'account') return;
			const listed = await localCall('/document/' + sourceId + '?mesh=0', {}, 'guest');
			const part = listed?.kind === 'assembly' ? await localCall('/document/' + sourceId, {}, 'guest') : listed;
			const name = String(part?.name || 'Part');
			const text = JSON.stringify({ cad: 1, name, document: { ...part, name } });
			if (knownHome(sourceId) === 'drive' || driveFileFor(sourceId)) {
				const file = driveFileFor(sourceId);
				if (!file) return;
				await writeDriveText(driveFolderFor(sourceId), name, text, file);
				return;
			}
			if (await writeKnownFile(sourceId, text)) return;
			let path = diskPathFor(sourceId);
			if (!path || this.page.computerAccess !== 'ready') return;
			if (path.split('/').pop() !== cadFileName(name)) {
				try {
					path = await renameDiskEntry(path, name, true);
					rememberDiskPath(sourceId, path);
				} catch {
					/* Write under the current path if rename is refused. */
				}
			}
			const written = await writeDiskText(diskFolderOf(path), name, text);
			rememberDiskPath(sourceId, written);
		} catch (error) {
			this.page.error = (error as Error).message;
		}
	}

	recentEntries(): { id: string; name: string; detail: string; place: 'cloud' | 'disk' | 'drive'; where: string; disabled: boolean }[] {
		const meta = new Map<string, { updated?: string; bytes?: number }>();
		const note = (id: string, updated?: string, bytes?: number) => {
			if (!id) return;
			const current = meta.get(id) || {};
			meta.set(id, {
				updated: updated || current.updated,
				bytes: typeof bytes === 'number' ? bytes : current.bytes,
			});
		};
		for (const item of this.page.documents || []) note(item.id, item.updated, item.bytes);
		for (const item of this.page.computerFiles || []) {
			note(item.id, item.updated, item.bytes);
			const linked = documentForDiskPath(item.id);
			if (linked) note(linked, meta.get(linked)?.updated || item.updated, item.bytes);
		}
		const open = this.page.document as { id?: string; updated?: string } | null;
		if (open?.id) note(open.id, open.updated);
		for (const item of this.page.recent || []) {
			const known = knownDiskBytes(diskPathFor(item.id));
			if (typeof known === 'number') note(item.id, undefined, known);
		}
		return (this.page.recent || []).map((item: { id: string; name: string }) => {
			const found = meta.get(item.id) || {};
			const detail = [partWhen(found.updated), formatBytes(found.bytes)].filter(Boolean).join(' · ');
			const mark = this.page.tabMark(item.id);
			return { id: item.id, name: item.name, detail, place: mark.place, where: mark.where, disabled: mark.place === 'cloud' && !!this.page.user?.guest };
		});
	}

	async fillRecentSizes() {
		const paths = [...new Set((this.page.recent || []).map((item: { id: string }) => diskPathFor(item.id)).filter((path: string) => path && knownDiskBytes(path) === undefined))];
		if (!paths.length) return;
		await Promise.all(paths.map((path: string) => readDiskBytes(path)));
		if (this.page.menu !== 'file') return;
		this.page.recent = (this.page.recent || []).slice();
	}

	renameFile(name: string, id?: string, options: { disk?: boolean } = {}) {
		const label = name.trim().slice(0, 120);
		const targetId = id || this.page.document?.id || '';
		if (!label || !targetId) return;
		const active = this.page.document?.id === targetId ? this.page.document as CadDocument : null;
		if (active && label === active.name) {
			this.page.tabs = (this.page.tabs || []).map((tab: { id: string; name: string }) => tab.id === targetId ? { id: targetId, name: label } : tab);
			this.page.storeTabs();
			return;
		}
		if (active) this.page.document = { ...active, name: label };
		this.page.tabs = (this.page.tabs || []).map((tab: { id: string; name: string }) => tab.id === targetId ? { id: targetId, name: label } : tab);
		this.page.documents = (this.page.documents || []).map((item: { id: string; name: string }) => item.id === targetId ? { ...item, name: label } : item);
		this.page.recent = rememberRecent(targetId, label);
		this.page.storeTabs();
		if (active) void this.page.sendArrange({ type: 'title', name: label });
		else if (knownHome(targetId) !== 'account') {
			void localCall('/document/' + targetId, {}, 'guest').then((part: CadDocument) => (
				localCall('/document/' + targetId, { method: 'PATCH', body: { version: part.version, op: { type: 'title', name: label } } }, 'guest')
			)).catch(() => undefined);
		}
		if (options.disk === false) return;
		if (knownHome(targetId) === 'drive' || driveFileFor(targetId)) void this.page.persistDriveName(targetId, label);
		else if (knownHome(targetId) === 'computer' || diskPathFor(targetId)) void this.page.persistDiskName(targetId, label);
	}

	async saveFile() {
		if (!this.page.document) return;
		return this.page.trackFile('Saving…', () => this.page.saveFileNow());
	}

	async saveFileNow() {
		if (!this.page.document) return;
		const id = this.page.document.id;
		const home = knownHome(id) === 'account' ? 'account' : knownHome(id) === 'drive' ? 'drive' : 'computer';
		if (home === 'account' && this.page.user?.guest) {
			this.page.error = 'Sign in to save this part.';
			return;
		}
		const pendingDrive = home === 'drive' ? beginDriveAccess() : null;
		const pending = home === 'computer' ? beginDiskSave(id, cadFileName(this.page.document.name), false) : null;
		await this.page.flushWork();
		if (this.page.document?.id !== id) {
			await abortHeldWrite(id);
			return;
		}
		try {
			if (home === 'account') {
				await this.page.keepAccount(this.page.document.name);
				this.page.noteSaved(id);
				return;
			}
			if (home === 'drive') {
				const access = await pendingDrive;
				if (access === 'cancel') return;
				await this.page.keepDrive(this.page.document.name, driveFolderFor(id));
				if (this.page.isAssembly() && this.page.document?.id === id) await this.page.persistAssemblySources();
				this.page.noteSaved(id);
				return;
			}
			const name = this.page.document.name;
			const text = await this.page.localPartText(id, name);
			const choice = await pending;
			const result = await finishDiskSave(id, cadFileName(name), text, choice);
			if (result === 'cancel') return;
			const savedAs = choice && typeof choice === 'object' && 'name' in choice
				? String((choice as FileSystemFileHandle).name || '').replace(/\.cad\.json$/i, '')
				: '';
			if (savedAs && savedAs !== name) this.page.renameFile(savedAs, id, { disk: false });
			else if (diskPathFor(id) && diskPathFor(id)!.split('/').pop() !== cadFileName(this.page.document?.name || name)) {
				await this.page.persistDiskName(id, this.page.document?.name || name);
			}
			if (this.page.isAssembly() && this.page.document?.id === id) await this.page.persistAssemblySources();
			rememberHome(id, 'computer');
			this.page.noteSaved(id);
			this.page.status = result === 'download' ? `Downloaded ${cadFileName(this.page.document?.name || name)}.` : `Saved ${cadFileName(this.page.document?.name || name)}.`;
		} catch (error) {
			await abortHeldWrite(id);
			this.page.error = (error as Error).message;
		}
	}

	async flushWork() {
		if (this.page.parameterTimer) {
			clearTimeout(this.page.parameterTimer);
			this.page.parameterTimer = 0;
		}
		if (this.page.placementTimer) {
			clearTimeout(this.page.placementTimer);
			this.page.placementTimer = 0;
		}
		this.page.nudgeHeld = false;
		if (this.page.pendingParameters) await this.page.flushParameters();
		if (this.page.pendingPlacement) await this.page.flushPlacement();
		if (this.page.pendingOffset) await this.page.flushOffset();
		if (this.page.poseTimer) {
			clearTimeout(this.page.poseTimer);
			this.page.poseTimer = 0;
		}
		if (this.page.pendingPose) await this.page.flushPose();
	}

	/** Write each inserted source once. Four legs of the same assembly share one file. */
	async persistAssemblySources() {
		const seen = new Set<string>();
		for (const instance of this.page.document?.instances || []) {
			const sourceId = await this.page.liveSourceId(instance.source, instance.name);

			if (!sourceId || seen.has(sourceId)) continue;

			seen.add(sourceId);
			await this.page.persistPartDisk(sourceId);
		}
	}

	keepsFileMeshes(id: string): boolean {
		return this.page.tabKind(id) === 'assembly' || (!!this.page.document && this.page.document.id === id && this.page.isAssembly());
	}

	async fileDocument(id: string): Promise<CadDocument> {
		const shell = !this.page.keepsFileMeshes(id);
		const path = shell ? '/document/' + id + '?mesh=0' : '/document/' + id;
		if (knownHome(id) === 'account') return await api(path) as CadDocument;
		return await localCall(path, {}, 'guest') as CadDocument;
	}

	async localPartText(id: string, name: string): Promise<string> {
		const part = await this.page.fileDocument(id);
		return JSON.stringify({ cad: 1, name, document: { ...part, name } });
	}

	beginOpen() {
		this.page.inserting = false;
		this.page.importInsert = false;
		this.page.chooser = false;
		if (this.page.user?.guest) {
			void this.page.pickComputer();
			return;
		}
		this.page.fileAsk = 'open';
	}

	beginSaveAs() {
		if (!this.page.document) return;
		this.page.inserting = false;
		this.page.importInsert = false;
		if (this.page.user?.guest) {
			void this.page.saveAsLocal();
			return;
		}
		this.page.fileAsk = 'save-as';
	}

	chooseFileSource(source: 'local' | 'cloud' | 'drive') {
		const ask = String(this.page.fileAsk || '');
		this.page.fileAsk = '';
		if (source === 'cloud') {
			if (!apiConfigured()) return;
			this.page.inserting = ask === 'insert';
			void this.page.showFiles(ask === 'save-as' ? 'save-as' : 'open');
			return;
		}
		if (source === 'drive') {
			if (!driveConfigured()) return;
			this.page.inserting = ask === 'insert';
			this.page.importInsert = ask === 'insert';
			void this.page.showDriveFiles(ask === 'save-as' ? 'save-as' : 'open');
			return;
		}
		if (ask === 'save-as') {
			void this.page.saveAsLocal();
			return;
		}
		this.page.inserting = ask === 'insert';
		this.page.importInsert = ask === 'insert';
		void this.page.pickComputer();
	}

	async saveAsLocal() {
		if (!this.page.document) return;
		const sourceId = this.page.document.id;
		const name = this.page.document.name;
		const home = knownHome(sourceId) === 'account' ? 'account' : 'computer';
		const label = home === 'account' ? `${name} copy` : name;
		const suggested = cadFileName(label);
		const pending = beginDiskSave(home === 'computer' ? sourceId : '', suggested, true);
		await this.page.flushWork();
		if (!this.page.document || this.page.document.id !== sourceId) return;
		const choice = await pending;
		if (choice === 'cancel') return;
		try {
			if (home === 'account') {
				const source = await this.page.fileDocument(sourceId);
				const created = await localCall('/documents', { method: 'POST', body: { name: label, file: { cad: 1, name: label, document: { ...source, name: label } } } }, 'guest');
				const text = this.page.keepsFileMeshes(sourceId)
					? JSON.stringify({ cad: 1, name: label, document: { ...created, name: label } })
					: await this.page.localPartText(created.id, label);
				const result = await finishDiskSave(created.id, suggested, text, choice === 'same' ? 'download' : choice);
				rememberHome(created.id, 'computer');
				this.page.adopt(created);
				this.page.noteSaved(created.id);
				this.page.status = result === 'download' ? `Downloaded ${suggested}.` : `Saved ${suggested}.`;
				return;
			}
			const text = await this.page.localPartText(sourceId, name);
			const result = await finishDiskSave(sourceId, suggested, text, choice);
			if (result === 'cancel') return;
			const savedAs = choice && typeof choice === 'object' && 'name' in choice
				? String((choice as FileSystemFileHandle).name || '').replace(/\.cad\.json$/i, '')
				: label;
			if (savedAs && savedAs !== (this.page.document?.name || name)) this.page.renameFile(savedAs, sourceId, { disk: false });
			rememberHome(sourceId, 'computer');
			this.page.noteSaved(sourceId);
			this.page.status = result === 'download' ? `Downloaded ${cadFileName(savedAs || name)}.` : `Saved ${cadFileName(savedAs || name)}.`;
		} catch (error) {
			await abortHeldWrite(sourceId);
			this.page.error = (error as Error).message;
		}
	}

	async saveHere(replace = false) {
		if (!this.page.document) return;
		const name = (this.page.saveAsName || this.page.document.name || 'Part').trim().slice(0, 120);
		if (!name) return;
		try {
			const copy = this.page.fileIntent === 'save-as';
			const id = this.page.document.id;
			const home = this.page.partHome(id);
			const folder = this.page.filePlace === 'account' || this.page.filePlace === 'drive' ? String(this.page.shelf || '') : String(this.page.shelf || (this.page.computerAbsolute ? '/' : ''));
			if (this.page.filePlace === 'account') {
				if (this.page.user?.guest || !cloud()) {
					this.page.error = 'Sign in to save a part to your account.';
					return;
				}
				if (copy || home !== 'account') await this.page.saveCopyToAccount(name);
				else await this.page.keepAccount(name, folder);
			} else if (this.page.filePlace === 'drive') {
				ensureDriveHome();
				if (this.page.driveAccess !== 'ready') {
					this.page.error = 'Sign in to Google Drive first.';
					return;
				}
				const own = !copy && home === 'drive' && (this.page.driveFiles || []).some((file: { id: string; name: string }) => file.id === driveFileFor(id) && file.name === name);
				if (!replace && !own && (this.page.driveFiles || []).some((file: { name: string }) => file.name === name)) {
					this.page.saveAsName = name;
					this.page.libraryMode = 'replace';
					return;
				}
				await this.page.trackFile('Saving to Google Drive…', async () => {
					if (copy || home !== 'drive') await this.page.saveCopyToDrive(name);
					else await this.page.keepDrive(name, folder);
				});
			} else if (this.page.computerAccess !== 'ready') {
				this.page.error = this.page.computerAccess === 'prompt' ? `Allow Cad to open ${this.page.computerRoot}.` : 'This computer\'s folders are available when Cad is open on that computer.';
				return;
			} else {
				const target = diskChild(folder, cadFileName(name));
				const own = !copy && home === 'computer' && diskPathFor(id) === target;
				if (!replace && !own && (this.page.computerFiles || []).some((file: { id: string }) => file.id === target)) {
					this.page.saveAsName = name;
					this.page.libraryMode = 'replace';
					return;
				}
				if (copy || home !== 'computer') await this.page.saveCopyToComputer(name);
				else await this.page.keepComputer(name, folder);
			}
			if (!copy) this.page.noteSaved(id);
			this.page.rememberFolder(this.page.filePlace === 'account' ? 'account' : this.page.filePlace === 'drive' ? 'drive' : 'computer', folder);
			this.page.chooser = false;
		} catch (error) {
			this.page.error = (error as Error).message;
		}
	}

	async keepComputer(name: string, folder: string) {
		if (!this.page.document) return;
		if (this.page.computerAccess !== 'ready') throw new Error(this.page.computerAccess === 'prompt' ? `Allow Cad to open ${this.page.computerRoot}.` : 'This computer\'s folders are available when Cad is open on that computer.');
		const id = this.page.document.id;
		if (name !== this.page.document.name) this.page.renameFile(name, id, { disk: false });
		const part = await this.page.fileDocument(id);
		const text = JSON.stringify({ cad: 1, name, document: { ...part, name } });
		let path = diskPathFor(id);
		if (path) {
			try {
				if (diskFolderOf(path) !== folder) path = await moveDiskEntry(path, folder);
				if (path.split('/').pop() !== cadFileName(name)) path = await renameDiskEntry(path, name, true);
			} catch (error) {
				if ((error as { name?: string }).name !== 'NotFoundError') throw error;
				path = '';
			}
		}
		const parent = path ? diskFolderOf(path) : folder;
		path = await writeDiskText(parent, name, text);
		rememberDiskPath(id, path);
		rememberHome(id, 'computer');
		await this.page.refreshComputer();
		this.page.status = `Saved ${name}.cad.json in ${this.page.computerWhere(parent)}.`;
	}

	async keepDrive(name: string, folder: string) {
		if (!this.page.document) return;
		const id = this.page.document.id;
		if (name !== this.page.document.name) this.page.renameFile(name, id, { disk: false });
		const part = await this.page.fileDocument(id);
		const text = JSON.stringify({ cad: 1, name, document: { ...part, name } });
		const file = await writeDriveText(folder, name, text, driveFileFor(id));
		rememberDriveFile(id, file, folder);
		rememberHome(id, 'drive');
		await this.page.refreshDrive();
		this.page.status = `Saved ${name}.cad.json in ${this.page.driveWhere(folder)}.`;
	}

	async keepAccount(name: string, folder?: string) {
		if (!this.page.document) return;
		const id = this.page.document.id;
		if (name !== this.page.document.name) this.page.renameFile(name, id, { disk: false });
		await this.page.enqueueEdit(() => this.page.drainQueue(), true);
		const listed = (this.page.documents || []).find((item: { id: string; folder?: string }) => item.id === id);
		if (folder !== undefined && listed && (listed.folder || '') !== folder) {
			await this.page.fileApi('/document/' + id + '/folder', { method: 'POST', body: { folder } });
			await this.page.refreshDocuments();
		}
		if (!this.page.document) return;
		this.page.status = this.page.offline ? `Saved ${this.page.document.name} on this computer. It will sync when you are back online.` : `Saved ${this.page.document.name} to your account.`;
	}

	async saveCopyToComputer(name: string) {
		if (!this.page.document) return;
		if (this.page.computerAccess !== 'ready') throw new Error(this.page.computerAccess === 'prompt' ? `Allow Cad to open ${this.page.computerRoot}.` : 'This computer\'s folders are available when Cad is open on that computer.');
		const id = this.page.document.id;
		const source = await this.page.fileDocument(id);
		const created = await localCall('/documents', { method: 'POST', body: { name, file: { cad: 1, name, document: { ...source, name } } } }, 'guest');
		const folder = String(this.page.shelf || '');
		const text = this.page.keepsFileMeshes(id)
			? JSON.stringify({ cad: 1, name, document: { ...created, name } })
			: await this.page.localPartText(created.id, name);
		const path = await writeDiskText(folder, name, text);
		rememberDiskPath(created.id, path);
		rememberHome(created.id, 'computer');
		await this.page.refreshComputer();
		this.page.adopt(created);
		this.page.status = `Saved ${name}.cad.json in ${this.page.computerWhere(folder)}.`;
	}

	async saveCopyToDrive(name: string) {
		if (!this.page.document) return;
		const id = this.page.document.id;
		const source = await this.page.fileDocument(id);
		const created = await localCall('/documents', { method: 'POST', body: { name, file: { cad: 1, name, document: { ...source, name } } } }, 'guest');
		const folder = String(this.page.shelf || '');
		const text = this.page.keepsFileMeshes(id)
			? JSON.stringify({ cad: 1, name, document: { ...created, name } })
			: await this.page.localPartText(created.id, name);
		const file = await writeDriveText(folder, name, text);
		rememberDriveFile(created.id, file, folder);
		rememberHome(created.id, 'drive');
		await this.page.refreshDrive();
		this.page.adopt(created);
		this.page.status = `Saved ${name}.cad.json in ${this.page.driveWhere(folder)}.`;
	}

	async saveCopyToAccount(name: string) {
		if (!this.page.document) return;
		const id = this.page.document.id;
		const home = knownHome(id) || (this.page.user?.guest ? 'computer' : 'account');
		const source = await this.page.fileDocument(id);
		const created = home === 'computer'
			? await apiNetwork('/documents', { method: 'POST', body: { name, file: { cad: 1, name, document: { ...source, name } } } })
			: await api('/document/' + id + '/copy', { method: 'POST', body: { name } });
		if (home === 'computer') await noteNetwork('/documents', 'POST', created);
		rememberHome(created.id, 'account');
		if (this.page.shelf) await api('/document/' + created.id + '/folder', { method: 'POST', body: { folder: this.page.shelf } });
		await this.page.refreshDocuments();
		this.page.adopt(created);
		this.page.status = `Saved ${created.name} to your account.`;
	}

	async copyToAccount(id: string) {
		if (!cloud()) {
			this.page.error = 'Sign in and stay online to put a part on your account.';
			return null;
		}
		try {
			const document = this.page.diskFile(id) ? await this.page.diskDocument(id) : await this.page.fileDocument(id);
			const created = await apiNetwork('/documents', { method: 'POST', body: { name: document.name, file: { cad: 1, name: document.name, document } } });
			await noteNetwork('/documents', 'POST', created);
			rememberHome(created.id, 'account');
			if (this.page.shelf && this.page.filePlace === 'account') await api('/document/' + created.id + '/folder', { method: 'POST', body: { folder: this.page.shelf } });
			await this.page.refreshDocuments();
			this.page.status = `Copied ${created.name} to your account.`;
			return created;
		} catch (error) {
			this.page.error = (error as Error).message;
			return null;
		}
	}

	async diskDocument(path: string) {
		const linked = documentForDiskPath(path);
		if (linked && this.page.document?.id === linked) return this.page.fileDocument(linked);
		const parsed = JSON.parse(await readDiskText(path)) as { name?: string; document?: { name?: string; kind?: string } };
		const document = parsed.document || parsed;
		if (!document.name) document.name = path.split('/').pop()?.replace(/\.cad\.json$/i, '') || 'Part';
		return document;
	}

	async copyToComputer(id: string) {
		try {
			if (this.page.computerAccess !== 'ready') throw new Error(this.page.computerAccess === 'prompt' ? `Allow Cad to open ${this.page.computerRoot}.` : 'This computer\'s folders are available when Cad is open on that computer.');
			rememberHome(id, 'account');
			const document = await this.page.fileDocument(id);
			const created = await localCall('/documents', { method: 'POST', body: { name: document.name, file: { cad: 1, name: document.name, document } } }, 'guest');
			const folder = this.page.filePlace === 'computer' ? String(this.page.shelf || '') : '';
			const text = this.page.keepsFileMeshes(id)
				? JSON.stringify({ cad: 1, name: created.name, document: created })
				: await this.page.localPartText(created.id, created.name);
			const path = await writeDiskText(folder, created.name, text);
			rememberDiskPath(created.id, path);
			rememberHome(created.id, 'computer');
			await this.page.refreshComputer();
			this.page.libraryPick = path;
			this.page.filePlace = 'computer';
			this.page.status = `${created.name}.cad.json is in ${this.page.computerWhere(folder)}.`;
			return created;
		} catch (error) {
			this.page.error = (error as Error).message;
			return null;
		}
	}

	async moveToAccount(id: string) {
		const created = await this.page.copyToAccount(id);
		if (!created) return;
		const path = this.page.diskFile(id) ? id : diskPathFor(id);
		if (path) await removeDisk(path);
		await this.page.closeLinked(path ? forgetDiskPath(path) : [id]);
		this.page.adopt(created);
		this.page.libraryMode = '';
		this.page.libraryPick = created.id;
		this.page.filePlace = 'account';
		await this.page.refreshComputer();
		await this.page.refreshDocuments();
		this.page.status = `Moved ${created.name} to your account.`;
	}

	async moveToComputer(id: string) {
		const created = await this.page.copyToComputer(id);
		if (!created) return;
		try {
			await api('/document/' + id, { method: 'DELETE' });
		} catch (error) {
			this.page.error = (error as Error).message;
			return;
		}
		forgetHome(id);
		if ((this.page.tabs || []).some((tab: { id: string }) => tab.id === id)) await this.page.closeTab(id, true);
		this.page.adopt(created);
		this.page.libraryMode = '';
		this.page.libraryPick = diskPathFor(created.id) || created.id;
		this.page.filePlace = 'computer';
		await this.page.refreshDocuments();
		this.page.status = `Moved ${created.name} to this computer.`;
	}

	async pickComputer() {
		const insert = !!this.page.importInsert;
		const picked = await pickCadFile();
		if (picked === 'cancel') {
			this.page.inserting = false;
			this.page.importInsert = false;
			return;
		}
		if (picked) {
			this.page.importInsert = false;
			await this.page.readComputerFile(picked.file, picked.handle, insert);
			return;
		}
		const input = this.page.shadowRoot?.querySelector('input.computer') as HTMLInputElement | null;
		input?.click();
	}

	async loadComputer(event: Event) {
		const insert = !!this.page.importInsert;
		this.page.importInsert = false;
		const input = event.target as HTMLInputElement;
		const file = input.files?.[0];
		input.value = '';
		if (!file) return;
		await this.page.readComputerFile(file, undefined, insert);
	}

	async readComputerFile(file: File, handle?: FileSystemFileHandle, insert = false) {
		return this.page.trackFile('Opening…', () => this.page.readComputerFileNow(file, handle, insert));
	}

	async readComputerFileNow(file: File, handle?: FileSystemFileHandle, insert = false) {
		const lower = file.name.toLowerCase();
		if (lower.endsWith('.stl') || lower.endsWith('.step') || lower.endsWith('.stp')) {
			try {
				const bytes = new Uint8Array(await file.arrayBuffer());
				let binary = '';
				for (let index = 0; index < bytes.length; index += 0x8000) binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
				const created = await localCall('/documents', {
					method: 'POST',
					body: {
						name: file.name.replace(/\.(stl|step|stp)$/i, ''),
						solid: { format: lower.endsWith('.stl') ? 'stl' : 'step', data: btoa(binary) },
					},
				}, 'guest');
				rememberHome(created.id, 'computer');
				if (handle) {
					const { rememberHandle } = await import('@/service/desk');
					await rememberHandle(created.id, handle);
				}
				await this.page.openedLocal(created, insert);
			} catch (error) {
				this.page.error = (error as Error).message;
			}
			return;
		}
		try {
			const text = await file.text();

			if (!text.trim()) throw new Error('That file is empty.');

			const parsed = cadFileJson(text);
			const name = typeof parsed?.name === 'string' ? parsed.name : parsed?.document?.name;
			const created = await loadDiskPart(parsed, typeof name === 'string' ? name : undefined);
			rememberHome(created.id, 'computer');
			if (handle) await rememberHandle(created.id, handle);
			await this.page.openedLocal(created, insert);
		} catch (error) {
			this.page.error = (error as Error).message;
		}
	}

	async openedLocal(created: CadDocument, insert: boolean) {
		this.page.chooser = false;
		this.page.inserting = false;
		if (insert && this.page.isAssembly()) {
			this.page.filePlace = 'computer';
			await this.page.insertPart(created.id);
			return;
		}
		this.page.adopt(created);
		this.page.recent = rememberRecent(created.id, created.name);
		this.page.status = `Opened ${created.name} from this computer`;
	}

	trackFile<T>(label: string, work: () => Promise<T>): Promise<T> {
		this.page.markWorking(label);
		return Promise.resolve().then(work).finally(() => this.page.clearWorking());
	}
}

if (!customElements.get('cad-files')) customElements.define('cad-files', CadFiles);
