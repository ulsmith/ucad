import CustomHTMLElement from 'custom-web-component';
import { html } from 'lit-html';
import { api } from '@/service/Api';
import { clearAccount, rememberUser, salvageAccount } from '@/service/desk';
import { apiConfigured, cloud, guestPerson, networkError, onConnectivity, setMode, setOnline } from '@/service/mode';
import { findItem } from '@/library/sketchItems';
import { projectionName } from '@/service/projection';
import { themeName } from '@/library/theme';
import { cadDocument } from '@/store/document';
import { session as sessionStore } from '@/store/session';
import type { CadDocument } from '@/types/document';
import '../common/context-menu';
import './tree';
import './guides';
import './orientation';
import './section';
import './properties';
import './viewport';
import { welcomeShown, readRecent, forgetRecent, readLayout, readToolbar } from './workspace-lib';
import { CadFiles } from './files';
import { CadShelf } from './shelf';
import { CadAssembly } from './assembly';
import { CadEdit } from './edit';
import { CadRebuild } from './rebuild';
import { CadPose } from './pose';
import { CadSketch } from './sketch';
import { CadConstraints } from './constraints';
import { CadSelection } from './selection';
import { CadLayout } from './layout';
import { CadLive } from './live';
import { CadExport } from './export-part';
import { CadKeys } from './keys';

/**
 * @view @component CadViewWorkspace
 *
 * The CAD page: the view, dialogs, and the work for the open part.
 * A part opens in a tab. File, New starts from an empty document.
 */
class CadWorkspace extends CustomHTMLElement {
	constructor() {
		super();
		this.setAttribute('data-component', 'CadViewWorkspace');
		this.document = null;
		this.documents = [];
		this.people = [];
		this.partOwner = false;
		this.tabs = [];
		this.user = apiConfigured() ? null : guestPerson();
		this.consent = null;
		this.error = '';
		this.status = '';
		this.tool = 'select';
		this.edgePick = '';
		this.edgeMarks = [];
		this.edgeFeature = '';
		this.selection = { points: [], entities: [] };
		this.face = '';
		this.faceStart = null;
		this.faceTriangle = null;
		this.revision = 0;
		this.menu = '';
		this.drawing = false;
		this.measuring = false;
		this.measurePoints = [];
		this.measureText = '';
		this.light = themeName() === 'light';
		this.parallel = projectionName() === 'parallel';
		this.sectionAt = 0;
		this.sectionMin = 0;
		this.sectionMax = 20;
		this.sectionAxis = 'z';
		this.recent = readRecent();
		this.chooser = false;
		this.fileAsk = '';
		this.panelSheet = '';
		this.welcome = welcomeShown();
		this.welcomeStay = false;
		this.welcomeFocused = false;
		this.views = {};
		this.shareEmail = '';
		this.inserting = false;
		this.naming = false;
		this.saveAsName = '';
		this.library = [];
		this.shelf = '';
		this.libraryPick = '';
		this.libraryFolder = '';
		this.libraryParent = '';
		this.libraryOpen = [];
		this.libraryMenu = null;
		this.libraryDraft = '';
		this.libraryMode = '';
		this.filePlace = 'computer';
		this.fileIntent = 'open';
		this.computerFiles = [];
		this.computerFolders = [];
		this.computerRoot = '';
		this.computerDocuments = '';
		this.computerAbsolute = false;
		this.computerKind = '';
		this.computerAccess = 'loading';
		this.pickingFolder = false;
		this.computerScan = 0;
		this.driveFiles = [];
		this.driveFolders = [];
		this.driveRoot = '';
		this.driveAccess = 'signed-out';
		this.pickingDrive = false;
		this.planeAsk = false;
		this.closeAsk = '';
		this.live = '';
		this.constraint = '';
		const layout = readLayout();
		this.leftPanels = layout.left;
		this.rightPanels = layout.right;
		this.hiddenPanels = layout.hidden;
		this.leftWidth = layout.leftWidth;
		this.rightWidth = layout.rightWidth;
		this.panelHeights = layout.heights;
		this.floatChrome = layout.float;
		this.glassChrome = layout.glass;
		this.blurChrome = layout.blur;
		this.fadeChrome = layout.fade;
		this.barPark = layout.bar;
		this.loadingTabs = [];
		this.failedTabs = [];
		this.guideId = '';
		this.guidePage = 0;
		this.guideStep = 0;
		this.tour = 'stopped';
		const tools = readToolbar();
		this.toolOrder = tools.order;
		this.toolUsage = tools.usage;
		this.toolFrequent = tools.frequent;
		this.commsOpen = false;
		this.log = [];
		this.selected = '';
		this.picked = [];
		this.heldShow = [];
		this.activeBody = '';
		this.clip = '';
		this.clips = [];
		this.carried = null;
		this.editId = '';
		this.moveId = '';
		this.showPivot = false;
		this.placer = null;
		this.placerStamp = 0;
		this.revealed = [];
		this.concealed = [];
		this.folded = [];
		this.shownDirty = false;
		this.shownFlight = false;
		this.previewId = '';
		this.ghosts = [];
		this.shownParts = [];
		this.ghostCache = new Map();
		this.ghostStamp = 0;
		this.partials = [];
		this.partialFlight = new Set();
		this.partialTimer = 0;
		this.ghostTimer = 0;
		this.sketchId = '';
		this.sketching = false;
		this.drafts = [];
		this.pendingParameters = null;
		this.pendingPartId = '';
		this.pendingOffset = null;
		this.pendingPose = null;
		this.poseGhost = '';
		this.poseRest = null;
		this.poseTimer = 0;
		this.poseFlight = false;
		this.poseAgain = false;
		this.nudgeHeld = false;
		this.placeGhost = '';
		this.placeRest = null;
		this.parameterTimer = 0;
		this.parameterFlight = false;
		this.meshStamp = 0;
		this.syncTimer = 0;
		this.syncing = null;
		this.editChain = Promise.resolve();
		this.editing = 0;
		this.working = false;
		this.workingLabel = '';
		this.workingSince = 0;
		this.workingToken = 0;
		this.workingTimer = 0;
		this.playing = false;
		this.motionFrame = 0;
		this.motionRun = 0;
		this.company = [];
		this.liveId = '';
		this.liveDocument = '';
		this.liveStop = null;
		this.liveBehind = 0;
		this.heldCursor = null;
		this.sentCursor = '';
		this.cursorTimer = 0;
		this.kernelLoad = null;
		this.signing = false;
		this.offline = false;
		this.conflict = false;
		this.narrow = false;
		this.drawer = '';
		this.compoundPick = '';
		this.compoundAnchor = '';
		this.onKeyDown = (event: KeyboardEvent) => this.nudge(event);
		this.onKeyHold = (event: KeyboardEvent) => this.hold(event);
		this.onKeyUp = (event: KeyboardEvent) => this.release(event);
		this.onOnline = () => { void this.syncQueue(); };
		this.onOffline = () => {
			setOnline(false);
			this.offline = !this.user?.guest;
			this.status = this.user?.guest ? this.kernelNote() : 'Offline. Edits stay on this computer until the connection is back.';
		};
		this.files = new CadFiles();
		this.files.page = this;
		this.shelfJob = new CadShelf();
		this.shelfJob.page = this;
		this.assembly = new CadAssembly();
		this.assembly.page = this;
		this.edit = new CadEdit();
		this.edit.page = this;
		this.rebuild = new CadRebuild();
		this.rebuild.page = this;
		this.pose = new CadPose();
		this.pose.page = this;
		this.sketchJob = new CadSketch();
		this.sketchJob.page = this;
		this.constraints = new CadConstraints();
		this.constraints.page = this;
		this.selectionJob = new CadSelection();
		this.selectionJob.page = this;
		this.layout = new CadLayout();
		this.layout.page = this;
		this.liveJob = new CadLive();
		this.liveJob.page = this;
		this.exporter = new CadExport();
		this.exporter.page = this;
		this.keys = new CadKeys();
		this.keys.page = this;
		this.attachJobs();
	}

	static get observedProperties() {
		return ['document', 'documents', 'tabs', 'user', 'consent', 'error', 'status', 'tool', 'selection', 'face', 'faceStart', 'faceTriangle', 'revision', 'menu', 'selected', 'picked', 'heldShow', 'clip', 'editId', 'moveId', 'showPivot', 'placer', 'revealed', 'concealed', 'folded', 'ghosts', 'shownParts', 'partials', 'sketchId', 'sketching', 'drafts', 'measuring', 'measurePoints', 'measureText', 'sectionAt', 'sectionMin', 'sectionMax', 'sectionAxis', 'recent', 'chooser', 'fileAsk', 'panelSheet', 'inserting', 'naming', 'library', 'shelf', 'libraryPick', 'libraryFolder', 'libraryParent', 'libraryOpen', 'libraryMenu', 'libraryDraft', 'libraryMode', 'filePlace', 'fileIntent', 'computerFiles', 'computerFolders', 'computerRoot', 'computerKind', 'computerAccess', 'pickingFolder', 'driveFiles', 'driveFolders', 'driveRoot', 'driveAccess', 'pickingDrive', 'planeAsk', 'closeAsk', 'live', 'constraint', 'leftPanels', 'rightPanels', 'hiddenPanels', 'leftWidth', 'rightWidth', 'panelHeights', 'floatChrome', 'glassChrome', 'blurChrome', 'fadeChrome', 'barPark', 'loadingTabs', 'failedTabs', 'toolOrder', 'toolUsage', 'toolFrequent', 'commsOpen', 'log', 'edgePick', 'edgeFeature', 'edgeMarks', 'light', 'parallel', 'drawing', 'people', 'partOwner', 'company', 'signing', 'offline', 'conflict', 'guideId', 'guidePage', 'guideStep', 'tour', 'working', 'workingLabel', 'narrow', 'drawer', 'compoundPick', 'compoundAnchor', 'welcome', 'welcomeStay', 'views'];
	}

	static template(this: CadWorkspace) {
		const document = this.document as CadDocument | null;
		return html`
			<style>
				:host {
					display: block;
					position: relative;
					height: 100%;
					min-height: 0;
					min-width: 0;
					overflow: hidden;
					background: var(--cad-page);
					color: var(--cad-text);
				}
				cad-viewport { display: block; width: 100%; height: 100%; min-width: 0; min-height: 0; }
				input.computer { display: none; }
				.conflict { position: fixed; z-index: 40; top: 52px; left: 50%; transform: translateX(-50%); display: flex; flex-wrap: wrap; gap: 8px; align-items: center; max-width: min(680px, calc(100% - 24px)); padding: 8px 10px; background: var(--cad-panel); color: var(--cad-text); border: 1px solid var(--cad-border); border-radius: 8px; }
				.conflict p { margin: 0; }
				.conflict button { font: inherit; background: var(--cad-hover); color: var(--cad-text); border: 1px solid var(--cad-border); border-radius: 4px; padding: 4px 8px; cursor: pointer; }
			</style>
			${this.conflict ? html`<div class="conflict"><p>This part changed on the account while you were away. Your copy is still on this computer.</p><button type="button" @click=${() => this.keepConflictedCopy()}>Save my copy</button><button type="button" @click=${() => this.loadAccountCopy()}>Load the account copy</button></div>` : ''}
			<input class="computer" type="file" accept="application/json,.json,.cad.json,.stl,.step,.stp,model/stl" @change=${(event) => this.loadComputer(event)} />
			${this.closeAsk && this.views['close-ask'] ? html`<cad-close-ask .name=${this.closeAskName()} @dismiss=${() => this.dismissCloseAsk()} @confirm=${() => { const id = String(this.closeAsk || ''); this.closeAsk = ''; void this.closeTab(id, true); }}></cad-close-ask>` : ''}
			${this.planeAsk && this.views['plane-ask'] ? html`<cad-plane-ask @plane=${(event: CustomEvent) => this.startSketch(String(event.detail.plane || ''))} @close=${() => { this.planeAsk = false; }}></cad-plane-ask>` : ''}
			${this.fileAsk && this.views['file-ask'] ? html`<cad-file-ask .ask=${this.fileAsk} .guest=${!!this.user?.guest} @source=${(event: CustomEvent) => this.chooseFileSource(event.detail.source)} @close=${() => { this.fileAsk = ''; this.inserting = false; this.importInsert = false; }}></cad-file-ask>` : ''}
			${this.chooser && this.views['file-browser'] ? html`<cad-file-browser
				.inserting=${!!this.inserting}
				.fileIntent=${this.fileIntent}
				.filePlace=${this.filePlace}
				.shelf=${this.shelf || ''}
				.library=${this.library || []}
				.documents=${this.documents || []}
				.computerFiles=${this.computerFiles || []}
				.computerFolders=${this.computerFolders || []}
				.computerRoot=${this.computerRoot || ''}
				.computerAbsolute=${!!this.computerAbsolute}
				.computerAccess=${this.computerAccess || ''}
				.driveFiles=${this.driveFiles || []}
				.driveFolders=${this.driveFolders || []}
				.driveRoot=${this.driveRoot || ''}
				.driveAccess=${this.driveAccess || ''}
				.libraryPick=${this.libraryPick || ''}
				.libraryFolder=${this.libraryFolder || ''}
				.libraryParent=${this.libraryParent || ''}
				.libraryDraft=${this.libraryDraft || ''}
				.libraryMode=${this.libraryMode || ''}
				.libraryMenu=${this.libraryMenu}
				.saveAsName=${this.saveAsName || ''}
				.error=${this.error || ''}
				.guest=${!!this.user?.guest}
				.cloud=${cloud()}
				.working=${!!this.working}
				.workingLabel=${this.workingLabel || ''}
				.assemblyId=${this.isAssembly() ? this.document?.id || '' : ''}
				@close=${() => { this.chooser = false; this.inserting = false; }}
				@up=${() => this.upDirectory()}
				@browse=${(event: CustomEvent) => this.browseLibrary(String(event.detail.id || ''))}
				@select=${(event: CustomEvent) => this.selectBrowserRow(String(event.detail.id || ''), !!event.detail.directory)}
				@open=${(event: CustomEvent) => this.openBrowserRow(String(event.detail.id || ''), !!event.detail.directory)}
				@activate=${() => this.browserActivate()}
				@new-folder=${() => { this.libraryFolder = ''; this.startLibrary('folder'); }}
				@pick-drive=${() => { void this.pickDriveOpen(); }}
				@allow-drive=${() => { void this.allowDrive(); }}
				@choose-drive=${() => { void this.chooseDriveFolder(); }}
				@delete=${() => { void this.deleteLibrary(); }}
				@delete-folder=${() => { void this.deleteShelf(); }}
				@replace=${() => { this.libraryMode = ''; void this.saveHere(true); }}
				@cancel-mode=${() => { this.libraryMode = ''; }}
				@draft=${(event: CustomEvent) => { this.libraryDraft = String(event.detail.value || ''); }}
				@save-name=${(event: CustomEvent) => { this.saveAsName = String(event.detail.value || ''); if (this.libraryMode === 'replace') this.libraryMode = ''; }}
				@name-key=${(event: CustomEvent) => this.libraryNameKey({ key: event.detail.key, preventDefault() {}, stopPropagation() {} } as KeyboardEvent)}
				@menu=${(event: CustomEvent) => this.openLibraryMenu({ clientX: event.detail.x, clientY: event.detail.y, preventDefault() {}, stopPropagation() {} } as MouseEvent, event.detail.kind, String(event.detail.id || ''))}
				@menu-close=${() => { this.libraryMenu = null; }}
				@act=${(event: CustomEvent) => this.actLibrary(String(event.detail.id || ''))}
			></cad-file-browser>` : ''}
			${this.panelSheet === 'configurations' && this.views.configurations ? html`<cad-configurations .document=${document} @use=${(event: CustomEvent) => this.useConfiguration(String(event.detail.id || ''))} @rename=${(event: CustomEvent) => this.renameConfiguration(String(event.detail.id || ''), String(event.detail.name || ''))} @remove=${(event: CustomEvent) => this.removeConfiguration(String(event.detail.id || ''))} @add=${() => this.addConfiguration()} @close=${() => { this.panelSheet = ''; }}></cad-configurations>` : ''}
			${this.panelSheet === 'share' && this.views.share ? html`<cad-share .openPart=${!!document} .owner=${!!this.partOwner} .people=${this.people || []} @share=${(event: CustomEvent) => { void this.sharePart(String(event.detail.email || ''), !!event.detail.remove); }} @close=${() => { this.panelSheet = ''; }}></cad-share>` : ''}
			${this.panelSheet === 'settings' && this.views.settings ? html`<cad-settings .computerKind=${this.computerKind || ''} .computerRoot=${this.computerRoot || ''} .computerDocuments=${this.computerDocuments || ''} .computerAccess=${this.computerAccess || ''} .pickingDrive=${!!this.pickingDrive} .error=${this.error || ''} @folder=${() => { void this.afterComputerFolder(); }} @drive=${() => { void this.chooseDriveFolder(); }} @problem=${(event: CustomEvent) => { this.error = String(event.detail.message || ''); }} @close=${() => { this.panelSheet = ''; this.error = ''; }}></cad-settings>` : ''}
			${this.panelSheet === 'appearance' && this.views.appearance ? html`<cad-appearance .light=${!!this.light} .parallel=${!!this.parallel} .frequent=${!!this.toolFrequent} .float=${this.floatChrome !== false} .glass=${Number(this.glassChrome) || 80} .panelBlur=${Number.isFinite(Number(this.blurChrome)) ? Number(this.blurChrome) : 14} .fade=${Number.isFinite(Number(this.fadeChrome)) ? Number(this.fadeChrome) : 42} .bar=${this.barPark === 'left' || this.barPark === 'right' || this.barPark === 'bottom' ? this.barPark : 'top'} @theme=${(event: CustomEvent) => { this.light = !!event.detail.light; }} @projection=${(event: CustomEvent) => { this.parallel = !!event.detail.parallel; }} @frequent=${(event: CustomEvent) => { this.toolFrequent = !!event.detail.frequent; this.saveToolbar(); }} @float=${(event: CustomEvent) => { this.floatChrome = !!event.detail.float; this.saveLayout(); }} @glass=${(event: CustomEvent) => { this.glassChrome = Number(event.detail.glass) || 80; this.saveLayout(); }} @blur=${(event: CustomEvent) => { this.blurChrome = Number.isFinite(Number(event.detail.blur)) ? Number(event.detail.blur) : 14; this.saveLayout(); }} @fade=${(event: CustomEvent) => { this.fadeChrome = Number.isFinite(Number(event.detail.fade)) ? Number(event.detail.fade) : 42; this.saveLayout(); this.fadeDocks(Number(this.fadeChrome) < 100 && !!this.shadowRoot?.querySelector('cad-viewport')?.matches(':hover')); }} @bar=${(event: CustomEvent) => { this.barPark = event.detail.bar === 'left' || event.detail.bar === 'right' || event.detail.bar === 'bottom' ? event.detail.bar : 'top'; this.saveLayout(); }} @close=${() => { this.panelSheet = ''; this.error = ''; }}></cad-appearance>` : ''}
			${this.panelSheet === 'about' && this.views.about ? html`<cad-about @close=${() => { this.panelSheet = ''; }}></cad-about>` : ''}
			<cad-viewport
				.documentId=${document?.id || ''}
				.mesh=${this.looseMesh()}
				.bodies=${this.displayBodies()}
				.ghosts=${this.shownGhosts()}
				.layer=${document?.layer || null}
				.sketch=${this.sketchFeature()}
				.sketching=${!!this.sketching}
				@cursor=${(event: CustomEvent) => this.showCursor(event.detail.text)}
				.sheets=${this.visibleSketches()}
				.drafts=${this.drafts || []}
				.tool=${this.tool}
				.selection=${this.selection}
				.ends=${this.endFaces()}
				.face=${this.face || ''}
				.faceStart=${this.faceStart}
				.faceTriangle=${this.faceTriangle}
				.placements=${this.placements()}
				.features=${this.viewFeatures()}
				.parameters=${this.viewParameters()}
				.move=${this.moveId || ''}
				.showPivot=${!!this.showPivot}
				.pivotMark=${this.showPivot && this.selected ? this.turnPivot(String(this.selected)) : null}
				.placer=${this.placer}
				.clip=${this.clip || ''}
				.assembly=${this.isAssembly()}
				.picked=${[...new Set([...(this.picked || []), ...(this.heldShow || [])])]}
				.concealed=${this.concealed || []}
				.measure=${this.measurePoints || []}
				.measuring=${this.measuring}
				.edgePick=${this.edgePick || ''}
				.edgeFeature=${this.edgeFeature || ''}
				.edgeMarks=${this.edgeMarks || []}
				.section=${this.panelOpen('section')}
				.sectionAt=${this.sectionAt}
				.sectionAxis=${this.sectionAxis || 'z'}
				.grids=${this.workspaceGrids()}
				.company=${this.company || []}
				.revision=${this.revision}
				@sketch=${(event: CustomEvent) => this.onSketch(event)}
				@presence=${(event: CustomEvent) => this.holdCursor(event.detail.cursor)}
			></cad-viewport>
			${this.drawing && this.views.drawing ? html`<cad-drawing .document=${document} @close=${() => this.closeDrawing()}></cad-drawing>` : ''}
			${this.welcome && this.views.welcome ? html`<cad-welcome .stay=${!!this.welcomeStay} @stay=${(event: CustomEvent) => this.keepWelcome(!!event.detail.checked)} @close=${() => this.dismissWelcome()}></cad-welcome>` : ''}
		`;
	}

	templateUpdated() {
		this.placeDrawer();
		this.bindDrawerClose();
		this.bindCanvasFade();
	}

	propertyChanged(property: string, _oldValue: unknown, value: unknown) {
		if ((property === 'status' || property === 'error') && typeof value === 'string') this.remember(value);
		if (property === 'document') cadDocument.setDocument(value as CadDocument | null);
		if (property === 'documents') cadDocument.setDocuments((value as typeof cadDocument.documents) || []);
		if (property === 'tabs') cadDocument.setTabs((value as typeof cadDocument.tabs) || []);
		if (property === 'selected' || property === 'picked') cadDocument.setSelection(String(this.selected || ''), this.picked || []);
		if (property === 'user' && this.isConnected) sessionStore.setUser(value as typeof sessionStore.user);
		if (property === 'consent') sessionStore.setConsent(value as typeof sessionStore.consent);
		if (property === 'signing') sessionStore.setSigning(!!value);
		if (property === 'offline') sessionStore.setOffline(!!value);
		if (property === 'welcome' && value) void this.loadView('welcome');
		if (property === 'closeAsk' && value) void this.loadView('close-ask');
		if (property === 'planeAsk' && value) void this.loadView('plane-ask');
		if (property === 'fileAsk' && value) void this.loadView('file-ask');
		if (property === 'chooser' && value) void this.loadView('file-browser');
		if (property === 'drawing' && value) void this.loadView('drawing');
		if (property === 'panelSheet' && typeof value === 'string' && value) void this.loadView(value);
		this.updateTemplate();
		const root = this.getRootNode();
		if (root instanceof ShadowRoot && (root.host as HTMLElement)?.localName === 'cad-template-workspace') (root.host as HTMLElement & { updateTemplate?: () => void }).updateTemplate?.();
	}

	remember(text: string) {
		const note = text.trim();
		if (!note) return;
		const log = Array.isArray(this.log) ? [...this.log] : [];
		if (log[log.length - 1] === note) return;
		log.push(note);
		if (log.length > 100) log.splice(0, log.length - 100);
		this.log = log;
	}

	showDrag(text: string) {
		const root = this.getRootNode();
		const chrome = root instanceof ShadowRoot ? root : this.shadowRoot;
		const bar = chrome?.querySelector('cad-status-bar') as { dragging?: string } | null;
		if (bar) bar.dragging = text;
	}

	async connected() {
		this.displayObserver = new ResizeObserver(() => this.watchDisplay());
		const root = this.getRootNode();
		const frame = root instanceof ShadowRoot && (root.host as HTMLElement)?.localName === 'cad-template-workspace' ? root.host as HTMLElement : this;
		this.displayObserver.observe(frame);
		if (this.welcome) void this.loadView('welcome');
		if (!(root instanceof ShadowRoot) || !/cad-template|cad-template-workspace/.test((root.host as HTMLElement)?.localName || '')) {
			sessionStore.setUser(this.user);
			sessionStore.setConsent(this.consent);
			sessionStore.setSigning(!!this.signing);
			sessionStore.setOffline(!!this.offline);
		}
		cadDocument.setDocument(this.document);
		cadDocument.setDocuments(this.documents || []);
		cadDocument.setTabs(this.tabs || []);
		cadDocument.setSelection(String(this.selected || ''), this.picked || []);
		window.addEventListener('keydown', this.onKeyHold, true);
		window.addEventListener('keydown', this.onKeyDown);
		window.addEventListener('keyup', this.onKeyUp);
		window.addEventListener('online', this.onOnline);
		window.addEventListener('offline', this.onOffline);
		onConnectivity((online) => {
			this.offline = !online && !this.user?.guest;
			if (online && !this.user?.guest) void this.syncQueue();
		});
		if (sessionStore.user) {
			this.user = sessionStore.user;
			this.consent = sessionStore.consent;
			this.signing = !!sessionStore.signing;
			this.offline = !!sessionStore.offline;
			await this.openWorkspace();
			if (this.offline && !this.user?.guest) this.status = 'Offline. Edits stay on this computer until the connection is back.';
			else if (this.user?.guest && !this.status) this.status = apiConfigured() ? 'On this computer. Sign in when you want the account.' : 'On this computer.';
			return;
		}
		if (!apiConfigured()) {
			await this.enterGuest();
			return;
		}
		await this.enterGuest();
	}

	disconnected() {
		this.displayObserver?.disconnect();
		this.displayObserver = null;
		window.removeEventListener('keydown', this.onKeyHold, true);
		window.removeEventListener('keydown', this.onKeyDown);
		window.removeEventListener('keyup', this.onKeyUp);
		window.removeEventListener('online', this.onOnline);
		window.removeEventListener('offline', this.onOffline);
		clearTimeout(this.parameterTimer);
		clearInterval(this.syncTimer);
	}

	async loadView(name: string) {
		if (this.views?.[name]) return;
		const loaders: Record<string, () => Promise<unknown>> = {
			about: () => import('./about'),
			welcome: () => import('./welcome'),
			appearance: () => import('./appearance'),
			settings: () => import('./settings'),
			share: () => import('./share'),
			configurations: () => import('./configurations'),
			'close-ask': () => import('./close-ask'),
			'plane-ask': () => import('./plane-ask'),
			'file-ask': () => import('./file-ask'),
			'file-browser': () => import('./file-browser'),
			drawing: () => import('./drawing'),
		};
		const load = loaders[name];
		if (!load) return;
		await load();
		this.views = { ...(this.views || {}), [name]: true };
	}

	onMenu(event: CustomEvent) {
		const name = event.detail.name;
		this.menu = this.menu === name ? '' : name;
		if (this.menu === 'file') void this.fillRecentSizes();
	}

	onAction(event: CustomEvent) {
		const detail = event.detail || {};
		if (!detail.keep) this.menu = '';
		if (detail.action === 'new') this.createDocument('blank').catch((error) => { this.error = error.message; });
		else if (detail.action === 'new-assembly') this.createDocument('assembly').catch((error) => { this.error = error.message; });
		else if (detail.action === 'insert') this.beginInsert();
		else if (detail.action === 'new-part') void this.addAssemblyPart();
		else if (detail.action === 'open') void this.openTab(detail.id);
		else if (detail.action === 'forget-recent') this.recent = forgetRecent(detail.id);
		else if (detail.action === 'open-account' || detail.action === 'open-computer') this.beginOpen();
		else if (detail.action === 'open-drive') void this.showDriveFiles('open');
		else if (detail.action === 'save') void this.saveFile();
		else if (detail.action === 'save-as' || detail.action === 'save-computer') this.beginSaveAs();
		else if (detail.action === 'save-drive') {
			if (this.document) void this.showDriveFiles('save-as');
		}
		else if (detail.action === 'configurations') this.panelSheet = 'configurations';
		else if (detail.action === 'settings') this.openSettings();
		else if (detail.action === 'appearance') this.openAppearance();
		else if (detail.action === 'about') this.panelSheet = 'about';
		else if (detail.action === 'share') {
			if (!cloud()) {
				this.error = 'Sharing is available when you are signed in and online.';
				return;
			}
			this.panelSheet = 'share';
		}
		else if (detail.action === 'signin') {
			if (!apiConfigured()) return;
			this.signing = true;
			this.error = '';
			sessionStore.setSigning(true);
		}
		else if (detail.action === 'signout') void this.signOut();
		else if (detail.action === 'undo') this.undo().catch((error) => { this.error = error.message; });
		else if (detail.action === 'redo') this.redo().catch((error) => { this.error = error.message; });
		else if (detail.action === 'copy') this.copySelection();
		else if (detail.action === 'save-part') void this.saveAsPart(String(this.selected || ''));
		else if (detail.action === 'paste') this.pasteSelection();
		else if (detail.action === 'delete') this.deleteSelection();
		else if (detail.action === 'sketch') {
			if (detail.plane) this.startSketch(detail.plane);
			else this.toggleSketch();
		}
		else if (detail.action === 'end-mode') this.endMode();
		else if (detail.action === 'panels') this.togglePanel(detail.panel);
		else if (detail.action === 'measure') this.toggleMeasure();
		else if (detail.action === 'pivot') this.togglePivot();
		else if (detail.action === 'theme') this.useTheme(themeName() === 'light' ? 'dark' : 'light');
		else if (detail.action === 'frequent') this.toggleFrequent();
		else if (detail.action === 'tool') this.setTool(detail.tool);
		else if (detail.action === 'constraint') this.addConstraint(detail.type);
		else if (detail.action === 'offset') {
			const found = findItem(this.document, this.selected);
			const item = found && found.sketch.id === this.sketchFeature()?.id ? found.item.id : '';
			this.commit({ sketch: { offset: { distance: 2, ...(item ? { item } : {}) } } });
		}
		else if (detail.action === 'mirror') this.mirrorSketch();
		else if (detail.action === 'command') this.runCommand(detail.command);
		else if (detail.action === 'drawing') this.openDrawing();
		else if (detail.action === 'export') this.download(detail.kind);
	}


	/** Stay on this computer as a guest, then open the saved tabs. */
	async enterGuest(note = '') {
		setMode('guest');
		setOnline(navigator.onLine);
		this.user = guestPerson();
		this.offline = false;
		this.signing = false;
		this.consent = null;
		this.conflict = false;
		await this.openWorkspace();
		this.status = note || (apiConfigured() ? 'On this computer. Sign in when you want the account.' : 'On this computer.');
	}

	/** Sign in or create an account, then refresh the open parts. */
	async submitAccount(detail: { mode: string; email: string; password: string; name: string }) {

		if (!apiConfigured()) return;

		try {
			const path = detail.mode === 'register' ? '/account' : '/session';
			const session = await api(path, { method: 'POST', body: { email: detail.email, password: detail.password, name: detail.name } });
			setMode('account');
			setOnline(true);
			this.user = session.user;
			this.offline = false;
			this.signing = false;
			this.error = '';
			await rememberUser(session.user);
			if (this.returnTo) {
				location.href = this.returnTo;

				return;
			}
			await this.refreshDocuments();
			this.tabs = (this.tabs || []).map((tab: { id: string; name: string }) => ({ ...tab }));
			this.storeTabs();
			this.status = 'Signed in.';
		} catch (error) {
			this.error = (error as Error).message;
		}
	}

	/** Allow or deny an OAuth client, then follow its return address. */
	async decide(decision: string) {

		if (!apiConfigured()) return;

		try {
			const result = await api('/oauth/consent/' + this.consentId, { method: 'POST', body: { decision } });
			location.href = result.redirect;
		} catch (error) {
			this.error = (error as Error).message;
		}
	}

	/** Leave the account and keep working on this computer. */
	async signOut() {
		if (!this.user?.guest && cloud()) {
			try {
				await this.syncQueue();
			} catch {
				/* The account copy can catch up next time. This computer keeps the part. */
			}
		}
		const kept = this.user?.guest ? 0 : await salvageAccount();
		try {
			if (apiConfigured()) await api('/session', { method: 'DELETE' });
		} catch (error) {
			if (!networkError(error)) this.error = (error as Error).message;
		}
		await clearAccount();
		setMode('guest');
		setOnline(navigator.onLine);
		this.user = guestPerson();
		this.offline = false;
		this.signing = false;
		this.consent = null;
		this.conflict = false;
		this.tabs = (this.tabs || []).map((tab: { id: string; name: string }) => ({ ...tab }));
		this.storeTabs();
		await this.refreshDocuments();
		void this.refreshComputer().catch(() => undefined);
		this.watchLive();
		this.status = kept ? 'Signed out. Unsent parts are still on this computer.' : 'Signed out.';
	}

	/** Copy each job view's actions onto this page so the template and tests can call them. */
	attachJobs() {
		const jobs = [this.files, this.shelfJob, this.assembly, this.edit, this.rebuild, this.pose, this.sketchJob, this.constraints, this.selectionJob, this.layout, this.liveJob, this.exporter, this.keys];
		for (const job of jobs) {
			job.page = this;
			for (const name of Object.getOwnPropertyNames(Object.getPrototypeOf(job))) {
				if (name === 'constructor' || name === 'template') continue;
				if (typeof this[name] === 'function') continue;
				const method = job[name];
				if (typeof method !== 'function') continue;
				this[name] = (...args) => method.apply(job, args);
			}
		}
	}

}

if (!customElements.get('cad-workspace')) customElements.define('cad-workspace', CadWorkspace);
