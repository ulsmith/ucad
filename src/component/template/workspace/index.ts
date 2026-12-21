import CustomHTMLElement from 'custom-web-component';
import { html } from 'lit-html';
import { api, apiBuffer, apiEvents, apiNetwork, apiText } from '@/service/Api';
import { cachedUser, clearAccount, dropSyncedHistory, handleFor, listParts, noteNetwork, readPart, rememberHandle, rememberUser, removePart, salvageAccount, savePart, summaries } from '@/service/desk';
import { cadFileName, canPickComputerDirectory, chooseComputerDirectory, computerPickFailure, diskChild, diskFolderOf, diskPathFor, documentForDiskPath, forgetDiskPath, knownDiskBytes, makeDiskFolder, moveDiskEntry, readDiskBytes, readDiskText, rememberDiskPath, removeDisk, removeDiskFolder, renameDiskEntry, requestCachedPermission, requestComputerPermission, scanComputer, useDocumentsDirectory, writeDiskText } from '@/service/disk';
import { beginDriveAccess, documentForDriveFile, driveConfigured, driveFileFor, driveFolderFor, driveFolderName, driveFolderParent, ensureDriveHome, ensureDriveScripts, forgetDriveFile, knownDriveHome, makeDriveFolder, moveDriveEntry, pickDriveFile, pickDriveFolder, readDriveText, rememberDriveFile, removeDrive, removeDriveFolder, renameDriveEntry, scanDrive, writeDriveBytes, writeDriveText } from '@/service/drive';
import { abortHeldWrite, beginDiskSave, beginExport, dropExport, finishDiskSave, finishExport, pickCadFile, writeKnownFile, type ExportChoice, type ExportKind } from '@/service/files';
import { loadDiskPart, localCall } from '@/service/localApi';
import { apiConfigured, cloud, forgetHome, guestPerson, isDirty, isGuest, knownHome, markDirty, markSaved, networkError, onConnectivity, rememberHome, setMode, setOnline } from '@/service/mode';
import { unpackMeshes } from '@/kernel/meshPack';
import { formatGeometryTimings, geometryTimings, resetGeometryAsked } from '@/kernel/Geometry';
import { buildBody, fuseStep, kernelReady } from '@/library/Kernel';
import { boundsCenter, followTrims, isGroupFeature, groupLeaves, moveGroup, settledPose, solidCenter, worldPivot } from '@/kernel/compoundMove';
import { describeMeasure, roundMeasure } from '@/kernel/measure';
import { eyeLocked, eyeOf, ghostsOf, partTree, selectionRoots, viewOf } from '@/kernel/partTree';
import { addShape, bodiesForParameters, bodyFolder, bodyView, carriedCopy, combineId, duplicateCopied, featureGhost, featureParents, featureRecipe, ghostRecipe, groupGhost, hostOf, isDroppedShape, isMovableSolid, meshWithout, meshWithoutParts, partHidden, partRangeMesh, primitiveRecipe, resultFeatureId, solidMates, type CarriedCopy } from '@/library/localShape';
import { dropDocumentOps, dropOp, enqueueOp, queuedDocumentIds, queuedOps } from '@/service/queue';
import { applyPoint, carryPlacement, composePlacements, fastenedIds, hingePlacement, placementMatrix } from '@/kernel/placementMath';
import { arcPath } from '@/kernel/arcBend';
import { curveSamples } from '@/kernel/curve';
import { closedItem, draftShape, findItem, itemAngle, itemEntities, itemFields, itemName, itemOwning, itemPoints, itemRef, layoutSketch, parseConstraintRef, parseItemRef } from '@/library/sketchItems';
import { applyProjection, projectionName } from '@/service/projection';
import { applyTheme, themeName } from '@/library/theme';
import { hideTip, showTip } from '@/library/tip';
import { Body, CadDocument, ConfigurationRow, Feature, Instance, MeshData, SketchItem } from '@/types/document';
import { namedSketchFrame, sketchPose, sketchPoseParameters } from '@/kernel/sketchPose';
import '../../common/context-menu';
import '../../common/help';
import type { ContextItem } from '../../common/context-menu';
import './menu-bar';
import './document-tabs';
import './status-bar';
import '../../view/tree';
import { toolbarItemIds, toolbarLabels } from '../../view/toolbar';
import { guideForNote, guideList, guidePart } from '@/help/catalog';
import { nextStep } from '@/library/guideSearch';
import '../../view/guides';
import '../../view/orientation';
import '../../view/section';
import '../../view/drawing';
import '../../view/properties';
import '../../view/viewport';
import '../../view/account';

type PartialJob = { key: string; bodyId: string; hidden: string[]; recipe: { steps: Record<string, unknown>[] } | null };
type PartialMesh = { key: string; bodyId: string; mesh?: Body['mesh']; failed?: boolean };

function instanceGhost(instance: { bodies?: { placement?: { x?: number; y?: number; z?: number; rx?: number; ry?: number; rz?: number }; mesh?: { positions?: ArrayLike<number>; indices?: ArrayLike<number> } }[] }) {
	const positions: number[] = [];
	const indices: number[] = [];
	for (const body of instance.bodies || []) {
		const source = body.mesh?.positions;
		const faces = body.mesh?.indices;
		if (!source?.length || !faces?.length) continue;
		const base = positions.length / 3;
		for (let cursor = 0; cursor < source.length; cursor += 3) {
			const point = applyPoint(body.placement, [Number(source[cursor]) || 0, Number(source[cursor + 1]) || 0, Number(source[cursor + 2]) || 0]);
			positions.push(point[0], point[1], point[2]);
		}
		for (let cursor = 0; cursor < faces.length; cursor += 1) indices.push(Number(faces[cursor]) + base);
	}
	if (!indices.length) return null;
	return { positions, indices };
}

function nextJointId(joints?: { id: string }[]): string {
	let highest = 0;
	for (const joint of joints || []) {
		const match = /^joint-(\d+)$/.exec(joint.id);
		if (match) highest = Math.max(highest, Number(match[1]));
	}
	return `joint-${highest + 1}`;
}

function sketchRole(feature: Feature | undefined): 'closed' | 'open' | 'empty' {
	if (!feature || feature.type !== 'sketch') return 'empty';
	const items = feature.items || [];
	if (items.some((item) => closedItem(item))) return 'closed';
	if (feature.profiles?.some((profile) => profile.role === 'outer' && profile.entities.length >= 3)) return 'closed';
	const openKind = (kind: string) => kind === 'line' || kind === 'arc' || kind === 'curve';
	if (items.some((item) => openKind(item.kind)) || (feature.entities || []).some((entity) => openKind(entity.type))) return 'open';
	return 'empty';
}

/** Puts a packed mesh payload back onto the part, its bodies, and its inserted parts. */
function attachMeshes(document: CadDocument, packed: ReturnType<typeof unpackMeshes>): CadDocument {
	const byId = new Map(packed.map((item) => [item.id, item]));
	const part = byId.get('__part__');

	if (part?.mesh) document.mesh = part.mesh;

	document.bodies = (document.bodies || []).map((body) => {
		const incoming = byId.get(body.id);

		if (!incoming?.mesh) return body;

		return { ...body, mesh: incoming.mesh };
	});
	document.instances = (document.instances || []).map((instance) => ({
		...instance,
		bodies: (instance.bodies || []).map((body) => {
			const incoming = byId.get(`${instance.id}:${body.id}`);

			if (!incoming?.mesh) return body;

			return { ...body, mesh: incoming.mesh };
		}),
	}));
	return document;
}

/**
 * @template @component CadTemplateWorkspace
 *
 * The signed-in session: menus, tabs, the view, and the property panel.
 * A part opens in a tab. File, New starts from an empty document.
 */
type LiveSeat = { id: string; name: string; colour: string; cursor: { x: number; y: number; z: number } | null };

class CadWorkspace extends CustomHTMLElement {
	constructor() {
		super();
		this.setAttribute('data-component', 'CadTemplateWorkspace');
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
		this.poseTimer = 0;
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
		this.onOnline = () => { void this.syncQueue(); };
		this.onOffline = () => {
			setOnline(false);
			this.offline = !this.user?.guest;
			this.status = this.user?.guest ? this.kernelNote() : 'Offline. Edits stay on this computer until the connection is back.';
		};
	}

	static get observedProperties() {
		return ['document', 'documents', 'tabs', 'user', 'consent', 'error', 'status', 'tool', 'selection', 'face', 'faceStart', 'faceTriangle', 'revision', 'menu', 'selected', 'picked', 'heldShow', 'clip', 'editId', 'moveId', 'placer', 'revealed', 'concealed', 'folded', 'ghosts', 'shownParts', 'partials', 'sketchId', 'sketching', 'drafts', 'measuring', 'measurePoints', 'measureText', 'sectionAt', 'sectionMin', 'sectionMax', 'sectionAxis', 'recent', 'chooser', 'fileAsk', 'panelSheet', 'inserting', 'naming', 'library', 'shelf', 'libraryPick', 'libraryFolder', 'libraryParent', 'libraryOpen', 'libraryMenu', 'libraryDraft', 'libraryMode', 'filePlace', 'fileIntent', 'computerFiles', 'computerFolders', 'computerRoot', 'computerKind', 'computerAccess', 'pickingFolder', 'driveFiles', 'driveFolders', 'driveRoot', 'driveAccess', 'pickingDrive', 'planeAsk', 'closeAsk', 'live', 'constraint', 'leftPanels', 'rightPanels', 'hiddenPanels', 'leftWidth', 'rightWidth', 'panelHeights', 'toolOrder', 'toolUsage', 'toolFrequent', 'commsOpen', 'log', 'edgePick', 'edgeFeature', 'edgeMarks', 'light', 'parallel', 'drawing', 'people', 'partOwner', 'company', 'signing', 'offline', 'conflict', 'guideId', 'guidePage', 'guideStep', 'tour', 'working', 'workingLabel', 'narrow', 'drawer', 'compoundPick', 'compoundAnchor', 'welcome', 'welcomeStay'];
	}

	static template(this: CadWorkspace) {
		if (apiConfigured() && (this.consent || this.signing || !this.user)) return this.accountTemplate();
		const document = this.document as CadDocument | null;
		const left = this.panelsOn('left');
		const right = this.panelsOn('right');
		const messages = !(this.hiddenPanels || []).includes('messages');
		const narrow = this.displayLimited();
		const tab = 28;
		const keep = tab + 48;
		const columns = narrow
			? '0px minmax(0, 1fr) 0px'
			: `${left.length ? `${this.leftWidth}px` : '0px'} minmax(0, 1fr) ${right.length ? `${this.rightWidth}px` : '0px'}`;
		return html`
			<style>
				:host {
					display: grid;
					position: relative;
					height: 100%;
					min-height: 0;
					min-width: 0;
					overflow: hidden;
					grid-template-columns: ${columns};
					grid-template-rows: auto auto auto minmax(0, 1fr) ${messages ? (this.commsOpen ? '168px' : 'auto') : '0px'};
					background: var(--cad-page);
					color: var(--cad-text);
				}
				cad-menu-bar { grid-column: 1 / -1; grid-row: 1; position: relative; z-index: 8; min-width: 0; }
				cad-document-tabs { grid-column: 1 / -1; grid-row: 2; min-width: 0; }
				cad-toolbar { grid-column: 1 / -1; grid-row: 3; position: relative; z-index: 7; min-width: 0; }
				cad-status-bar { grid-column: 2; grid-row: 5; min-height: 0; }
				cad-status-bar.hidden { display: none; }
				.dock { grid-row: 4 / 6; min-height: 0; overflow: auto; display: flex; flex-direction: column; }
				.dock.left { grid-column: 1; border-right: 1px solid var(--cad-line); }
				.dock.right { grid-column: 3; border-left: 1px solid var(--cad-line); }
				.dock.over { position: absolute; z-index: 5; top: var(--dock-top, 0px); bottom: var(--dock-bottom, 0px); grid-row: auto; grid-column: auto; width: min(var(--dock-width), calc(100% - ${keep}px)); background: var(--cad-panel); box-shadow: 0 8px 28px var(--cad-overlay); }
				.dock.over.left { left: 0; right: auto; border-right: 1px solid var(--cad-line); animation: cad-dock-left 160ms ease; }
				.dock.over.right { right: 0; left: auto; border-left: 1px solid var(--cad-line); animation: cad-dock-right 160ms ease; }
				@keyframes cad-dock-left { from { transform: translateX(-100%); } }
				@keyframes cad-dock-right { from { transform: translateX(100%); } }
				.rail { position: absolute; z-index: 6; top: calc(var(--dock-top, 0px) + (100% - var(--dock-top, 0px) - var(--dock-bottom, 0px)) / 2); transform: translateY(-50%); box-sizing: border-box; width: ${tab}px; height: 40px; padding: 0; display: grid; place-items: center; border: 1px solid var(--cad-border); background: var(--cad-panel); color: var(--cad-text); cursor: pointer; transition: left 160ms ease, right 160ms ease; }
				.rail.left { left: 0; border-left: 0; border-radius: 0 10px 10px 0; box-shadow: 2px 0 10px var(--cad-overlay); }
				.rail.right { right: 0; border-right: 0; border-radius: 10px 0 0 10px; box-shadow: -2px 0 10px var(--cad-overlay); }
				.rail.left[aria-expanded='true'] { left: min(${Number(this.leftWidth) || 240}px, calc(100% - ${keep}px)); }
				.rail.right[aria-expanded='true'] { right: min(${Number(this.rightWidth) || 280}px, calc(100% - ${keep}px)); }
				.rail:hover, .rail[aria-expanded='true'] { background: var(--cad-hover); }
				.rail:focus-visible { outline: 2px solid var(--cad-accent); outline-offset: 2px; }
				.rail svg { display: block; width: 20px; height: 20px; transform: translateY(1px); fill: none; stroke: currentColor; stroke-width: 2.4; stroke-linecap: round; stroke-linejoin: round; }
				@media (prefers-reduced-motion: reduce) {
					.dock.over.left, .dock.over.right { animation: none; }
					.rail { transition: none; }
				}
				.panel { display: flex; flex-direction: column; min-height: 0; flex: 1; overflow: hidden; }
				.panel[data-panel='orientation']:not(.set),
				.panel[data-panel='section']:not(.set) { flex: none; }
				.panel[data-panel='help']:not(.set) { flex-grow: 2.4; }
				.panel.set { flex: none; height: var(--panel-height); }
				.panel cad-tree, .panel cad-properties { min-height: 0; flex: 1 1 0; overflow: auto; }
				.panel cad-guides, .panel.set > cad-orientation { min-height: 0; flex: 1 1 0; overflow: hidden; }
				.panel.set > cad-section { min-height: 0; overflow: auto; }
				.splitter { flex: none; position: relative; z-index: 2; height: 7px; margin: -3px 0; cursor: default; touch-action: none; background: transparent; transition: background-color 0s; }
				.splitter::before { content: ''; position: absolute; left: 0; right: 0; top: 3px; height: 1px; background: var(--cad-line); transition: background-color 0s; }
				.splitter:hover { background: var(--cad-grip); transition-delay: 0.1s; }
				.splitter:hover::before { background: transparent; transition-delay: 0.1s; }
				.splitter.on { background: var(--cad-grip); cursor: row-resize; transition-delay: 0s; }
				.splitter.on::before { background: transparent; transition-delay: 0s; }
				.panel-bar { flex: none; display: flex; justify-content: flex-end; align-items: center; gap: 2px; padding: 3px 6px; border-bottom: 1px solid var(--cad-line); }
				.panel-bar span.mode { margin-right: auto; padding: 1px 6px; border-radius: 4px; background: var(--cad-inset); color: var(--cad-muted); font-size: 10px; font-weight: 600; letter-spacing: 0.04em; text-transform: uppercase; }
				.panel-bar span.hold { display: inline-grid; }
				.panel-bar button { display: grid; place-items: center; width: 22px; height: 20px; padding: 0; background: transparent; color: var(--cad-muted); border: 0; border-radius: 3px; cursor: pointer; }
				.panel-bar button:hover:not(:disabled) { background: var(--cad-hover); color: var(--cad-text); }
				.panel-bar button:disabled { opacity: 0.35; cursor: default; pointer-events: none; }
				.panel-bar svg { width: 14px; height: 14px; fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
				.grip { grid-row: 4 / 6; grid-column: 2; width: 7px; z-index: 2; cursor: default; touch-action: none; background: transparent; transition: background-color 0s; }
				.grip.left { justify-self: start; margin-left: -4px; }
				.grip.right { justify-self: end; margin-right: -4px; }
				.grip:hover { background: var(--cad-grip); transition-delay: 0.1s; }
				.grip.on { background: var(--cad-grip); cursor: col-resize; transition-delay: 0s; }
				cad-viewport { grid-column: 2; grid-row: 4; min-width: 0; min-height: 0; }
				.choices { display: grid; gap: 6px; }
				.choices button { text-align: left; background: var(--cad-hover); color: var(--cad-text); border: 1px solid var(--cad-border); border-radius: 4px; padding: 8px 10px; font: inherit; cursor: pointer; }
				.choices button small { color: var(--cad-muted); }
				input.computer { display: none; }
				.sheet { position: fixed; inset: 0; z-index: 30; background: var(--cad-overlay); display: grid; place-items: center; }
				.dialog { width: min(420px, calc(100% - 32px)); max-height: 70vh; overflow: auto; background: var(--cad-panel); color: var(--cad-text); border: 1px solid var(--cad-border); border-radius: 8px; padding: 16px; display: grid; gap: 8px; }
				.dialog header { display: flex; align-items: center; gap: 8px; font-weight: 600; }
				.dialog p { margin: 0; color: var(--cad-muted); font-size: 13px; }
				.dialog button.row, .dialog button.quiet { text-align: left; background: transparent; color: var(--cad-text); border: 0; border-radius: 4px; padding: 8px; font: inherit; cursor: pointer; }
				.dialog button.row:hover, .dialog button.quiet:hover { background: var(--cad-hover); }
				.dialog .config-row { display: flex; align-items: center; gap: 6px; }
				.dialog .config-row button { background: var(--cad-hover); color: var(--cad-text); border: 1px solid var(--cad-border); border-radius: 4px; padding: 6px 10px; font: inherit; cursor: pointer; }
				.dialog .config-row input { flex: 1; min-width: 0; box-sizing: border-box; }
				.dialog .config-row button[aria-pressed='true'] { color: var(--cad-accent); border-color: var(--cad-accent); }
				.dialog .actions { display: flex; justify-content: flex-end; flex-wrap: wrap; gap: 8px; }
				.dialog .actions button { background: var(--cad-hover); color: var(--cad-text); border: 1px solid var(--cad-border); border-radius: 4px; padding: 6px 10px; font: inherit; cursor: pointer; }
				.dialog .actions button.quiet { background: transparent; }
				.dialog .actions button:disabled { opacity: 0.45; cursor: default; }
				.conflict { position: fixed; z-index: 40; top: 52px; left: 50%; transform: translateX(-50%); display: flex; flex-wrap: wrap; gap: 8px; align-items: center; max-width: min(680px, calc(100% - 24px)); padding: 8px 10px; background: var(--cad-panel); color: var(--cad-text); border: 1px solid var(--cad-border); border-radius: 8px; }
				.conflict p { margin: 0; }
				.conflict button { font: inherit; background: var(--cad-hover); color: var(--cad-text); border: 1px solid var(--cad-border); border-radius: 4px; padding: 4px 8px; cursor: pointer; }
				.dialog input, .dialog select { background: var(--cad-inset); color: var(--cad-text); border: 1px solid var(--cad-border); border-radius: 4px; padding: 8px; font: inherit; }
				.dialog.library { width: min(840px, calc(100% - 32px)); overflow: hidden; }
				.browser-bar { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
				.location { display: flex; align-items: center; gap: 8px; min-width: 0; }
				.location .up { flex: none; height: 32px; padding: 0 10px; background: var(--cad-hover); color: var(--cad-text); border: 1px solid var(--cad-border); border-radius: 4px; font: inherit; cursor: pointer; }
				.location .up:disabled { opacity: 0.4; cursor: default; }
				.crumbs { display: flex; flex-wrap: wrap; align-items: center; gap: 2px; min-width: 0; }
				.crumbs button { background: transparent; color: var(--cad-text); border: 0; border-radius: 4px; padding: 4px 6px; font: inherit; cursor: pointer; }
				.crumbs button:hover, .crumbs button.on { background: var(--cad-hover); }
				.crumbs .sep { color: var(--cad-muted); }
				.file.dir .name { font-weight: 600; }
				.dialog p.where { margin: 0; color: var(--cad-muted); font-size: 12px; }
				.dialog button.link { background: none; border: 0; padding: 0; color: var(--cad-accent); font: inherit; cursor: pointer; text-decoration: underline; }
				.sheet.front { z-index: 50; }
				.dialog.about { width: min(320px, calc(100% - 32px)); gap: 12px; }
				.dialog.about header { font-size: 18px; }
				.dialog.about dl { display: grid; grid-template-columns: auto 1fr; gap: 6px 16px; margin: 0; font-size: 13px; }
				.dialog.about dt { color: var(--cad-muted); }
				.dialog.about dd { margin: 0; }
				.dialog.about a, .dialog.welcome a { color: var(--cad-accent); }
				.dialog.about a { display: inline-flex; align-items: center; min-height: 24px; }
				.dialog.about a:focus-visible, .dialog.welcome a:focus-visible { outline: 2px solid var(--cad-accent); outline-offset: 2px; }
				.dialog.welcome { box-sizing: border-box; width: min(520px, calc(100% - 32px)); max-height: min(70vh, 560px); overflow: hidden; gap: 12px; }
				.dialog.welcome header { font-size: 18px; }
				.dialog.welcome .copy { overflow: auto; display: grid; gap: 8px; min-height: 0; }
				.dialog.welcome h2 { margin: 6px 0 0; font-size: 14px; font-weight: 600; }
				.dialog.welcome p { color: var(--cad-text); }
				.dialog.welcome label.keep { display: flex; align-items: center; gap: 8px; min-height: 24px; color: var(--cad-text); font-size: 13px; cursor: pointer; }
				.dialog.welcome label.keep input { width: 24px; height: 24px; flex: none; margin: 0; padding: 0; background: var(--cad-inset); border: 1px solid var(--cad-border); border-radius: 4px; accent-color: var(--cad-accent); }
				.dialog.welcome button.go:focus-visible, .dialog.welcome label.keep input:focus-visible { outline: 2px solid var(--cad-accent); outline-offset: 2px; }
				.dialog.settings { width: min(480px, calc(100% - 32px)); gap: 16px; }
				.dialog.settings header { font-size: 16px; }
				.dialog.settings section { display: grid; gap: 6px; }
				.dialog.settings h3 { display: flex; align-items: center; gap: 6px; margin: 0; color: var(--cad-muted); font-size: 11px; font-weight: 600; letter-spacing: 0.06em; text-transform: uppercase; }
				.dialog .setting { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 10px; background: var(--cad-inset); border: 1px solid var(--cad-border); border-radius: 6px; }
				.dialog .setting .value { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
				.dialog .setting .value small { color: var(--cad-muted); font-weight: 400; }
				.dialog p.problem { margin: 0; color: var(--cad-error); }
				.dialog .busy-mark { flex: none; width: 14px; height: 14px; border: 2px solid color-mix(in srgb, var(--cad-accent) 35%, var(--cad-border)); border-top-color: var(--cad-accent); border-radius: 50%; animation: cad-drive-spin 0.7s linear infinite; }
				@keyframes cad-drive-spin { to { transform: rotate(360deg); } }
				@media (prefers-reduced-motion: reduce) {
					.dialog .busy-mark { animation: none; }
				}
				.browser-bar strong { font-size: 16px; }
				.browser-title { display: flex; align-items: center; gap: 10px; min-width: 0; }
				.browser-title .busy { display: flex; align-items: center; gap: 8px; min-width: 0; color: var(--cad-muted); font-size: 13px; font-weight: 400; }
				.browser-tools { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; }
				.dialog .save-row { display: flex; gap: 8px; align-items: center; justify-content: flex-end; }
				.dialog .save-row input, .dialog .save-row button { box-sizing: border-box; height: 38px; }
				.dialog .save-row input { flex: 1; min-width: 0; }
				.dialog .save-row button { flex: none; background: var(--cad-hover); color: var(--cad-text); border: 1px solid var(--cad-border); border-radius: 4px; padding: 0 12px; font: inherit; cursor: pointer; white-space: nowrap; }
				.dialog .save-row button:disabled { opacity: 0.45; cursor: default; }
				.file .name small { color: var(--cad-muted); font-size: 12px; }
				.browser-tools button { background: var(--cad-hover); color: var(--cad-text); border: 1px solid var(--cad-border); border-radius: 4px; padding: 6px 10px; font: inherit; cursor: pointer; }
				.browser-tools button.icon { display: grid; place-items: center; width: 32px; height: 32px; padding: 0; }
				.browser-tools button.icon svg { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
				.browser-tools button.quiet { background: transparent; }
				.browser { display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; min-height: 320px; }
				.places { display: flex; flex-direction: column; gap: 2px; min-height: 0; max-height: 420px; overflow: auto; border: 1px solid var(--cad-line); border-radius: 6px; padding: 4px; }
				.place { display: flex; align-items: center; gap: 4px; width: 100%; box-sizing: border-box; background: transparent; color: var(--cad-text); border: 0; border-radius: 4px; padding: 6px 8px; font: inherit; text-align: left; cursor: pointer; }
				.place .twist { width: 14px; flex: none; padding: 0; background: none; border: 0; color: var(--cad-muted); font: inherit; cursor: pointer; }
				.place .label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
				.place .label small, .files .empty button { color: var(--cad-muted); font-size: 12px; }
				.files .empty button { font: inherit; background: var(--cad-hover); color: var(--cad-text); border: 1px solid var(--cad-border); border-radius: 4px; padding: 4px 8px; cursor: pointer; }
				.place:hover, .place.on { background: var(--cad-hover); }
				.places input.library-name, .files input.library-name { width: 100%; box-sizing: border-box; background: var(--cad-inset); color: var(--cad-text); border: 1px solid var(--cad-accent); border-radius: 4px; padding: 4px 6px; font: inherit; }
				.files { min-height: 280px; max-height: 420px; overflow: auto; border: 1px solid var(--cad-line); border-radius: 6px; }
				.files .head, .file { display: grid; grid-template-columns: minmax(0, 1fr) 168px; gap: 12px; align-items: center; width: 100%; padding: 7px 10px; box-sizing: border-box; text-align: left; }
				.files .head { position: sticky; top: 0; background: var(--cad-panel); color: var(--cad-muted); font-size: 12px; border-bottom: 1px solid var(--cad-line); }
				.file { background: transparent; color: var(--cad-text); border: 0; font: inherit; cursor: pointer; }
				.file:hover, .file.on { background: var(--cad-hover); }
				.file .name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
				.file .when, .file > .when { color: var(--cad-muted); font-size: 12px; }
				.files .empty { margin: 0; padding: 16px 10px; }
				p.confirm { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
				p.confirm button { background: var(--cad-hover); color: var(--cad-text); border: 1px solid var(--cad-border); border-radius: 4px; padding: 4px 8px; font: inherit; cursor: pointer; }
				p.confirm button.quiet { background: transparent; }
			</style>
			<cad-menu-bar .menu=${this.menu} .recent=${this.recentEntries()} .email=${this.user?.email || ''} .guest=${!!this.user?.guest} .offline=${!!this.offline} .cloudReady=${apiConfigured()} .driveReady=${driveConfigured()} .measuring=${this.measuring} .sketching=${!!this.sketching} .assembly=${this.isAssembly()} .openPart=${!!document && !this.isAssembly()} .shown=${this.panelsShown()} @menu=${(event: CustomEvent) => this.onMenu(event)} @action=${(event: CustomEvent) => this.onAction(event)}></cad-menu-bar>
			${this.conflict ? html`<div class="conflict"><p>This part changed on the account while you were away. Your copy is still on this computer.</p><button type="button" @click=${() => this.keepConflictedCopy()}>Save my copy</button><button type="button" @click=${() => this.loadAccountCopy()}>Load the account copy</button></div>` : ''}
			<cad-document-tabs .tabs=${this.documentTabs()} .active=${document?.id || ''} @pick=${(event: CustomEvent) => this.openTab(event.detail.id)} @close=${(event: CustomEvent) => this.closeTab(event.detail.id)} @title=${(event: CustomEvent) => this.renameFile(event.detail.name, event.detail.id)} @order=${(event: CustomEvent) => this.orderTabs(event.detail.ids || [])}></cad-document-tabs>
			<input class="computer" type="file" accept="application/json,.json,.cad.json,.stl,.step,.stp,model/stl" @change=${(event) => this.loadComputer(event)} />
			${this.closeAsk ? this.closeSheet() : ''}
			${this.planeAsk ? html`<div class="sheet" @click=${() => { this.planeAsk = false; }}>
				<div class="dialog" @click=${(event: Event) => event.stopPropagation()}>
					<header>Sketch on which face?<cad-help .subject=${'Sketch'} .text=${'The view locks to that face until you end sketch mode. Zoom and pan stay available.'}></cad-help></header>
					<div class="choices">
						<button type="button" @click=${() => this.startSketch('xy')}>Top <small>(XY)</small></button>
						<button type="button" @click=${() => this.startSketch('xz')}>Front <small>(XZ)</small></button>
						<button type="button" @click=${() => this.startSketch('yz')}>Right <small>(YZ)</small></button>
						<button type="button" @click=${() => this.startSketch('face')}>The face I picked</button>
					</div>
					<div class="actions"><button type="button" @click=${() => { this.planeAsk = false; }}>Close</button></div>
				</div>
			</div>` : ''}
			${this.fileAsk ? this.fileAskSheet() : ''}
			${this.chooser ? this.openSheet() : ''}
			${this.panelSheet === 'configurations' ? this.configurationSheet() : ''}
			${this.panelSheet === 'share' ? this.shareSheet() : ''}
			${this.panelSheet === 'settings' ? this.settingsSheet() : ''}
			${this.panelSheet === 'appearance' ? this.appearanceSheet() : ''}
			${this.panelSheet === 'about' ? this.aboutSheet() : ''}
			<cad-toolbar .tool=${this.tool} .sketching=${!!this.sketching} .measuring=${!!this.measuring} .assembly=${this.isAssembly()} .constraint=${this.constraint || ''} .order=${this.toolOrder || []} .usage=${this.toolUsage || {}} .frequent=${!!this.toolFrequent} .guide=${this.guideRing()} @arrange=${(event: CustomEvent) => this.arrangeTools(event.detail.order)} @sketch=${() => this.toggleSketch()} @measure=${() => this.toggleMeasure()} @tool=${(event: CustomEvent) => this.setTool(event.detail.tool)} @constraint=${(event: CustomEvent) => this.addConstraint(String(event.detail.type || ''))} @command=${(event: CustomEvent) => this.runCommand(event.detail.command)}></cad-toolbar>
			${narrow && left.length ? this.panelRail('left') : ''}
			${narrow ? (this.drawer === 'left' ? this.dockColumn('left', true) : '') : this.dockColumn('left')}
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
			${narrow && right.length ? this.panelRail('right') : ''}
			${narrow ? (this.drawer === 'right' ? this.dockColumn('right', true) : '') : this.dockColumn('right')}
			${left.length && !narrow ? html`<div class="grip left" role="separator" aria-orientation="vertical" aria-label="Resize the left panel" @pointerenter=${(event: PointerEvent) => this.showHandle(event, 'Drag to resize the left panel')} @pointerleave=${(event: PointerEvent) => this.hideHandle(event)} @pointerdown=${(event: PointerEvent) => { this.grabHandle(event.currentTarget as HTMLElement); hideTip(); this.resizeDock(event, 'left'); }}></div>` : ''}
			${right.length && !narrow ? html`<div class="grip right" role="separator" aria-orientation="vertical" aria-label="Resize the right panel" @pointerenter=${(event: PointerEvent) => this.showHandle(event, 'Drag to resize the right panel')} @pointerleave=${(event: PointerEvent) => this.hideHandle(event)} @pointerdown=${(event: PointerEvent) => { this.grabHandle(event.currentTarget as HTMLElement); hideTip(); this.resizeDock(event, 'right'); }}></div>` : ''}
			${this.drawing ? html`<cad-drawing .document=${document} @close=${() => this.closeDrawing()}></cad-drawing>` : ''}
			${this.welcome ? this.welcomeSheet() : ''}
			<cad-status-bar class=${messages ? '' : 'hidden'} .status=${this.status} .error=${this.error || ''} .live=${this.live || ''} .measureText=${this.measureText || ''} .mode=${this.modeLabel()} .working=${!!this.working} .workingLabel=${this.workingLabel || ''} .log=${this.log || []} .open=${!!this.commsOpen} .how=${this.howGuide() ? 'How' : ''} .next=${this.compoundPick ? 'Continue' : ''} .nextOff=${!!this.compoundPick && this.compoundCount() < 2} @how=${() => this.openHow()} @next=${() => { if (this.compoundPick) this.combine(this.compoundPick); }} @end=${() => this.endMode()} @toggle=${() => { this.commsOpen = !this.commsOpen; }}></cad-status-bar>
		`;
	}

	accountTemplate() {
		return html`
			<style>
				:host { display: grid; height: 100%; grid-template-rows: minmax(0, 1fr) auto; }
			</style>
			<cad-account .error=${this.error} .consent=${this.consent} @account=${(event: CustomEvent) => this.submitAccount(event.detail)} @consent=${(event: CustomEvent) => this.decide(event.detail.decision)}></cad-account>
			${this.signing && !this.consent ? html`<p style="text-align:center;margin:12px;"><button type="button" style="font:inherit;background:transparent;color:var(--cad-accent);border:0;cursor:pointer;" @click=${() => { this.signing = false; }}>Continue on this computer</button></p>` : ''}
		`;
	}

	templateUpdated() {
		this.placeDrawer();
		this.bindDrawerClose();
		if (this.welcome && !this.welcomeFocused) {
			const button = this.shadowRoot?.querySelector('.dialog.welcome button.go') as HTMLButtonElement | null;
			if (button) {
				this.welcomeFocused = true;
				button.focus();
			}
		}
		const input = this.shadowRoot?.querySelector('input.library-name') as HTMLInputElement | null;
		if (!input || input.dataset.ready) return;
		input.dataset.ready = '1';
		input.focus();
		input.select();
	}

	propertyChanged(property: string, _oldValue: unknown, value: unknown) {
		if ((property === 'status' || property === 'error') && typeof value === 'string') this.remember(value);
		this.updateTemplate();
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
		const bar = this.shadowRoot?.querySelector('cad-status-bar') as { dragging?: string } | null;
		if (bar) bar.dragging = text;
	}

	async connected() {
		this.displayObserver = new ResizeObserver(() => this.watchDisplay());
		this.displayObserver.observe(this);
		window.addEventListener('keydown', this.onKeyDown);
		window.addEventListener('online', this.onOnline);
		window.addEventListener('offline', this.onOffline);
		onConnectivity((online) => {
			this.offline = !online && !this.user?.guest;
			if (online && !this.user?.guest) void this.syncQueue();
		});
		if (!apiConfigured()) {
			await this.enterGuest();
			return;
		}
		const params = new URLSearchParams(location.search);
		this.returnTo = params.get('return') || '';
		this.consentId = params.get('consent') || '';
		if (this.consentId) {
			try {
				const session = await api('/session');
				this.user = session.user;
				if (!this.user) return;
				this.consent = await api('/oauth/consent/' + this.consentId);
			} catch (error) {
				this.error = (error as Error).message;
			}
			return;
		}
		try {
			const session = await api('/session');
			if (session.user) {
				setMode('account');
				setOnline(true);
				this.user = session.user;
				this.offline = false;
				await rememberUser(session.user);
				if (this.returnTo) {
					location.href = this.returnTo;
					return;
				}
				await this.openWorkspace();
				return;
			}
		} catch (error) {
			const saved = await cachedUser();
			if (saved && networkError(error)) {
				setMode('account');
				setOnline(false);
				this.user = saved;
				this.offline = true;
				await this.openWorkspace();
				this.status = 'Offline. Edits stay on this computer until the connection is back.';
				return;
			}
		}
		await this.enterGuest();
	}

	disconnected() {
		this.displayObserver?.disconnect();
		this.displayObserver = null;
		window.removeEventListener('keydown', this.onKeyDown);
		window.removeEventListener('online', this.onOnline);
		window.removeEventListener('offline', this.onOffline);
		clearTimeout(this.parameterTimer);
		clearInterval(this.syncTimer);
	}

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

	async decide(decision: string) {
		if (!apiConfigured()) return;
		try {
			const result = await api('/oauth/consent/' + this.consentId, { method: 'POST', body: { decision } });
			location.href = result.redirect;
		} catch (error) {
			this.error = (error as Error).message;
		}
	}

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

	async openWorkspace() {
		if (driveConfigured()) void ensureDriveScripts().catch(() => undefined);
		void this.refreshComputer().catch(() => undefined);
		await this.refreshDocuments();
		const saved = readOpenTabs(this.user?.id || 'guest');
		if (saved?.tabs.length) await this.restoreTabs(saved.tabs, saved.active);
		else if (saved) {
			this.document = null;
			this.tabs = [];
			this.releaseView();
			this.status = 'No part open';
		} else {
			const last = readRecent().find((item) => !(knownHome(item.id) === 'account' && this.user?.guest));
			if (!(await this.restoreOpenPart(last?.id || ''))) {
				this.document = null;
				this.tabs = [];
				this.releaseView();
				this.storeTabs();
				this.status = last?.id ? `Could not open ${last.name}.` : 'No part open';
			}
		}
		void this.warmKernel();
		this.scheduleSync();
	}

	/** Open every tab from last time, in the same order, and show the one that was on screen. */
	async restoreTabs(tabs: { id: string; name: string }[], active: string) {
		return this.trackFile('Opening…', () => this.restoreTabsNow(tabs, active));
	}

	async restoreTabsNow(tabs: { id: string; name: string }[], active: string) {
		const loaded = new Map<string, CadDocument>();
		const failed: string[] = [];
		let skippedCloud = false;
		for (const tab of tabs) {
			if (knownHome(tab.id) === 'account' && this.user?.guest) {
				skippedCloud = true;
				continue;
			}
			const document = await this.fetchOpenPart(tab.id);
			if (document) loaded.set(tab.id, document);
			else if (knownHome(tab.id) === 'account' && this.user?.guest) skippedCloud = true;
			else failed.push(tab.name || 'Part');
		}
		for (const [id, document] of loaded) this.rememberKind(id, document.kind);
		const opened = tabs.filter((tab) => loaded.has(tab.id));
		if (!opened.length) {
			this.tabs = [];
			this.document = null;
			this.releaseView();
			this.storeTabs();
			this.status = skippedCloud && !failed.length ? 'Sign in to open a cloud part.' : failed.length ? `Could not open ${failed[0]}.` : 'No part open';
			return;
		}
		this.tabs = opened.map((tab) => ({ id: tab.id, name: loaded.get(tab.id)?.name || tab.name }));
		const show = loaded.get(active) || loaded.get(opened[opened.length - 1].id);
		if (show) this.adopt(show);
		if (!loaded.has(active) && skippedCloud && knownHome(active) === 'account') this.status = 'Sign in to open a cloud part.';
		else if (failed.length === 1) this.status = `Could not open ${failed[0]}.`;
		else if (failed.length) this.status = `Could not open ${failed.length} parts.`;
	}

	/** Open the part that was on screen last time, whether it lives in the account or on this computer. */
	async restoreOpenPart(id: string): Promise<boolean> {
		return this.trackFile('Opening…', async () => {
			const document = await this.fetchOpenPart(id);
			if (!document) return false;
			this.adopt(document);
			return this.document?.id === id;
		});
	}

	/** Load a part from the account or this computer without showing it yet. A remembered home is never changed. */
	async fetchOpenPart(id: string): Promise<CadDocument | null> {
		if (!id) return null;
		const home = await this.ensureHome(id);
		if (home === 'account' && this.user?.guest) return null;
		if (!home) return null;
		try {
			if (home === 'computer') return await this.loadComputerPart(id);
			if (home === 'drive') return await this.loadDrivePart(id);
			const opened = await this.loadPart(id) as CadDocument;
			return opened?.id === id ? opened : null;
		} catch {
			return null;
		}
	}

	/** The place already chosen for this part. Signing in does not move a disk part to the account. */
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
		if (!this.user?.guest && (this.documents || []).some((item: { id: string }) => item.id === id)) {
			rememberHome(id, 'account');
			return 'account';
		}
		return null;
	}

	async loadComputerPart(id: string): Promise<CadDocument | null> {
		const path = diskPathFor(id);
		if (path) {
			const opened = await this.openDisk(path);
			return opened?.id === id ? opened : null;
		}
		const handle = await handleFor(id);
		if (handle?.kind === 'file') {
			const text = await (await handle.getFile()).text();

			if (!text.trim()) throw new Error('That file is empty.');

			const created = await loadDiskPart(cadFileJson(text));
			rememberHome(created.id, 'computer');
			await rememberHandle(created.id, handle);
			return created.id === id ? created : null;
		}
		try {
			const opened = await this.loadPart(id) as CadDocument;
			return opened?.id === id ? opened : null;
		} catch {
			return null;
		}
	}

	async loadDrivePart(id: string): Promise<CadDocument | null> {
		const file = driveFileFor(id);
		if (file) {
			const opened = await this.openDrive(file);
			return opened?.id === id ? opened : null;
		}
		try {
			const opened = await this.loadPart(id) as CadDocument;
			return opened?.id === id ? opened : null;
		} catch {
			return null;
		}
	}

	async refreshDocuments() {
		if (this.user?.guest) {
			this.documents = summaries(await listParts('guest'));
			return;
		}
		const listed = await api('/documents');
		this.documents = listed.documents || [];
		this.library = listed.folders || [];
	}

	async refreshComputer() {
		const scan = (this.computerScan || 0) + 1;
		this.computerScan = scan;
		const browsing = !!this.chooser && this.filePlace === 'computer';
		const remembered = localStorage.getItem('cad-computer-dir') || '';
		const folder = browsing ? String(this.shelf || '') : remembered;
		let listed;
		try {
			listed = await scanComputer(folder);
		} catch (error) {
			if ((error as { name?: string }).name !== 'NotFoundError' || !folder) throw error;
			if (browsing) this.shelf = '';
			localStorage.setItem('cad-computer-dir', '');
			listed = await scanComputer('');
		}
		if (scan !== this.computerScan) return;
		if (!listed) {
			this.computerRoot = '';
			this.computerDocuments = '';
			this.computerAbsolute = false;
			this.computerKind = '';
			this.computerAccess = 'unsupported';
			this.computerFiles = [];
			this.computerFolders = [];
			return;
		}
		this.computerDocuments = listed.documents || '';
		this.computerAbsolute = listed.here.startsWith('/') || listed.path.startsWith('/');
		this.computerRoot = listed.path || listed.name;
		this.computerKind = listed.kind;
		if (browsing && listed.here && this.shelf !== listed.here) {
			this.shelf = listed.here;
			localStorage.setItem('cad-computer-dir', listed.here);
		}
		this.computerAccess = listed.access === 'ready' ? 'ready' : listed.access === 'denied' ? 'denied' : 'prompt';
		this.computerFiles = listed.access === 'ready' ? listed.files : [];
		this.computerFolders = listed.access === 'ready' ? listed.folders : [];
	}

	async openTab(id: string, keep: boolean = false) {
		if (!id) return;
		if (!keep && id === this.document?.id) return;
		return this.trackFile('Opening…', async () => {
			if (this.document && this.document.id !== id) await this.flushWork();
			const home = await this.ensureHome(id);
			if (home === 'account' && this.user?.guest) {
				this.error = 'Sign in to open a cloud part.';
				return;
			}
			try {
				if (home === 'computer') {
					const opened = await this.loadComputerPart(id);
					if (!opened) throw new Error('That part could not be opened.');
					this.adopt(opened);
					return;
				}
				if (home === 'drive') {
					const opened = await this.loadDrivePart(id);
					if (!opened) throw new Error('That part could not be opened.');
					this.adopt(opened);
					return;
				}
				if (home !== 'account') throw new Error('That part could not be opened.');
				this.adopt(await this.loadPart(id));
			} catch (error) {
				this.error = (error as Error).message;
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
		return (this.tabs || []).map((tab: { id: string; name: string }) => ({ ...tab, ...this.tabMark(tab.id), kind: this.tabKind(tab.id) }));
	}

	/** Part or assembly, remembered when the file is opened and read from the library otherwise. */
	rememberKind(id: string, kind?: string) {
		if (!id) return;
		this.kinds = { ...(this.kinds || {}), [id]: kind === 'assembly' ? 'assembly' : 'part' };
	}

	tabKind(id: string): 'part' | 'assembly' {
		if (this.document?.id === id) return this.document.kind === 'assembly' ? 'assembly' : 'part';
		const remembered = (this.kinds || {})[id];
		if (remembered === 'assembly' || remembered === 'part') return remembered;
		const listed = (this.documents || []).find((item: { id: string; kind?: string }) => item.id === id);
		return listed?.kind === 'assembly' ? 'assembly' : 'part';
	}

	/** Cloud or disk, from the part's own home. Signing in or out does not change it. */
	tabMark(id: string): { place: 'cloud' | 'disk' | 'drive'; where: string; dirty: boolean } {
		const dirty = !!id && isDirty(id);
		const home = knownHome(id);
		const path = diskPathFor(id);
		if (home === 'account') return { place: 'cloud', where: 'Cloud account', dirty };
		if (home === 'drive' || driveFileFor(id)) {
			if (!home && driveFileFor(id)) rememberHome(id, 'drive');
			return { place: 'drive', where: this.driveWhere(driveFolderFor(id)), dirty };
		}
		if (home === 'computer' || path) {
			if (!home && path) rememberHome(id, 'computer');
			return { place: 'disk', where: path ? this.computerWhere(diskFolderOf(path)) : (this.computerRoot || 'This computer'), dirty };
		}
		const listed = (this.documents || []).some((item: { id: string }) => item.id === id);
		if (listed && !this.user?.guest) {
			rememberHome(id, 'account');
			return { place: 'cloud', where: 'Cloud account', dirty };
		}
		return { place: 'disk', where: this.computerRoot || 'This computer', dirty };
	}

	/** An edit fades the open part's tab icon until the next Save. */
	touchPart() {
		const id = this.document?.id || '';
		if (!id || isDirty(id)) return;
		markDirty(id);
		this.tabs = (this.tabs || []).map((tab: { id: string; name: string }) => ({ ...tab }));
	}

	noteSaved(id: string) {
		markSaved(id);
		this.tabs = (this.tabs || []).map((tab: { id: string; name: string }) => ({ ...tab }));
	}

	adopt(document: CadDocument) {
		if (this.document && this.document.id !== document.id) this.dropPosePreview();
		this.ghostStamp = (this.ghostStamp || 0) + 1;
		clearTimeout(this.ghostTimer);
		const tabs = [...(this.tabs || [])];
		const index = tabs.findIndex((tab) => tab.id === document.id);
		this.rememberKind(document.id, document.kind);
		if (index >= 0) tabs[index] = { id: document.id, name: document.name };
		else tabs.push({ id: document.id, name: document.name });
		this.tabs = tabs;
		this.document = document;
		this.recent = rememberRecent(document.id, document.name);
		this.storeTabs();
		this.error = '';
		this.tool = 'select';
		this.face = '';
		this.faceStart = null;
		this.faceTriangle = null;
		this.selected = '';
		this.picked = [];
		this.compoundPick = '';
		this.compoundAnchor = '';
		this.edgeMarks = [];
		this.stopEdge();
		this.activeBody = '';
		this.stopMove();
		this.applyShown(document);
		this.previewId = '';
		this.ghosts = [];
		this.shownParts = [];
		this.ghostCache = new Map();
		this.partials = [];
		this.sketchId = '';
		this.sketching = false;
		this.measuring = false;
		this.measurePoints = [];
		this.measureText = '';
		this.selection = { points: [], entities: [] };
		if (this.panelOpen('section')) this.armSection();
		this.revision += 1;
		this.status = this.kernelNote();
		void this.refreshShares();
		this.watchLive();
		if (document.kind === 'assembly') void this.refreshDocuments().finally(() => { void this.rememberPartTrees(); });
		else void this.rememberPartTrees();
	}

	applyShown(document: CadDocument) {
		this.revealed = [...(document.revealed || [])];
		this.concealed = [...(document.concealed || [])];
		this.folded = [...(document.folded || [])];
	}

	/** Asks before a tab with unsaved changes closes. Delete and move pass sure so they are not asked twice. */
	async closeTab(id: string, sure = false) {
		if (!sure && id && isDirty(id)) {
			this.closeAsk = id;
			return;
		}
		return this.trackFile('Closing…', () => this.closeTabNow(id));
	}

	async closeTabNow(id: string) {
		if (this.closeAsk === id) this.closeAsk = '';
		const tabs = (this.tabs || []).filter((tab) => tab.id !== id);
		this.tabs = tabs;
		if (this.document?.id !== id) {
			this.storeTabs();
			return;
		}
		await this.flushWork();
		if (this.document?.id !== id) return;
		this.dropPosePreview();
		this.stopMotion();
		this.document = null;
		this.releaseView();
		if (tabs.length) {
			await this.openTab(tabs[tabs.length - 1].id, true);
			if (!this.document) this.storeTabs();
		} else {
			this.storeTabs();
			this.status = 'No part open';
			this.watchLive();
		}
	}

	closeSheet() {
		const id = String(this.closeAsk || '');
		const tab = (this.tabs || []).find((item: { id: string; name?: string }) => item.id === id);
		const name = tab?.name || 'This part';
		const dismiss = () => { this.closeAsk = ''; };
		const close = () => { this.closeAsk = ''; void this.closeTab(id, true); };
		return html`<div class="sheet" @click=${dismiss}>
			<div class="dialog" role="dialog" aria-label="Are you sure?" @click=${(event: Event) => event.stopPropagation()}>
				<header>Are you sure?</header>
				<p>${name} has changes that are not saved.</p>
				<div class="actions"><button class="quiet" type="button" @click=${dismiss}>Cancel</button><button type="button" @click=${close}>Close</button></div>
			</div>
		</div>`;
	}

	/** Drop the model, overlays, and selection left behind by the part that just closed. */
	releaseView() {
		this.ghostStamp = (this.ghostStamp || 0) + 1;
		clearTimeout(this.ghostTimer);
		clearTimeout(this.partialTimer);
		this.ghosts = [];
		this.shownParts = [];
		this.partials = [];
		this.previewId = '';
		this.picked = [];
		this.selected = '';
		this.compoundPick = '';
		this.compoundAnchor = '';
		this.face = '';
		this.faceStart = null;
		this.faceTriangle = null;
		this.edgeMarks = [];
		this.edgePick = '';
		this.sketchId = '';
		this.sketching = false;
		this.measuring = false;
		this.measurePoints = [];
		this.measureText = '';
		this.revision += 1;
	}

	orderTabs(ids: string[]) {
		const current = [...(this.tabs || [])] as { id: string; name: string }[];
		const byId = new Map(current.map((tab) => [tab.id, tab]));
		const next = ids.map((id) => byId.get(id)).filter((tab): tab is { id: string; name: string } => !!tab);
		for (const tab of current) if (!next.includes(tab)) next.push(tab);
		if (next.length !== current.length || next.every((tab, index) => tab === current[index])) return;
		this.tabs = next;
		this.storeTabs();
	}

	storeTabs() {
		const tabs = (this.tabs || []).map((tab: { id: string; name: string }) => ({ id: tab.id, name: tab.name }));
		const stored = this.user?.guest ? tabs.filter((tab: { id: string }) => knownHome(tab.id) !== 'account') : tabs;
		const active = this.document?.id && stored.some((tab: { id: string }) => tab.id === this.document.id) ? this.document.id : (stored[0]?.id || '');
		writeOpenTabs(this.user?.id || 'guest', stored, active);
	}

	async createDocument(kind: string) {
		return this.trackFile('Creating…', async () => {
			const names: Record<string, string> = { blank: 'Part', assembly: 'Assembly' };
			const created = await api('/documents', { method: 'POST', body: { kind, name: names[kind] || 'Part' } });
			rememberHome(created.id, this.user?.guest ? 'computer' : 'account');
			await this.refreshDocuments();
			this.adopt(created);
			return created;
		});
	}

	isAssembly(document = this.document as CadDocument | null) {
		return document?.kind === 'assembly';
	}

	/** Map a drawn body id such as part-1:body-1 back to the inserted part. */
	resolvePickId(id: string) {
		const document = this.document as CadDocument | null;
		if (!document?.instances?.length) return id;
		if (document.instances.some((item) => item.id === id || id.startsWith(`${item.id}:`))) return id;
		const featureId = id.split('.')[0];
		const owners = document.instances.filter((item) => (item.features || []).some((feature) => feature.id === featureId) || (item.bodies || []).some((body) => body.id === featureId || (body.features || []).includes(featureId)));
		if (owners.length === 1) return `${owners[0].id}:${featureId}`;
		return id;
	}

	/** An op aimed at a row inside an inserted part. Visibility stays on the assembly. */
	linkedOp(op: { type: string; [key: string]: unknown }): Instance | null {
		if (!this.isAssembly()) return null;
		if (op.type === 'shown') return null;
		const raw = JSON.stringify(op);
		for (const instance of this.document?.instances || []) {
			if (raw.includes(`${instance.id}:`)) return instance;
		}
		return null;
	}

	partTabNote(): string {
		return 'Open this part in its own tab to change it.';
	}

	/** A feature, body, or folder inside an inserted part. The part row itself is the assembly's. */
	insidePart(id: string): Instance | null {
		const owned = this.ownerOf(id);
		return owned?.local ? owned.instance : null;
	}

	partInspectLocked(): string {
		const ids = [String(this.selected || ''), ...((this.picked || []) as string[])];
		return ids.some((id) => this.insidePart(id)) ? this.partTabNote() : '';
	}

	sourceVersions(): Record<string, number> {
		const versions: Record<string, number> = {};
		for (const item of this.documents || []) {
			if (item.kind === 'assembly') continue;
			versions[item.id] = Number(item.version) || 1;
		}
		return versions;
	}

	beginInsert() {
		if (!this.isAssembly()) {
			this.status = 'Open an assembly, or create one from File, New assembly.';
			return;
		}
		this.importInsert = true;
		if (this.user?.guest && !driveConfigured()) {
			void this.pickComputer();
			return;
		}
		this.fileAsk = 'insert';
	}

	async insertPart(sourceId: string) {
		const document = this.document as CadDocument | null;
		if (!document || !this.isAssembly(document)) return;
		const assemblyHome = knownHome(document.id) || (this.user?.guest ? 'computer' : 'account');
		const sourceHome = this.filePlace === 'account' && !this.user?.guest ? 'account' : this.filePlace === 'drive' ? 'drive' : 'computer';
		if (assemblyHome !== sourceHome) {
			this.error = assemblyHome === 'account' ? 'Copy this part to your account before inserting it.' : assemblyHome === 'drive' ? 'Copy this part to Google Drive before inserting it.' : 'Copy this part to this computer before inserting it.';
			return;
		}
		this.chooser = false;
		this.inserting = false;
		try {
			const source = this.driveFile(sourceId) ? (await this.openDrive(sourceId)).id : this.diskFile(sourceId) ? (await this.openDisk(sourceId)).id : sourceId;
			const next = await api('/document/' + document.id + '/insert', { method: 'POST', body: { source, version: document.version } });
			this.takeServer(document.id, next);
			const instance = (next.instances || []).slice(-1)[0];
			if (instance) {
				this.selected = instance.id;
				this.picked = [instance.id];
			}
			this.status = instance ? `Inserted ${instance.name}.` : 'Inserted part.';
			await this.refreshDocuments();
		} catch (error) {
			this.error = (error as Error).message;
		}
	}

	async updateInstance(instanceId: string, quiet = false) {
		const document = this.document as CadDocument | null;
		if (!document || !this.isAssembly(document)) return;
		try {
			const next = await api('/document/' + document.id + '/instance', { method: 'POST', body: { instance: instanceId, version: document.version } });
			this.takeServer(document.id, next);
			if (!quiet) this.status = 'Updated from the saved part.';
			await this.refreshDocuments();
		} catch (error) {
			this.error = (error as Error).message;
		}
	}

	/** Older inserts missed the part tree. A shelled assembly file can also miss solid meshes. Fill both from the part when it is still here. */
	async rememberPartTrees() {
		const assembly = this.document as CadDocument | null;
		if (!assembly || !this.isAssembly(assembly)) return;
		for (const instance of [...(assembly.instances || [])]) {
			if (this.document?.id !== assembly.id) return;
			const missingTree = !instance.features;
			const missingMesh = (instance.bodies || []).some((body) => !body.mesh?.indices?.length)
				|| (!(instance.bodies || []).length && !!(instance.features || []).length);
			if (!missingTree && !missingMesh) continue;
			try {
				const source = await api('/document/' + instance.source) as CadDocument;
				if (this.document?.id !== assembly.id) return;
				// Empty meshes need a refill even when the part file was reopened at a new version.
				if (!missingMesh && Number(source.version) !== instance.version) continue;
				await this.updateInstance(instance.id, true);
			} catch {
				/* The part file is not on this computer. The copied tree can still be built. */
			}
		}
		if (this.document?.id !== assembly.id || !this.document) return;
		const missing = (this.document.instances || []).some((instance) => (instance.features || []).length && (instance.bodies || []).some((body) => body.features?.length && !body.mesh?.indices?.length));
		if (!missing) return;
		this.markWorking('Opening assembly…');
		try {
			const { refillAssemblyMeshes } = await import('@/kernel/Plate');
			const filled = await refillAssemblyMeshes(this.document);
			if (!filled || this.document?.id !== assembly.id) return;
			this.document = { ...this.document, instances: [...(this.document.instances || [])] };
			this.revision += 1;
			await this.keepAssemblyMeshes(this.document);
		} finally {
			this.clearWorking();
		}
	}

	/** Remember triangles rebuilt from an assembly's own tree so the next open does not build them again. */
	async keepAssemblyMeshes(document: CadDocument) {
		if (knownHome(document.id) === 'account') return;
		const part = await readPart('guest', document.id);
		if (!part?.document) return;
		await savePart({ ...part, document, name: document.name, updated: document.updated || part.updated });
	}

	/** A new part file beside the assembly, then inserted. Model it from its own tab. */
	async addAssemblyPart() {
		const assembly = this.document as CadDocument | null;
		if (!assembly || !this.isAssembly(assembly)) {
			this.status = 'Open an assembly first.';
			return;
		}
		const label = nextPartLabel(assembly);
		const fileName = `${assembly.name} - ${label}`.trim().slice(0, 120);
		try {
			const created = await api('/documents', { method: 'POST', body: { kind: 'blank', name: fileName } }) as CadDocument;
			const home = knownHome(assembly.id) || (this.user?.guest ? 'computer' : 'account');
			rememberHome(created.id, home);
			if (home === 'account') {
				const listed = (this.documents || []).find((item: { id: string; folder?: string }) => item.id === assembly.id);
				const folder = listed?.folder || '';
				if (folder) await this.fileApi('/document/' + created.id + '/folder', { method: 'POST', body: { folder } });
			}
			if (home === 'drive') {
				const folder = driveFolderFor(assembly.id);
				const text = await this.localPartText(created.id, created.name);
				const file = await writeDriveText(folder, created.name, text);
				rememberDriveFile(created.id, file, folder);
			}
			await this.refreshDocuments();
			const before = (this.document?.instances || []).length;
			this.filePlace = home === 'account' && !this.user?.guest ? 'account' : home === 'drive' ? 'drive' : 'computer';
			await this.insertPart(created.id);
			if ((this.document?.instances || []).length > before) this.status = `Added ${fileName}. Open it in its own tab to model it.`;
		} catch (error) {
			this.error = (error as Error).message;
		}
	}

	ownerOf(id: string): { instance: Instance; local: string } | null {
		if (!id || !this.isAssembly()) return null;
		for (const instance of this.document?.instances || []) {
			if (id === instance.id) return { instance, local: '' };
			const prefix = `${instance.id}:`;
			if (id.startsWith(prefix)) return { instance, local: id.slice(prefix.length) };
		}
		return null;
	}

	/** The inserted part the selection belongs to. */
	linkedInstance(): Instance | null {
		const selected = this.ownerOf(String(this.selected || ''));
		if (selected) return selected.instance;
		const sketch = this.ownerOf(String(this.sketchId || ''));
		if (sketch) return sketch.instance;
		const instances = this.document?.instances || [];
		return instances.length === 1 ? instances[0] : null;
	}

	partStale(instance: Instance): boolean {
		const known = Number(this.sourceVersions()[instance.source] || 0);
		return known > instance.version;
	}

	partView(instance: Instance): CadDocument {
		return {
			id: instance.source,
			name: instance.name,
			kind: 'part',
			version: instance.version,
			parameters: { ...(instance.parameters || {}) },
			features: instance.features || [],
			bodies: instance.bodies || [],
			folders: instance.folders || [],
			muted: instance.muted,
			rollback: instance.rollback,
		} as CadDocument;
	}

	/** Properties stay on the assembly. A row inside a part is locked, so its sizes are not edited here. */
	inspector(): { document: CadDocument | null; selected: string; picked: string[] } {
		const document = this.document as CadDocument | null;
		const selected = String(this.selected || '');
		const picked = [...(this.picked || [])] as string[];
		return { document, selected, picked };
	}

	/** Features the view can select. An inserted part keeps its own names, prefixed so two parts can both contain cube-1. */
	viewFeatures(): Feature[] {
		const document = this.document as CadDocument | null;
		if (!document) return [];
		if (!this.isAssembly(document)) return document.features || [];
		const features = [...(document.features || [])];
		for (const instance of document.instances || []) {
			for (const feature of instance.features || []) features.push(prefixFeature(feature, instance.id));
		}
		return features;
	}

	viewParameters(): Record<string, number> {
		const document = this.document as CadDocument | null;
		if (!document || !this.isAssembly(document)) {
			const sketch = this.sketchFeature();
			const owned = sketch ? this.ownerOf(String(sketch.id || '')) : null;
			if (owned?.instance.parameters) return owned.instance.parameters;
			return (document?.parameters || {}) as Record<string, number>;
		}
		const parameters: Record<string, number> = { ...(document.parameters || {}) };
		for (const instance of document.instances || []) {
			for (const [key, value] of Object.entries(instance.parameters || {})) parameters[`${instance.id}:${key}`] = value;
		}
		const active = this.ownerOf(String(this.sketchId || '')) || this.ownerOf(String(this.selected || ''));
		if (active?.instance.parameters) Object.assign(parameters, active.instance.parameters);
		return parameters;
	}

	/** The part shapes, written the way a single part is, so selection, ghosts, and sketches use one path. */
	shapeDocument(): CadDocument | null {
		const document = this.document as CadDocument | null;
		if (!document || !this.isAssembly(document)) return document;
		return { ...document, features: this.viewFeatures(), bodies: this.assemblyBodies(), parameters: this.viewParameters() };
	}

	/** Keep an inserted part's own file up to date when this browser can still write it. */
	async persistPartDisk(sourceId: string) {
		try {
			if (knownHome(sourceId) === 'account') return;
			const part = await localCall('/document/' + sourceId + '?mesh=0', {}, 'guest');
			const name = String(part?.name || 'Part');
			const text = JSON.stringify({ cad: 1, name, document: { ...part, name } }, null, 2);
			if (knownHome(sourceId) === 'drive' || driveFileFor(sourceId)) {
				const file = driveFileFor(sourceId);
				if (!file) return;
				await writeDriveText(driveFolderFor(sourceId), name, text, file);
				return;
			}
			if (await writeKnownFile(sourceId, text)) return;
			let path = diskPathFor(sourceId);
			if (!path || this.computerAccess !== 'ready') return;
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
			this.error = (error as Error).message;
		}
	}

	onMenu(event: CustomEvent) {
		const name = event.detail.name;
		this.menu = this.menu === name ? '' : name;
		if (this.menu === 'file') void this.fillRecentSizes();
	}

	/** Recent rows with the modified time, and the file size when this computer has the file. */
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
		for (const item of this.documents || []) note(item.id, item.updated, item.bytes);
		for (const item of this.computerFiles || []) {
			note(item.id, item.updated, item.bytes);
			const linked = documentForDiskPath(item.id);
			if (linked) note(linked, meta.get(linked)?.updated || item.updated, item.bytes);
		}
		const open = this.document as { id?: string; updated?: string } | null;
		if (open?.id) note(open.id, open.updated);
		for (const item of this.recent || []) {
			const known = knownDiskBytes(diskPathFor(item.id));
			if (typeof known === 'number') note(item.id, undefined, known);
		}
		return (this.recent || []).map((item: { id: string; name: string }) => {
			const found = meta.get(item.id) || {};
			const detail = [partWhen(found.updated), formatBytes(found.bytes)].filter(Boolean).join(' · ');
			const mark = this.tabMark(item.id);
			return { id: item.id, name: item.name, detail, place: mark.place, where: mark.where, disabled: mark.place === 'cloud' && !!this.user?.guest };
		});
	}

	async fillRecentSizes() {
		const paths = [...new Set((this.recent || []).map((item: { id: string }) => diskPathFor(item.id)).filter((path: string) => path && knownDiskBytes(path) === undefined))];
		if (!paths.length) return;
		await Promise.all(paths.map((path: string) => readDiskBytes(path)));
		if (this.menu !== 'file') return;
		this.recent = (this.recent || []).slice();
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
		}
		else if (detail.action === 'signout') void this.signOut();
		else if (detail.action === 'undo') this.undo().catch((error) => { this.error = error.message; });
		else if (detail.action === 'redo') this.redo().catch((error) => { this.error = error.message; });
		else if (detail.action === 'copy') this.copySelection();
		else if (detail.action === 'paste') this.pasteSelection();
		else if (detail.action === 'delete') this.deleteSelection();
		else if (detail.action === 'sketch') {
			if (detail.plane) this.startSketch(detail.plane);
			else this.toggleSketch();
		}
		else if (detail.action === 'end-mode') this.endMode();
		else if (detail.action === 'panels') this.togglePanel(detail.panel);
		else if (detail.action === 'measure') this.toggleMeasure();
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

	openDrawing() {
		if (!this.document) {
			this.status = 'Open a part to draw it.';
			return;
		}
		this.drawing = !this.drawing;
		this.status = this.drawing ? 'Drawing. Third angle, one view at a time, sizes in millimetres.' : this.kernelNote();
	}

	closeDrawing() {
		this.drawing = false;
		this.status = this.kernelNote();
	}

	runCommand(command: string) {
		if (command === 'drawing') {
			this.openDrawing();
			return;
		}
		if (this.isAssembly()) {
			const count = this.document?.instances?.length || 0;
			this.status = count ? this.partTabNote() : 'Add a new part, or insert one you have saved.';
			return;
		}
		if (command === 'merge' || command === 'diff' || command === 'intersect') {
			this.combine(command);
			return;
		}
		this.compoundPick = '';
		this.compoundAnchor = '';
		this.noteUse(command);
		const follow = (body: Record<string, unknown>) => {
			void this.runFeature(body).then((ok) => { if (ok) this.advanceGuide(command); }, () => undefined);
		};
		if (command === 'new') follow({ command: 'extrude', mode: 'new', ...this.sketchTarget() });
		else if (command === 'both') follow({ command: 'extrude', extent: 'both', ...this.sketchTarget() });
		else if (command === 'until') {
			const until = String(this.face || '');
			if (!until) {
				this.status = 'Pick a flat face, then extrude to it.';
				return;
			}
			const toward = this.faceNormal();
			follow({ command: 'extrude', extent: 'face', until, ...(toward ? { toward } : {}), ...this.sketchTarget() });
		}
		else if (command === 'shell') follow({ command, face: String(this.face || ''), ...(this.selected ? { target: String(this.selected) } : {}) });
		else if (command === 'slice') follow({ command, ...(this.selected ? { target: String(this.selected) } : {}) });
		else if (command === 'sheet' || command === 'bend' || command === 'flat') follow({ command, ...this.sketchTarget(), ...(this.selected ? { target: String(this.selected) } : {}) });
		else if (command === 'fillet' || command === 'chamfer') {
			if (this.edgePick === command) {
				this.stopEdge();
				this.status = this.kernelNote();
			} else this.beginEdge(command);
			return;
		}
		else if (command === 'loft') {
			const open = (this.picked || []).filter((id: string) => sketchRole(this.document?.features?.find((item: Feature) => item.id === id)) === 'open');
			if (open.length > 1) {
				this.status = 'A loft takes one guide rail. Leave one open sketch selected.';
				return;
			}
			follow({ command, ...this.loftTarget() });
		}
		else if (command === 'sweep') follow({ command, ...this.sweepTarget() });
		else follow({ command, ...(command === 'extrude' || command === 'revolve' ? this.sketchTarget() : {}) });
	}

	mirrorSketch() {
		const sketch = this.sketchFeature();
		if (!sketch || sketch.type !== 'sketch') {
			this.status = 'Start a sketch first.';
			return;
		}
		const ids = new Set<string>();
		const take = (ref: string) => {
			const parsed = parseItemRef(ref);
			if (parsed?.sketch === sketch.id) ids.add(parsed.item);
		};
		for (const id of [...(this.picked || []), this.selected]) take(String(id || ''));
		for (const id of [...(this.selection?.entities || []), ...(this.selection?.points || [])]) {
			const owner = itemOwning(sketch, String(id || ''));
			if (owner) ids.add(owner.id);
		}
		const items = (sketch.items || []).filter((item) => ids.has(item.id));
		if (!items.length) {
			this.status = 'Select the shapes to mirror. Select a line with them to mirror across that line.';
			return;
		}
		const lines = items.filter((item) => item.kind === 'line');
		const shapes = items.filter((item) => item.kind !== 'line');
		if (lines.length > 1 && shapes.length) {
			this.status = 'Select one line to mirror across.';
			return;
		}
		const axis = lines.length === 1 && shapes.length ? lines[0].id : '';
		const mirror = axis ? shapes.map((item) => item.id) : items.map((item) => item.id);
		this.commit({ sketch: { mirror: { items: mirror, ...(axis ? { axis } : {}) } } });
	}

	sweepTarget(): { sketches?: string[] } {
		const ids: string[] = [];
		const take = (id: string) => {
			if (!id || ids.includes(id)) return;
			if (this.partFeature(id)?.type === 'sketch') ids.push(id);
		};
		for (const id of this.picked || []) take(String(id || ''));
		take(String(this.sketchTarget().sketch || ''));
		return ids.length ? { sketches: ids.slice(0, 8) } : {};
	}

	loftTarget(): { sketches?: string[]; guide?: string } {
		const closed: string[] = [];
		const open: string[] = [];
		for (const id of this.picked || []) {
			const feature = this.partFeature(id);
			const role = sketchRole(feature);
			if (role === 'closed') closed.push(id);
			else if (role === 'open') open.push(id);
		}
		const guide = open[0] ? { guide: open[0] } : {};
		if (closed.length >= 2) return { sketches: closed.slice(0, 8), ...guide };
		const one = closed[0] || this.sketchTarget().sketch;
		return { ...(one ? { sketches: [one] } : {}), ...guide };
	}

	partFeature(id: string): Feature | undefined {
		const owned = this.ownerOf(id);
		if (owned?.local) return (owned.instance.features || []).find((item) => item.id === owned.local);
		return this.document?.features?.find((item: Feature) => item.id === id);
	}

	sketchTarget(): { sketch?: string } {
		const selected = String(this.selected || '');
		if (this.partFeature(selected)?.type === 'sketch') return { sketch: selected };
		if (this.sketchId) return { sketch: String(this.sketchId) };
		return {};
	}

	faceNormal(): [number, number, number] | null {
		const document = this.document as CadDocument | null;
		const triangle = this.faceTriangle;
		const face = String(this.face || '');
		if (!document || !face || !Number.isInteger(triangle) || (triangle as number) < 0) return null;
		const index = triangle as number;
		const body = (document.bodies || []).find((item) => item.mesh?.groups?.some((group) => group.id === face));
		const mesh = body?.mesh;
		if (!mesh || index + 2 >= mesh.indices.length) return null;
		const corner = (slot: number) => {
			const vertex = Number(mesh.indices[slot]) * 3;
			return [Number(mesh.positions[vertex]), Number(mesh.positions[vertex + 1]), Number(mesh.positions[vertex + 2])];
		};
		const a = corner(index);
		const b = corner(index + 1);
		const c = corner(index + 2);
		const ux = b[0] - a[0];
		const uy = b[1] - a[1];
		const uz = b[2] - a[2];
		const vx = c[0] - a[0];
		const vy = c[1] - a[1];
		const vz = c[2] - a[2];
		const local = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
		const matrix = placementMatrix(body?.placement);
		return [
			matrix[0] * local[0] + matrix[1] * local[1] + matrix[2] * local[2],
			matrix[4] * local[0] + matrix[5] * local[1] + matrix[6] * local[2],
			matrix[8] * local[0] + matrix[9] * local[1] + matrix[10] * local[2],
		];
	}

	workingInto(): string {
		const document = this.document as CadDocument | null;
		if (!document) return '';
		const bodies = document.bodies || [];
		const features = document.features || [];
		const chosen = this.bodyOf(bodies, features, String(this.selected || '')) || this.bodyOfFace(bodies);
		if (chosen) {
			this.activeBody = chosen;
			return chosen;
		}
		if (this.activeBody && bodies.some((body) => body.id === this.activeBody)) return this.activeBody;
		return bodies[bodies.length - 1]?.id || '';
	}

	bodyOf(bodies: Body[], features: Feature[], id: string): string {
		if (!id) return '';
		const host = hostOf(features, bodies, id);
		if (host) return host.body.id;
		const ref = parseItemRef(id);
		if (!ref) return '';
		return hostOf(features, bodies, ref.sketch)?.body.id || '';
	}

	featureBody(body: Record<string, unknown>): string {
		const document = this.document as CadDocument | null;
		const ids = [body.sketch, ...(Array.isArray(body.sketches) ? body.sketches : [])].filter((id): id is string => typeof id === 'string' && !!id);
		for (const id of ids) {
			const host = document?.bodies?.find((item) => item.features.includes(id));
			if (host) return host.id;
		}
		return this.workingInto();
	}

	bodyOfFace(bodies: Body[]): string {
		const face = String(this.face || '');
		if (!face) return '';
		const body = bodies.find((item) => item.mesh?.groups?.some((group) => group.id === face) || item.features.some((id) => face.startsWith(`${id}.`)));
		return body?.id || '';
	}

	async runFeature(body: Record<string, unknown>) {
		const command = String(body.command || '');
		const labels: Record<string, string> = {
			merge: 'Merging…',
			diff: 'Cutting…',
			intersect: 'Intersecting…',
			fillet: 'Rounding…',
			chamfer: 'Chamfering…',
			shell: 'Shelling…',
			extrude: 'Extruding…',
			cut: 'Cutting…',
			revolve: 'Revolving…',
			sweep: 'Sweeping…',
			loft: 'Lofting…',
			pattern: 'Patterning…',
			mirror: 'Mirroring…',
			slice: 'Slicing…',
		};
		if (labels[command] || (!isDroppedShape(command) && command && command !== 'sketch' && command !== 'box')) {
			this.workingLabel = labels[command] || `Working on ${command}…`;
		}
		return this.enqueueEdit(() => this.applyFeature(body));
	}

	async applyFeature(body: Record<string, unknown>): Promise<boolean> {
		if (!this.document) return false;
		await this.drainQueue();
		if (!this.document) return false;
		if (this.isAssembly()) {
			this.status = this.partTabNote();
			return false;
		}
		const command = String(body.command || '');
		if (isDroppedShape(command) && !body.distance && !body.radius) {
			await this.runShape(command);
			return true;
		}
		const version = this.document.version ?? 1;
		const compound = command === 'merge' || command === 'diff' || command === 'intersect';
		const into = compound ? '' : typeof body.into === 'string' && body.into ? String(body.into) : this.featureBody(body);
		const sent = into ? { ...body, into } : body;
		try {
			const document = await api('/document/' + this.document.id + '/feature', { method: 'POST', body: { ...sent, version } });
			const tabs = (this.tabs || []).map((tab) => tab.id === document.id ? { id: document.id, name: document.name } : tab);
			this.tabs = tabs;
			this.document = document;
			this.forgetMissing(document);
			this.error = '';
			this.revision += 1;
			if (body.command === 'sketch' || body.command === 'box') {
				const sketches = document.features.filter((feature: Feature) => feature.type === 'sketch');
				this.sketchId = sketches.length ? sketches[sketches.length - 1].id : '';
				this.selected = this.sketchId;
				this.picked = this.selected ? [this.selected] : [];
				if (body.command === 'sketch' && this.sketchId) {
					this.sketching = true;
					this.releaseSketchTool();
				}
			} else {
				const added = document.features[document.features.length - 1];
				this.selected = added?.id || '';
				this.picked = this.selected ? [this.selected] : [];
				this.tool = 'select';
				this.sketching = false;
			}
			if (body.command === 'bend' || body.command === 'flat') {
				const sheet = document.features.find((feature: Feature) => feature.type === 'sheet' && feature.id === String(body.target || ''))
					|| [...document.features].reverse().find((feature: Feature) => feature.type === 'sheet');
				if (sheet) {
					this.selected = sheet.id;
					this.picked = [sheet.id];
				}
			}
			if (body.command === 'shell') {
				const opened = document.features.find((feature: Feature) => feature.id === this.selected);
				const bottom = String(opened?.face || '').endsWith('.start');
				this.status = `Opened the ${bottom ? 'bottom' : 'top'}. The wall is the thickness that stays.`;
			} else if (body.command === 'slice') this.status = 'Slice. Start and end are degrees around the axis, turning counter-clockwise. Pivot moves where the axis passes through. Slice again to cut another wedge.';
			else if (body.command === 'sheet') this.status = 'Sheet. Bend folds it across the sketch. Flat pattern shows the blank.';
			else if (body.command === 'bend') this.status = 'Bend added. The side past the line lifts by the angle.';
			else if (body.command === 'flat') {
				const sheet = document.features.find((feature: Feature) => feature.id === this.selected);
				this.status = sheet?.flat ? 'Flat pattern. The bends are off.' : 'Folded sheet.';
			} else this.status = this.sketching ? this.sketchHint() : this.kernelNote();
			await this.refreshDocuments();
			return true;
		} catch (error) {
			if (await this.conflicted(error)) return false;
			if (await this.keepLocal(error, version, { type: 'feature', command: sent })) return false;
			this.error = (error as Error).message;
			return false;
		}
	}

	async runShape(command: string) {
		if (!this.document) return;
		const version = this.document.version ?? 1;
		const into = this.workingInto();
		const preview = addShape(this.document, command, into);
		const stamp = ++this.meshStamp;
		this.document = preview.document;
		this.selected = preview.featureId;
		this.picked = preview.featureId ? [preview.featureId] : [];
		this.tool = 'select';
		this.error = '';
		this.revision += 1;
		this.touchPart();
		const painted = this.paintBody(preview.document.id, preview.bodyId, stamp);
		try {
			const document = await api('/document/' + preview.document.id + '/feature', { method: 'POST', body: { command, version, ...(into ? { into } : {}) } });
			const tabs = (this.tabs || []).map((tab) => tab.id === document.id ? { id: document.id, name: document.name } : tab);
			this.tabs = tabs;
			this.document = document;
			this.selected = document.features[document.features.length - 1]?.id || preview.featureId;
			this.picked = this.selected ? [this.selected] : [];
			this.error = '';
			this.revision += 1;
			this.status = this.kernelNote();
			await this.refreshDocuments();
		} catch (error) {
			if (await this.conflicted(error)) return;
			if (this.unreachable(error)) {
				await painted;
				await enqueueOp(preview.document.id, version, { type: 'feature', command: into ? { command, into } : { command } });
				if (this.document?.id === preview.document.id) this.document = { ...this.document, version: version + 1 };
				this.status = 'Kept on this computer. It will sync when the server is back.';
				this.scheduleSync();
				return;
			}
			this.error = (error as Error).message;
		}
	}

	toggleReveal(id: string) {
		const document = this.document as CadDocument | null;
		if (!document) return;
		if (this.isAssembly(document) && document.instances?.some((item) => item.id === id || id.startsWith(`${item.id}:`))) {
			const concealed = new Set<string>(this.concealed || []);
			if (concealed.has(id)) concealed.delete(id);
			else concealed.add(id);
			this.concealed = [...concealed];
			this.document = { ...document, revealed: this.revealed || [], concealed: this.concealed, folded: this.folded || [] };
			this.scheduleShown();
			return;
		}
		const bodies = document.bodies || [];
		const revealed = new Set<string>(this.revealed || []);
		const concealed = new Set<string>(this.concealed || []);
		const view = { revealed: [...revealed], concealed: [...concealed] };
		const ids = this.chosenIds(id).filter((each) => document.features.some((feature) => feature.id === each) || bodies.some((body) => body.id === each) || !!parseItemRef(each));
		const targets = ids.length ? ids : [id];
		const wantHidden = !partHidden(id, document.features, bodies, [...revealed], [...concealed]);
		let changed = false;
		for (const each of targets) {
			if (eyeLocked(document, each, view)) continue;
			const hidden = partHidden(each, document.features, bodies, [...revealed], [...concealed]);
			if (hidden === wantHidden) continue;
			changed = true;
			if (eyeOf(document, each, view) === 'reveal') {
				if (hidden) {
					concealed.delete(each);
					revealed.add(each);
				} else revealed.delete(each);
			} else if (hidden) {
				concealed.delete(each);
			} else {
				revealed.delete(each);
				concealed.add(each);
			}
		}
		if (!changed) return;
		this.revealed = [...revealed];
		this.concealed = [...concealed];
		this.document = { ...document, revealed: this.revealed, concealed: this.concealed, folded: this.folded };
		this.scheduleShown();
		if (this.moveId && !this.shapeVisible(this.moveId)) {
			this.stopMove();
			this.status = this.kernelNote();
		}
		void this.refreshGhosts();
		void this.refreshPartials();
	}

	previewPart(id: string) {
		const next = String(id || '');
		if (this.previewId === next) return;
		this.previewId = next;
		void this.refreshGhosts();
	}

	foldPart(id: string) {
		const document = this.document as CadDocument | null;
		if (!document || !id) return;
		const folded = new Set<string>(this.folded || []);
		if (folded.has(id)) folded.delete(id);
		else folded.add(id);
		this.folded = [...folded];
		this.document = { ...document, folded: this.folded };
		this.scheduleShown();
	}

	/** The eye updates at once. Later clicks replace an unsaved one, so an older reply cannot show a part the user has already hidden. */
	scheduleShown() {
		this.shownDirty = true;
		if (this.shownFlight) return;
		this.shownFlight = true;
		void this.enqueueEdit(() => this.flushShown());
	}

	async flushShown() {
		try {
			while (this.shownDirty && this.document) {
				this.shownDirty = false;
				await this.drainQueue();
				if (!this.document) return;
				const id = this.document.id;
				const version = this.document.version ?? 1;
				const op = {
					type: 'shown',
					revealed: [...(this.revealed || [])],
					concealed: [...(this.concealed || [])],
					folded: [...(this.folded || [])],
				};
				try {
					const remote = await api('/document/' + id, { method: 'PATCH', body: { version, op } });
					if (this.document?.id !== id) return;
					this.takeServer(id, remote, true);
				} catch (error) {
					if (await this.conflicted(error)) {
						this.shownDirty = false;
						return;
					}
					if (await this.keepLocal(error, version, op)) continue;
					this.error = (error as Error).message;
					return;
				}
			}
		} finally {
			this.shownFlight = false;
			if (this.shownDirty && this.document) this.scheduleShown();
		}
	}

	/** Ends the waiting command. A constraint cancels first, then a sketch, then the other modes. */
	endMode() {
		if (this.compoundPick) {
			const anchor = String(this.compoundAnchor || '');
			this.compoundPick = '';
			this.compoundAnchor = '';
			if (anchor) {
				this.picked = [anchor];
				this.selected = anchor;
			}
			this.status = this.kernelNote();

			return;
		}
		if (this.constraint) {
			this.constraint = '';
			this.live = '';
			this.tool = 'select';
			this.status = this.sketching ? this.sketchHint() : this.kernelNote();

			return;
		}
		if (this.sketching) {
			this.finishSketch();
			return;
		}
		this.stopEdge();
		this.tool = 'select';
		this.measuring = false;
		this.measurePoints = [];
		this.measureText = '';
		this.constraint = '';
		this.live = '';
		this.sketchAnchor = null;
		this.status = this.kernelNote();
	}

	togglePanel(panel: string) {
		const hidden = new Set<string>(this.hiddenPanels || []);
		const shown = this.panelsShown();
		if (panel === 'left' || panel === 'right') {
			if (shown[panel]) hidden.add(panel);
			else {
				hidden.delete(panel);
				const list = panel === 'left' ? this.leftPanels : this.rightPanels;
				if (!list.some((id: string) => !hidden.has(id))) for (const id of list) hidden.delete(id);
			}
		} else if (panel === 'messages') {
			if (shown.messages) {
				hidden.add('messages');
				this.commsOpen = false;
			} else hidden.delete('messages');
		} else if (dockItems.includes(panel)) {
			if (!(this.leftPanels || []).includes(panel) && !(this.rightPanels || []).includes(panel)) this.rightPanels = [...(this.rightPanels || []), panel];
			if (shown[panel]) hidden.add(panel);
			else {
				hidden.delete(panel);
				hidden.delete(this.leftPanels.includes(panel) ? 'left' : 'right');
			}
		}
		this.hiddenPanels = [...hidden];
		this.saveLayout();
		if (!this.panelOpen('help')) this.tour = 'stopped';
		if (panel === 'section') {
			if (this.panelOpen('section')) this.armSection();
			else this.status = this.kernelNote();
		}
	}

	panelOpen(id: string): boolean {
		return !!this.panelsShown()[id];
	}

	panelsShown(): Record<string, boolean> {
		const hidden = new Set<string>(this.hiddenPanels || []);
		const left = this.panelsOn('left').length > 0;
		const right = this.panelsOn('right').length > 0;
		const placed = (id: string) => {
			const side = (this.leftPanels || []).includes(id) ? 'left' : (this.rightPanels || []).includes(id) ? 'right' : '';
			return !!side && !hidden.has(id) && !hidden.has(side);
		};
		return {
			left,
			right,
			messages: !hidden.has('messages'),
			parts: placed('parts'),
			orientation: placed('orientation'),
			properties: placed('properties'),
			section: placed('section'),
			help: placed('help'),
			'left-empty': !this.leftPanels.length,
			'right-empty': !this.rightPanels.length,
		};
	}

	panelsOn(side: 'left' | 'right'): string[] {
		const hidden = new Set<string>(this.hiddenPanels || []);
		if (hidden.has(side)) return [];
		const list: string[] = side === 'left' ? this.leftPanels || [] : this.rightPanels || [];
		return list.filter((id) => !hidden.has(id));
	}

	movePanel(panel: string, where: 'up' | 'down' | 'other') {
		const left = [...(this.leftPanels || [])];
		const right = [...(this.rightPanels || [])];
		const from = left.includes(panel) ? left : right.includes(panel) ? right : null;
		if (!from) return;
		if (where === 'other') {
			const dest = from === left ? right : left;
			from.splice(from.indexOf(panel), 1);
			dest.push(panel);
			const hidden = new Set<string>(this.hiddenPanels || []);
			hidden.delete(dest === left ? 'left' : 'right');
			this.hiddenPanels = [...hidden];
		} else {
			const side = from === left ? 'left' : 'right';
			const visible = this.panelsOn(side);
			const neighbour = visible[visible.indexOf(panel) + (where === 'up' ? -1 : 1)];
			if (!neighbour) return;
			const a = from.indexOf(panel);
			const b = from.indexOf(neighbour);
			from[a] = neighbour;
			from[b] = panel;
		}
		this.leftPanels = left;
		this.rightPanels = right;
		this.saveLayout();
	}

	showHandle(event: PointerEvent, text: string) {
		const handle = event.currentTarget as HTMLElement;
		this.armHandle(handle);
		showTip(handle, text);
	}

	hideHandle(event: PointerEvent) {
		this.disarmHandle(event.currentTarget as HTMLElement);
		hideTip();
	}

	armHandle(handle: HTMLElement) {
		this.disarmHandle(handle, true);
		const cursor = handleCursor(handle);
		const timer = window.setTimeout(() => {
			delete handle.dataset.wait;
			handle.style.cursor = cursor;
		}, 100);
		handle.dataset.wait = String(timer);
	}

	disarmHandle(handle: HTMLElement, keepCursor = false) {
		window.clearTimeout(Number(handle.dataset.wait) || 0);
		delete handle.dataset.wait;
		if (!keepCursor && !handle.classList.contains('on')) handle.style.cursor = '';
	}

	grabHandle(handle: HTMLElement) {
		window.clearTimeout(Number(handle.dataset.wait) || 0);
		delete handle.dataset.wait;
		handle.style.cursor = handleCursor(handle);
	}

	settleHandle(handle: HTMLElement) {
		handle.style.cursor = handle.matches(':hover') ? handleCursor(handle) : '';
	}

	resizeDock(event: PointerEvent, side: 'left' | 'right') {
		if (event.button !== 0) return;
		event.preventDefault();
		const grip = event.currentTarget as HTMLElement;
		grip.classList.add('on');
		const startX = event.clientX;
		const start = side === 'left' ? this.leftWidth : this.rightWidth;
		const move = (next: PointerEvent) => {
			const delta = next.clientX - startX;
			const width = dockWidth(side === 'left' ? start + delta : start - delta, side);
			if (side === 'left') this.leftWidth = width;
			else this.rightWidth = width;
		};
		const end = () => {
			grip.classList.remove('on');
			grip.removeEventListener('pointermove', move);
			grip.removeEventListener('pointerup', end);
			grip.removeEventListener('pointercancel', end);
			this.settleHandle(grip);
			this.saveLayout();
		};
		grip.addEventListener('pointermove', move);
		grip.addEventListener('pointerup', end);
		grip.addEventListener('pointercancel', end);
		try { grip.setPointerCapture(event.pointerId); } catch { /* listeners stay on the grip */ }
	}

	resizePanel(event: PointerEvent, id: string) {
		if (event.button !== 0) return;
		const grip = event.currentTarget as HTMLElement;
		const panel = grip.previousElementSibling as HTMLElement | null;
		const dock = grip.parentElement as HTMLElement | null;
		if (!panel || !dock || !panel.classList.contains('panel')) return;
		event.preventDefault();
		const heights = { ...(this.panelHeights || {}) };
		const panels = [...dock.querySelectorAll(':scope > .panel')] as HTMLElement[];
		const visible = panels.map((item) => item.dataset.panel || '').filter(Boolean);
		const start = panel.offsetHeight;
		if (start < 1) return;
		const below = grip.nextElementSibling?.classList.contains('panel') ? grip.nextElementSibling as HTMLElement : null;
		const belowId = below?.dataset.panel || '';
		const fills = visible.some((item) => item !== id && panelFills(item, visible, heights));
		const pair = !fills && !!below && !!belowId;
		const belowStart = pair && below ? below.offsetHeight : 0;
		const room = pair ? start + belowStart - PANEL_MIN : openPanelLimit(dock, panel, visible, heights);
		const ceiling = Math.max(start, PANEL_MIN, room);
		grip.classList.add('on');
		const startY = event.clientY;
		let current = start;
		let painted = false;
		const move = (next: PointerEvent) => {
			const height = Math.round(Math.min(Math.max(start + next.clientY - startY, PANEL_MIN), ceiling));
			if (height === current) return;
			current = height;
			painted = true;
			paintPanel(panel, height);
			if (pair && below) paintPanel(below, start + belowStart - height);
		};
		const end = () => {
			grip.classList.remove('on');
			grip.removeEventListener('pointermove', move);
			grip.removeEventListener('pointerup', end);
			grip.removeEventListener('pointercancel', end);
			this.settleHandle(grip);
			if (!painted || current === start) {
				if (painted) this.updateTemplate();
				return;
			}
			const next = { ...heights, [id]: clampPanelHeight(current) };
			if (pair && belowId) next[belowId] = clampPanelHeight(start + belowStart - current);
			this.panelHeights = next;
			this.saveLayout();
		};
		grip.addEventListener('pointermove', move);
		grip.addEventListener('pointerup', end);
		grip.addEventListener('pointercancel', end);
		try { grip.setPointerCapture(event.pointerId); } catch { /* listeners stay on the grip */ }
	}

	resetPanelHeight(id: string) {
		const heights = { ...(this.panelHeights || {}) };
		if (!heights[id]) return;
		delete heights[id];
		this.panelHeights = heights;
		this.saveLayout();
	}

	saveLayout() {
		writeLayout({ left: this.leftPanels, right: this.rightPanels, hidden: this.hiddenPanels, leftWidth: this.leftWidth, rightWidth: this.rightWidth, heights: this.panelHeights || {} });
	}

	arrangeTools(order: string[]) {
		this.toolOrder = tidyToolOrder(order);
		this.saveToolbar();
	}

	noteUse(id: string) {
		if (!toolbarIds.has(id)) return;
		const usage = { ...(this.toolUsage || {}) };
		usage[id] = (Number(usage[id]) || 0) + 1;
		this.toolUsage = usage;
		this.saveToolbar();
	}

	saveToolbar() {
		writeToolbar({ order: tidyToolOrder(this.toolOrder), usage: this.toolUsage || {}, frequent: !!this.toolFrequent });
	}

	pickCompass(detail: { x?: number; y?: number }) {
		const viewport = this.shadowRoot?.querySelector('cad-viewport') as { faceAt?: (x: number, y: number) => string; showFace?: (face: string) => void } | null;
		const face = viewport?.faceAt?.(Number(detail?.x), Number(detail?.y));
		if (face) viewport?.showFace?.(face);
	}

	turnFromPanel(detail: { event?: Event; direction?: string }) {
		const viewport = this.shadowRoot?.querySelector('cad-viewport') as { holdTurn?: (event: Event, direction: string) => void } | null;
		if (detail?.event && detail.direction) viewport?.holdTurn?.(detail.event, detail.direction);
	}

	nudgeFromPanel(detail: { event?: Event; direction?: string }) {
		const viewport = this.shadowRoot?.querySelector('cad-viewport') as { holdNudge?: (event: Event, direction: string) => void } | null;
		if (detail?.event && detail.direction) viewport?.holdNudge?.(detail.event, detail.direction);
	}

	centerFromPanel() {
		const viewport = this.shadowRoot?.querySelector('cad-viewport') as { centerView?: () => void } | null;
		viewport?.centerView?.();
	}

	canTurn(): boolean {
		return !(this.sketchFeature() && this.tool && this.tool !== 'select');
	}

	visibleSketches() {
		const document = this.document as CadDocument | null;
		if (!document) return [];
		const concealed = new Set<string>(this.concealed || []);
		const covered = (id: string) => [...concealed].some((item) => item === id || id.startsWith(`${item}:`));
		const take = (feature: Feature, id: string) => {
			if (feature.type !== 'sketch') return null;
			const editing = !!this.sketching && id === this.sketchId && !concealed.has(id);
			if (!editing && (covered(id) || !this.shapeVisible(id))) return null;
			return id === feature.id ? feature : { ...feature, id };
		};
		const rows = (document.features || []).map((feature) => take(feature, feature.id));
		for (const instance of document.instances || []) {
			if (concealed.has(instance.id)) continue;
			for (const feature of instance.features || []) rows.push(take(feature, `${instance.id}:${feature.id}`));
		}
		return rows.filter((feature): feature is Feature => !!feature);
	}

	dockColumn(side: 'left' | 'right', over = false) {
		const panels = this.panelsOn(side);
		if (!panels.length) return '';
		const last = panels[panels.length - 1];
		const tail = panels.length > 1 && !flexPanel(last);
		const width = side === 'left' ? this.leftWidth : this.rightWidth;
		const klass = over ? `dock over ${side}` : `dock ${side}`;
		const style = over ? `--dock-width:${width}px` : '';
		return html`<div class=${klass} style=${style} id=${`dock-${side}`}>${panels.map((id, index) => html`${index ? this.panelSplitter(panels[index - 1]) : ''}${this.dockPanel(id, side)}`)}${tail ? this.panelSplitter(last) : ''}</div>`;
	}

	/** A rounded tab, halfway down the side, that opens that panel over the model. */
	panelRail(side: 'left' | 'right') {
		const open = this.drawer === side;
		const label = open ? `Hide the ${side} panel` : `Show the ${side} panel`;
		const point = side === 'left' ? (open ? 'left' : 'right') : (open ? 'right' : 'left');
		return html`<button type="button" class=${`rail ${side}`} aria-expanded=${open ? 'true' : 'false'} aria-controls=${`dock-${side}`} aria-label=${label} @click=${() => this.toggleDrawer(side)}><span aria-hidden="true">${panelIcons[point]}</span></button>`;
	}

	/** Slides one side panel over the model. */
	toggleDrawer(side: 'left' | 'right') {
		this.drawer = this.drawer === side ? '' : side;
	}

	/** Closes an open side panel when the model is pressed. The view stops that press before it bubbles. */
	bindDrawerClose() {
		const view = this.shadowRoot?.querySelector('cad-viewport');

		if (!view || view === this.drawerView) return;

		this.drawerView = view;
		view.addEventListener('pointerdown', () => {
			if (this.drawer) this.drawer = '';
		}, true);
	}

	/** Keeps an open side panel between the tool bar and the status bar. */
	placeDrawer() {
		const host = this.getBoundingClientRect();
		const bars = this.shadowRoot?.querySelector('cad-toolbar')?.getBoundingClientRect();
		const status = this.shadowRoot?.querySelector('cad-status-bar') as HTMLElement | null;
		const top = bars ? Math.max(0, Math.round(bars.bottom - host.top)) : 0;
		const statusH = status && getComputedStyle(status).display !== 'none' ? status.offsetHeight : 0;
		this.style.setProperty('--dock-top', `${top}px`);
		this.style.setProperty('--dock-bottom', `${statusH}px`);
	}

	/** True when the saved docks would leave the model too little room. */
	displayLimited(): boolean {
		const width = this.clientWidth || 0;

		if (!width) return !!this.narrow;

		const left = this.panelsOn('left').length ? Number(this.leftWidth) || 0 : 0;
		const right = this.panelsOn('right').length ? Number(this.rightWidth) || 0 : 0;
		return width - left - right < viewFloor;
	}

	/** Remembers when the window is too narrow for the docks to sit beside the model. */
	watchDisplay() {
		const narrow = this.displayLimited();

		if (narrow === !!this.narrow) {
			if (!narrow && this.drawer) this.drawer = '';

			return;
		}

		this.narrow = narrow;
		if (!narrow) this.drawer = '';
	}

	panelSplitter(id: string) {
		const name = panelNames[id] || id;
		return html`<div class="splitter" data-resize=${id} role="separator" aria-orientation="horizontal" aria-label=${`Resize ${name}`} @pointerenter=${(event: PointerEvent) => this.showHandle(event, `Drag to set the height of ${name}. Double-click to reset.`)} @pointerleave=${(event: PointerEvent) => this.hideHandle(event)} @pointerdown=${(event: PointerEvent) => { this.grabHandle(event.currentTarget as HTMLElement); hideTip(); this.resizePanel(event, id); }} @dblclick=${() => this.resetPanelHeight(id)}></div>`;
	}

	dockPanel(id: string, side: 'left' | 'right') {
		const document = this.document as CadDocument | null;
		const visible = this.panelsOn(side);
		const index = visible.indexOf(id);
		const name = panelNames[id] || id;
		const other = side === 'left' ? 'right' : 'left';
		const hold = (text: string, button: ReturnType<typeof html>) => html`<span class="hold" @pointerenter=${(event: PointerEvent) => showTip(event.currentTarget as HTMLElement, text)} @pointerleave=${() => hideTip()}>${button}</span>`;
		const mode = id === 'orientation' ? html`<span class="mode">${this.parallel ? 'Parallel' : 'Perspective'}</span>` : '';
		const bar = html`<div class="panel-bar">${mode}
			${hold(`Move ${name} up`, html`<button type="button" aria-label=${`Move ${name} up`} ?disabled=${index <= 0} @click=${() => this.movePanel(id, 'up')}>${panelIcons.up}</button>`)}
			${hold(`Move ${name} down`, html`<button type="button" aria-label=${`Move ${name} down`} ?disabled=${index >= visible.length - 1} @click=${() => this.movePanel(id, 'down')}>${panelIcons.down}</button>`)}
			${hold(`Move ${name} to the ${other} panel`, html`<button type="button" aria-label=${`Move ${name} to the ${other} panel`} @click=${() => this.movePanel(id, 'other')}>${panelIcons.other}</button>`)}
			${hold(`Hide ${name}`, html`<button type="button" aria-label=${`Hide ${name}`} @click=${() => this.togglePanel(id)}>${panelIcons.hide}</button>`)}
		</div>`;
		const body = id === 'parts'
			? html`<cad-tree .assembly=${this.isAssembly(document)} .features=${document?.features || []} .bodies=${document?.bodies || []} .instances=${document?.instances || []} .joints=${document?.joints || []} .ties=${document?.constraints || []} .sources=${this.sourceVersions()} .folders=${document?.folders || []} .face=${this.face} .selected=${this.selected} .picked=${this.picked || []} .heldShow=${this.heldShow || []} .clip=${this.clip || ''} .edit=${this.editId || ''} .revealed=${this.revealed || []} .concealed=${this.concealed || []} .folded=${this.folded || []} .muted=${document?.muted || []} .rollback=${document?.rollback || ''} @fold=${(event: CustomEvent) => this.foldPart(String(event.detail.id || ''))} @select=${(event: CustomEvent) => this.onTreeSelect(event.detail)} @sketchstart=${(event: CustomEvent) => this.beginSketch(String(event.detail.id || ''))} @compound=${(event: CustomEvent) => this.combine(event.detail.command)} @command=${(event: CustomEvent) => this.runCommand(event.detail.command)} @rename=${(event: CustomEvent) => this.renamePart(event.detail)} @copy=${(event: CustomEvent) => this.copyIds(this.chosenIds(String(event.detail.id || '')))} @paste=${(event: CustomEvent) => this.pastePart(event.detail.folder || '', event.detail.into || '')} @newbody=${() => this.newBody()} @insert=${() => this.beginInsert()} @newpart=${() => { void this.addAssemblyPart(); }} @exportstl=${(event: CustomEvent) => { void this.exportClicked(String(event.detail.kind || 'stl'), String(event.detail.scope || ''), String(event.detail.id || '')); }} @update=${(event: CustomEvent) => { void this.updateInstance(String(event.detail.id || '')); }} @fasten=${(event: CustomEvent) => this.fastenParts(String(event.detail.a || ''), String(event.detail.b || ''))} @unfasten=${(event: CustomEvent) => this.unfasten(String(event.detail.id || ''))} @open=${(event: CustomEvent) => this.openTab(String(event.detail.id || ''))} @file=${(event: CustomEvent) => this.filePart(event.detail)} @reveal=${(event: CustomEvent) => this.toggleReveal(event.detail.id)} @preview=${(event: CustomEvent) => this.previewPart(String(event.detail.id || ''))} @drag=${(event: CustomEvent) => this.beginMove(event.detail.id)} @remove=${(event: CustomEvent) => this.removeAsked(event.detail)} @order=${(event: CustomEvent) => { void this.orderPart(event.detail); }} @mute=${(event: CustomEvent) => { void this.mutePart(String(event.detail.id || '')); }} @rollback=${(event: CustomEvent) => { void this.rollPart(String(event.detail.id || '')); }} @shift=${(event: CustomEvent) => { void this.sendArrange({ type: 'shift', feature: event.detail.feature, into: event.detail.into }); }}></cad-tree>`
			: id === 'orientation'
				? html`<cad-orientation .turning=${this.canTurn()} @compass=${(event: CustomEvent) => this.pickCompass(event.detail)} @turn=${(event: CustomEvent) => this.turnFromPanel(event.detail)} @nudge=${(event: CustomEvent) => this.nudgeFromPanel(event.detail)} @center=${() => this.centerFromPanel()}></cad-orientation>`
				: id === 'section'
					? html`<cad-section .at=${this.sectionAt} .min=${this.sectionMin} .max=${this.sectionMax} .axis=${this.sectionAxis || 'z'} @section=${(event: CustomEvent) => this.setSection(event.detail)}></cad-section>`
					: id === 'help'
						? html`<cad-guides .guideId=${this.guideId || ''} .page=${this.guidePage || 0} .step=${this.guideStep || 0} .tour=${this.tour || 'stopped'} @open=${(event: CustomEvent) => this.showGuide(String(event.detail.id || ''), Number(event.detail.page) || 0)} @back=${() => this.closeGuide()} @tour=${(event: CustomEvent) => this.setGuideTour(String(event.detail.tour || ''))} @turn=${(event: CustomEvent) => this.turnGuide(Number(event.detail.delta) || 0)} @part=${() => { void this.openGuidePart(); }}></cad-guides>`
						: html`<cad-properties .document=${this.inspector().document} .selected=${this.inspector().selected} .picked=${this.inspector().picked} .locked=${this.partInspectLocked()} .live=${this.live || ''} .people=${this.people || []} .owner=${!!this.partOwner} @select=${(event: CustomEvent) => this.onTreeSelect(event.detail)} @hold=${(event: CustomEvent) => this.showHeld(event.detail)} @drop=${(event: CustomEvent) => this.dropConstraint(event.detail)} @parameter=${(event: CustomEvent) => this.changeParameter(event.detail.name, event.detail.value)} @shared=${(event: CustomEvent) => this.applyShared(event.detail.names, String(event.detail.value ?? ''), String(event.detail.label || ''), Number(event.detail.count) || 0)} @parameters=${(event: CustomEvent) => this.changeParameters(event.detail.names, event.detail.value, event.detail.label)} @grids=${(event: CustomEvent) => this.setBodyGrids(String(event.detail.id || ''), String(event.detail.plane || ''), !!event.detail.on)} @colour=${(event: CustomEvent) => this.setBodyColour(String(event.detail.id || ''), String(event.detail.colour || ''), String(event.detail.name || ''))} @edgepick=${(event: CustomEvent) => this.beginEdge(event.detail.kind, event.detail.feature || '')} @unedge=${(event: CustomEvent) => { void this.sendEdge({ type: 'unedge', feature: event.detail.feature, edge: event.detail.edge }); }} @edgemode=${(event: CustomEvent) => { void this.sendEdge({ type: 'edgemode', feature: event.detail.feature, edge: event.detail.edge, mode: event.detail.mode, ...(event.detail.flip === undefined ? {} : { flip: !!event.detail.flip }) }); }} @remove=${(event: CustomEvent) => this.removeAsked(event.detail)} @configurations=${(event: CustomEvent) => { void this.applyConfigurations(event.detail); }} @share=${(event: CustomEvent) => { void this.sharePart(String(event.detail.email || ''), !!event.detail.remove); }} @hinge=${(event: CustomEvent) => this.onHinge(event.detail)} @edgemarks=${(event: CustomEvent) => { this.edgeMarks = event.detail.ids || []; }}></cad-properties>`;
		const height = shownPanelHeight(id, visible, this.panelHeights || {});
		return html`<section class=${height ? 'panel set' : 'panel'} data-panel=${id} style=${height ? `--panel-height:${height}px` : ''}>${bar}${body}</section>`;
	}

	guideRing(): string {
		if (this.tour !== 'playing') return '';
		const guide = this.openGuide();
		const step = guide?.pages?.[Number(this.guidePage) || 0]?.steps?.[Number(this.guideStep) || 0];
		return step?.tool || '';
	}

	howGuide() {
		return guideForNote(guideList, String(this.error || '')) || guideForNote(guideList, String(this.status || ''));
	}

	openHow() {
		const guide = this.howGuide();
		if (guide) this.showGuide(guide.id, 0);
	}

	openGuide() {
		return guideList.find((guide) => guide.id === this.guideId) || null;
	}

	showGuide(id: string, page = 0) {
		const guide = guideList.find((item) => item.id === id);
		if (!guide) return;
		const hidden = new Set<string>(this.hiddenPanels || []);
		hidden.delete('help');
		hidden.delete((this.leftPanels || []).includes('help') ? 'left' : 'right');
		this.hiddenPanels = [...hidden];
		this.saveLayout();
		this.guideId = id;
		this.guidePage = Math.min(Math.max(0, page), guide.pages.length - 1);
		this.guideStep = 0;
		this.tour = 'stopped';
	}

	closeGuide() {
		this.guideId = '';
		this.guidePage = 0;
		this.guideStep = 0;
		this.tour = 'stopped';
	}

	setGuideTour(tour: string) {
		if (!this.openGuide()) return;
		if (tour === 'playing') {
			this.tour = 'playing';
			return;
		}
		if (tour === 'paused') {
			if (this.tour === 'playing') this.tour = 'paused';
			return;
		}
		this.guidePage = 0;
		this.guideStep = 0;
		this.tour = 'stopped';
	}

	turnGuide(delta: number) {
		const guide = this.openGuide();
		if (!guide || !delta) return;
		const page = Math.min(guide.pages.length - 1, Math.max(0, (Number(this.guidePage) || 0) + delta));
		this.guidePage = page;
		this.guideStep = 0;
	}

	advanceGuide(tool: string) {
		if (this.tour !== 'playing' || !tool) return;
		const guide = this.openGuide();
		if (!guide) return;
		const page = Number(this.guidePage) || 0;
		const step = Number(this.guideStep) || 0;
		const current = guide.pages[page]?.steps?.[step];
		if (!current?.tool || current.tool !== tool) return;
		const next = nextStep(guide, page, step);
		if (next.done) {
			this.tour = 'stopped';
			return;
		}
		this.guidePage = next.page;
		this.guideStep = next.step;
	}

	async openGuidePart() {
		const guide = this.openGuide();
		const source = guide ? guidePart(guide.id) : null;
		if (!guide || !source) return;
		try {
			const name = guide.title;
			const created = await api('/documents', { method: 'POST', body: { name, file: { cad: 1, name, document: { ...source, name } } } });
			rememberHome(created.id, this.user?.guest ? 'computer' : 'account');
			await this.refreshDocuments();
			this.adopt(created);
			this.status = `Opened ${created.name}.`;
		} catch (error) {
			this.error = (error as Error).message;
		}
	}

	startSketch(plane: string) {
		this.planeAsk = false;
		this.compoundPick = '';
		this.compoundAnchor = '';
		if (this.isAssembly()) {
			this.status = this.partTabNote();
			return;
		}
		if (plane === 'face') {
			const viewport = this.shadowRoot?.querySelector('cad-viewport') as { faceFrame?: () => unknown } | null;
			const frame = viewport?.faceFrame?.();
			if (!frame) {
				this.status = 'Pick a face, then sketch on it.';
				return;
			}
			void this.runFeature({ command: 'sketch', plane: 'face', frame }).then((ok) => { if (ok) this.advanceGuide('sketch'); }, () => undefined);
			return;
		}
		void this.runFeature({ command: 'sketch', plane: plane || 'xy' }).then((ok) => { if (ok) this.advanceGuide('sketch'); }, () => undefined);
	}

	modeLabel() {
		if (this.compoundPick === 'merge') return 'Merge';
		if (this.compoundPick === 'diff') return 'Diff';
		if (this.compoundPick === 'intersect') return 'Intersect';
		if (this.edgePick === 'fillet') return 'Round';
		if (this.edgePick === 'chamfer') return 'Chamfer';
		if (this.measuring) return 'Measure';
		if (this.constraint) return 'Constraint';
		if (this.sketching) return 'Sketch';
		return '';
	}

	showCursor(text: string) {
		const bar = this.shadowRoot?.querySelector('cad-status-bar') as { cursor?: string } | null;
		if (bar) bar.cursor = text;
	}

	toggleSketch() {
		this.noteUse('sketch');
		if (this.isAssembly()) {
			this.status = this.partTabNote();
			return;
		}
		if (this.sketching) {
			this.finishSketch();
			return;
		}
		const selectedId = String(this.selected || '');
		const owned = this.ownerOf(selectedId);
		const linkedSketch = !!owned?.local && (owned.instance.features || []).some((item) => item.id === owned.local && item.type === 'sketch');
		const selected = this.document?.features?.find((item: Feature) => item.id === this.selected);
		if (linkedSketch || selected?.type === 'sketch') this.beginSketch(selectedId);
		else this.planeAsk = true;
	}

	beginSketch(id: string) {
		this.compoundPick = '';
		this.compoundAnchor = '';
		if (this.isAssembly()) {
			this.status = this.partTabNote();
			return;
		}
		const owned = this.ownerOf(id);
		const feature = owned?.local
			? (owned.instance.features || []).find((item) => item.id === owned.local)
			: this.document?.features?.find((item: Feature) => item.id === id);
		if (!feature || feature.type !== 'sketch') return;
		this.stopMove();
		this.measuring = false;
		this.measurePoints = [];
		this.measureText = '';
		this.constraint = '';
		this.picked = [id];
		this.selected = id;
		this.sketchId = id;
		this.sketching = true;
		this.releaseSketchTool();
		this.status = this.sketchHint();
		this.advanceGuide('sketch');
	}

	/** A sketch starts and ends with no drawing tool and no shape selected. */
	releaseSketchTool() {
		this.tool = 'select';
		this.constraint = '';
		this.live = '';
		this.sketchAnchor = null;
		const picks = ((this.picked || []) as string[]).filter((id) => !parseItemRef(String(id)));
		const selected = String(this.selected || '');
		const item = parseItemRef(selected);
		if (item && !picks.includes(item.sketch)) picks.push(item.sketch);
		if (picks.length === (this.picked || []).length && !item) return;
		this.picked = picks;
		if (item) this.selected = picks[picks.length - 1] || item.sketch;
	}

	finishSketch() {
		const sketch = this.sketchFeature();
		this.sketching = false;
		this.releaseSketchTool();
		this.status = sketch ? `Finished ${sketch.name || sketch.id}. Extrude it from Modify, or start another sketch.` : this.kernelNote();
		this.advanceGuide('sketch');
	}

	sketchHint() {
		const sketch = this.sketchFeature();
		const label = sketch ? sketch.name || sketch.id : 'the sketch';
		return `Sketching on ${label}. Pick a tool and draw. Finish sketch frees the view.`;
	}

	toggleMeasure() {
		this.noteUse('measure');
		this.measuring = !this.measuring;
		this.measurePoints = [];
		this.measureText = '';
		this.live = '';
		if (this.measuring) {
			this.compoundPick = '';
			this.compoundAnchor = '';
			this.stopMove();
			this.tool = 'select';
			this.status = 'Click two points. Near an edge it snaps to that edge. A line close to vertical, horizontal, or a face locks to that. Anything else keeps the straight distance. Escape ends measuring.';
			return;
		}
		this.status = this.kernelNote();
	}

	addMeasure(point: { x: number; y: number; z: number; kind?: string; normal?: number[] }) {
		const held = [...(this.measurePoints || [])] as { x: number; y: number; z: number; kind?: string; normal?: number[] }[];
		const next = held.length >= 2 ? [point] : [...held, point];
		this.live = '';
		if (next.length < 2) {
			this.measurePoints = next;
			this.measureText = '';
			this.status = point.kind === 'face' ? 'Pick another face, or a point on an edge.' : 'Pick the second point.';
			return;
		}
		const reading = describeMeasure(next[0], next[1]);
		this.measurePoints = [reading.from, reading.to];
		this.measureText = reading.text;
		this.status = reading.text;
	}

	armSection() {
		const box = this.axisBounds(this.sectionAxis || 'z');
		this.sectionMin = box.min;
		this.sectionMax = box.max;
		this.sectionAt = roundMeasure((box.min + box.max) / 2);
		this.status = 'Section is on. Drag the slider to move the plane.';
	}

	setSection(detail: { at?: number; axis?: string }) {
		if (detail.axis && detail.axis !== this.sectionAxis) {
			this.sectionAxis = detail.axis;
			const box = this.axisBounds(detail.axis);
			this.sectionMin = box.min;
			this.sectionMax = box.max;
			this.sectionAt = roundMeasure((box.min + box.max) / 2);
			return;
		}
		if (Number.isFinite(detail.at)) this.sectionAt = detail.at as number;
	}

	/** Ground is on until a body turns it off. Front and side show when any body asks for them. */
	workspaceGrids() {
		const bodies = (this.document as CadDocument | null)?.bodies || [];
		if (!bodies.some((body) => body.grids)) return { xy: true, xz: false, yz: false };
		return {
			xy: bodies.some((body) => !body.grids || body.grids.xy !== false),
			xz: bodies.some((body) => !!body.grids?.xz),
			yz: bodies.some((body) => !!body.grids?.yz),
		};
	}

	setBodyGrids(id: string, plane: string, on: boolean) {
		if (this.isAssembly() || this.insidePart(id)) {
			this.status = this.partTabNote();
			return;
		}
		const document = this.document as CadDocument | null;
		const body = document?.bodies?.find((item) => item.id === id);
		if (!document || !body || (plane !== 'xy' && plane !== 'xz' && plane !== 'yz')) return;
		const grids = {
			xy: body.grids?.xy !== false,
			xz: !!body.grids?.xz,
			yz: !!body.grids?.yz,
			[plane]: on,
		};
		this.document = { ...document, bodies: document.bodies.map((item) => item.id === id ? { ...item, grids } : item) };
		void this.sendArrange({ type: 'grids', body: id, ...grids });
	}

	setBodyColour(id: string, colour: string, label: string) {
		const document = this.document as CadDocument | null;
		if (!document) return;
		if (this.insidePart(id)) {
			this.status = this.partTabNote();
			return;
		}
		const next = /^#[0-9a-fA-F]{6}$/.test(colour) ? colour.toLowerCase() : '';
		const instance = document.instances?.find((item) => item.id === id);
		if (instance) {
			if ((instance.colour || '') === next) return;
			this.document = {
				...document,
				instances: (document.instances || []).map((item) => {
					if (item.id !== id) return item;
					const copy = { ...item };
					if (next) copy.colour = next;
					else delete copy.colour;
					return copy;
				}),
			};
			this.status = next ? `${instance.name || id} is ${label || next} in this assembly.` : `${instance.name || id} uses the colours from its part.`;
			void this.sendArrange({ type: 'colour', body: id, colour: next });
			return;
		}
		const body = document.bodies?.find((item) => item.id === id);
		if (!document.bodies || !body) return;
		if ((body.colour || '') === next) return;
		this.document = {
			...document,
			bodies: document.bodies.map((item) => {
				if (item.id !== id) return item;
				const copy = { ...item };
				if (next) copy.colour = next;
				else delete copy.colour;
				return copy;
			}),
		};
		this.status = `${body.name || id} is ${label || (next ? next : 'grey')}.`;
		void this.sendArrange({ type: 'colour', body: id, colour: next });
	}

	configurationSheet() {
		const document = this.document as CadDocument | null;
		const close = () => { this.panelSheet = ''; };
		if (!document) {
			return html`
				<div class="sheet" @click=${(event: Event) => { if (event.target === event.currentTarget) close(); }}>
					<div class="dialog" role="dialog" aria-label="Part versions">
						<header>Part versions<cad-help .subject=${'Part versions'} .text=${'Part versions let one part come in several sizes, such as a short one and a long one.'}></cad-help></header>
						<p>Open a part first.</p>
						<div class="actions"><button type="button" @click=${close}>Close</button></div>
					</div>
				</div>`;
		}
		if (document.kind === 'assembly') {
			return html`
				<div class="sheet" @click=${(event: Event) => { if (event.target === event.currentTarget) close(); }}>
					<div class="dialog" role="dialog" aria-label="Part versions">
						<header>Part versions<cad-help .subject=${'Part versions'} .text=${'Versions belong to parts, not assemblies.'}></cad-help></header>
						<p>Open one of the inserted parts to choose which version it uses.</p>
						<div class="actions"><button type="button" @click=${close}>Close</button></div>
					</div>
				</div>`;
		}
		const rows = configurationRows(document);
		const active = document.configurations?.active || '';
		return html`
			<div class="sheet" @click=${(event: Event) => { if (event.target === event.currentTarget) close(); }}>
				<div class="dialog" role="dialog" aria-label="Part versions">
					<header>Part versions<cad-help .subject=${'Part versions'} .text=${'Keep several versions of this part, such as a short one and a long one. Each version remembers its own sizes. Press Add to make a copy, switch to it, and change its sizes. The one you were on stays as it is. Click a name to switch. The highlighted one is what you see, and any size you change is saved to it.'}></cad-help></header>
					${rows.length ? rows.map((row) => html`
						<div class="config-row">
							<button type="button" aria-pressed=${row.id === active ? 'true' : 'false'} @click=${() => this.useConfiguration(row.id)}>${row.name}</button>
							<input aria-label=${`Name of ${row.name}`} .value=${row.name} @change=${(event: Event) => this.renameConfiguration(row.id, (event.target as HTMLInputElement).value)} />
							${row.id === active ? '' : html`<button type="button" aria-label=${`Remove ${row.name}`} @click=${() => this.removeConfiguration(row.id)}>Remove</button>`}
						</div>
					`) : html`<p>This part has one version.</p>`}
					<div class="actions">
						<button type="button" @click=${() => this.addConfiguration()}>Add</button>
						<button type="button" @click=${close}>Close</button>
					</div>
				</div>
			</div>`;
	}

	shareSheet() {
		const document = this.document as CadDocument | null;
		const close = () => { this.panelSheet = ''; };
		const people: { email: string; name?: string }[] = this.people || [];
		const submit = (event: Event) => {
			event.preventDefault();
			const email = String(this.shareEmail || '').trim();
			if (!email) return;
			this.shareEmail = '';
			void this.sharePart(email, false);
		};
		if (!document) {
			return html`
				<div class="sheet" @click=${(event: Event) => { if (event.target === event.currentTarget) close(); }}>
					<div class="dialog" role="dialog" aria-label="Share">
						<header>Share<cad-help .subject=${'Share'} .text=${'Sharing lets another account open this part and edit it with you.'}></cad-help></header>
						<p>Open a part first.</p>
						<div class="actions"><button type="button" @click=${close}>Close</button></div>
					</div>
				</div>`;
		}
		return html`
			<div class="sheet" @click=${(event: Event) => { if (event.target === event.currentTarget) close(); }}>
				<div class="dialog" role="dialog" aria-label="Share">
					<header>Share<cad-help .subject=${'Share'} .text=${'Share this part with another account so you can both edit it. Their cursor shows in the view, and their edit arrives here. A late save still reloads so the two copies stay the same.'}></cad-help></header>
					${this.partOwner ? html`
						${people.map((person) => html`
							<div class="config-row">
								<span>${person.email}</span>
								<button type="button" aria-label=${`Remove ${person.email}`} @click=${() => { void this.sharePart(person.email, true); }}>Remove</button>
							</div>
						`)}
						<form class="config-row" @submit=${submit}>
							<input type="email" aria-label="Email" placeholder="Email" .value=${this.shareEmail || ''} @input=${(event: Event) => { this.shareEmail = (event.target as HTMLInputElement).value; }} />
							<button type="submit">Share</button>
						</form>
					` : html`<p>This part was shared with you.</p>`}
					<div class="actions"><button type="button" @click=${close}>Close</button></div>
				</div>
			</div>`;
	}

	openSettings() {
		this.menu = '';
		this.error = '';
		this.panelSheet = 'settings';
		void this.refreshComputer().catch((error) => { this.error = (error as Error).message; });
	}

	openAppearance() {
		this.menu = '';
		this.error = '';
		this.panelSheet = 'appearance';
	}

	aboutSheet() {
		const close = () => { this.panelSheet = ''; };
		return html`
			<div class="sheet front" @click=${(event: Event) => { if (event.target === event.currentTarget) close(); }}>
				<div class="dialog about" role="dialog" aria-label="About uCad">
					<header>uCad</header>
					<p>Ulsmith CAD</p>
					<dl>
						<dt>Stage</dt><dd>Alpha</dd>
						<dt>Version</dt><dd>${import.meta.env.VITE_APP_VERSION || ''}</dd>
					</dl>
					<p><a href="/privacy">Privacy policy</a> · <a href="/terms">Terms of service</a></p>
					<div class="actions"><button type="button" @click=${close}>Close</button></div>
				</div>
			</div>`;
	}

	/** Explains the app on startup, with a choice to stay hidden next time. */
	welcomeSheet() {
		const close = () => this.dismissWelcome();
		return html`
			<div class="sheet front" @click=${(event: Event) => { if (event.target === event.currentTarget) close(); }}>
				<div class="dialog welcome" role="dialog" aria-labelledby="welcome-title">
					<header id="welcome-title">Welcome to uCad</header>
					<div class="copy">
						<p>uCad is a CAD app in the browser. Sketch a shape, build a solid, and look at it in the 3D view. A part is a file on this computer.</p>
						<h2>How to use it</h2>
						<p>File, New, Part starts an empty part. Sketch draws on a face. Extrude and the other solid commands build from that sketch. The toolbar under the menus has the same commands. Drag in the view to turn the model. The Orientation cube looks straight at a face, and Properties shows the sizes of what you select.</p>
						<h2>Where help lives</h2>
						<p>View, Help opens the Help panel. It walks through each command, and you can search it. A question mark beside a control explains that control. The line along the bottom says what Cad just did, and How when a command needs a closer look.</p>
						<p>Read the <a href="/privacy">privacy policy</a> and <a href="/terms">terms of service</a>.</p>
					</div>
					<label class="keep">
						<input type="checkbox" .checked=${!!this.welcomeStay} @change=${(event: Event) => this.keepWelcome((event.target as HTMLInputElement).checked)} />
						Don't show this again
					</label>
					<div class="actions"><button class="go" type="button" @click=${close}>Get started</button></div>
				</div>
			</div>`;
	}

	/** Remembers whether the welcome should open next time. */
	keepWelcome(checked: boolean) {
		this.welcomeStay = checked;
		try {
			if (checked) localStorage.setItem('cad-welcome', 'off'); else localStorage.removeItem('cad-welcome');
		} catch {
			// A private window can refuse storage. The box still changes for this visit.
		}
	}

	/** Closes the welcome for this visit. */
	dismissWelcome() {
		this.welcome = false;
		this.welcomeFocused = false;
	}

	useTheme(next: 'dark' | 'light') {
		applyTheme(next);
		this.light = next === 'light';
	}

	useProjection(next: 'perspective' | 'parallel') {
		applyProjection(next);
		this.parallel = next === 'parallel';
	}

	toggleFrequent() {
		this.toolFrequent = !this.toolFrequent;
		this.saveToolbar();
	}

	appearanceSheet() {
		const close = () => {
			this.panelSheet = '';
			this.error = '';
		};
		return html`
			<div class="sheet front" @click=${(event: Event) => { if (event.target === event.currentTarget) close(); }}>
				<div class="dialog settings" role="dialog" aria-label="Appearance">
					<header>Appearance</header>
					<section>
						<h3>Light mode<cad-help .subject=${'Light mode'} .text=${'Light mode uses a light background for the menus, panels, and the model view. Dark mode is the usual look. Cad keeps the choice on this computer.'}></cad-help></h3>
						<div class="setting">
							<span class="value">Light mode <small>${this.light ? 'On' : 'Off'}</small></span>
							<div class="actions">
								<button type="button" @click=${() => this.useTheme(this.light ? 'dark' : 'light')}>${this.light ? 'Use dark mode' : 'Use light mode'}</button>
							</div>
						</div>
					</section>
					<section>
						<h3>Model view<cad-help .subject=${'Model view'} .text=${'Parallel keeps a part the same size wherever it sits. Two equal cubes, one above the other, stay equal when you look down. Perspective makes the nearer cube look larger. Cad keeps the choice on this computer.'}></cad-help></h3>
						<div class="setting">
							<span class="value">Model view <small>${this.parallel ? 'Parallel' : 'Perspective'}</small></span>
							<div class="actions">
								<button type="button" @click=${() => this.useProjection(this.parallel ? 'perspective' : 'parallel')}>${this.parallel ? 'Use perspective' : 'Use parallel'}</button>
							</div>
						</div>
					</section>
					<section>
						<h3>Often used tools<cad-help .subject=${'Often used tools'} .text=${'When this is on, each toolbar group puts the tools you use most first. Start sketch stays where it is. Turn it off and the tools go back to their usual order.'}></cad-help></h3>
						<div class="setting">
							<span class="value">Often used tools <small>${this.toolFrequent ? 'On' : 'Off'}</small></span>
							<div class="actions">
								<button type="button" @click=${() => this.toggleFrequent()}>${this.toolFrequent ? 'Turn off' : 'Turn on'}</button>
							</div>
						</div>
					</section>
					<div class="actions"><button type="button" @click=${close}>Close</button></div>
				</div>
			</div>`;
	}

	settingsSheet() {
		const close = () => {
			this.panelSheet = '';
			this.error = '';
		};
		const canPick = canPickComputerDirectory();
		const disk = this.computerKind === 'disk' && !!this.computerRoot;
		const home = disk ? this.computerRoot : 'Documents';
		const documents = String(this.computerDocuments || '');
		const storageHelp = 'Save and Open use the system file window, which opens in the last folder you used. When the browser can keep a folder, this setting is the one uCad lists and writes. A browser that cannot keep it leaves Save and Open on that last folder. Cloud account is used when you are signed in and choose Cloud account.';
		const driveHome = knownDriveHome() || (driveConfigured() ? { id: 'root', name: 'My Drive' } : null);
		const driveHelp = 'Save and Open on Google Drive start in this folder. uCad can see the parts and folders it created there. Choose another folder to change where new files go.';
		return html`
			<div class="sheet front" @click=${(event: Event) => { if (event.target === event.currentTarget) close(); }}>
				<div class="dialog settings" role="dialog" aria-label="Storage settings">
					<header>Storage settings</header>
					<section>
						<h3>Home folder<cad-help .subject=${'Home folder'} .text=${storageHelp}></cad-help></h3>
						<div class="setting">
							<span class="value">${home} <small>${disk ? 'Folder on this computer' : 'On this computer'}</small></span>
							<div class="actions">
								${disk && this.computerAccess === 'prompt' ? html`<button type="button" @click=${() => { void this.allowComputerFolder(); }}>Allow</button>` : ''}
								${canPick ? html`<button type="button" ?disabled=${!!this.pickingFolder} @click=${() => { void this.chooseComputerFolder(); }}>${this.pickingFolder ? 'Waiting for the folder window…' : 'Change folder'}</button>` : ''}
								${disk && documents && documents !== this.computerRoot ? html`<button type="button" class="quiet" @click=${() => { void this.useDocumentsFolder(); }}>Use Documents</button>` : ''}
							</div>
						</div>
						${disk && this.computerAccess === 'denied' ? html`<p>${home} is closed to Cad. Choose it again.</p>` : ''}
						${!disk ? html`<p>This computer's folders are available when Cad is open on that computer.</p>` : ''}
					</section>
					${driveConfigured() ? html`
					<section>
						<h3>Google Drive folder<cad-help .subject=${'Google Drive folder'} .text=${driveHelp}></cad-help></h3>
						<div class="setting">
							<span class="value">${driveHome?.name || 'No folder chosen'} <small>Google Drive</small></span>
							<div class="actions">
								<button type="button" ?disabled=${!!this.pickingDrive} @click=${() => { void this.chooseDriveFolder(); }}>${this.pickingDrive ? 'Waiting for Google Drive…' : 'Change folder'}</button>
							</div>
						</div>
					</section>` : ''}
					${this.error ? html`<p class="problem" role="alert">${this.error}</p>` : ''}
					<div class="actions"><button type="button" @click=${close}>Close</button></div>
				</div>
			</div>`;
	}

	addConfiguration() {
		const document = this.document as CadDocument | null;
		if (!document || document.kind === 'assembly') return;
		const current = { ...document.parameters };
		let rows = configurationRows(document).map((row) => row.id === document.configurations?.active ? { ...row, values: { ...current } } : row);
		const active = rows.length ? (document.configurations?.active || rows[0].id) : 'config-1';
		if (!rows.length) rows = [{ id: 'config-1', name: 'Version 1', values: { ...current } }];
		const id = nextConfigurationId(rows);
		rows = [...rows, { id, name: `Version ${rows.length + 1}`, values: { ...current } }];
		void this.applyConfigurations({ active, rows, parameters: current });
	}

	useConfiguration(id: string) {
		const document = this.document as CadDocument | null;
		if (!document?.configurations || document.configurations.active === id) return;
		const current = { ...document.parameters };
		const rows = configurationRows(document).map((row) => row.id === document.configurations?.active ? { ...row, values: { ...current } } : row);
		const target = rows.find((row) => row.id === id);
		if (!target) return;
		const parameters = { ...current, ...target.values };
		void this.applyConfigurations({ active: id, rows: rows.map((row) => row.id === id ? { ...row, values: { ...parameters } } : row), parameters });
	}

	renameConfiguration(id: string, name: string) {
		const document = this.document as CadDocument | null;
		const label = name.trim().slice(0, 80);
		if (!document?.configurations || !label) return;
		const rows = configurationRows(document).map((row) => row.id === id ? { ...row, name: label } : row);
		if (rows.find((row) => row.id === id)?.name === document.configurations.rows.find((row) => row.id === id)?.name) return;
		void this.applyConfigurations({ active: document.configurations.active, rows, parameters: { ...document.parameters } });
	}

	removeConfiguration(id: string) {
		const document = this.document as CadDocument | null;
		if (!document?.configurations || document.configurations.active === id) return;
		const rows = configurationRows(document).filter((row) => row.id !== id);
		if (rows.length <= 1) void this.applyConfigurations({ active: '', rows: [], parameters: { ...document.parameters } });
		else void this.applyConfigurations({ active: document.configurations.active, rows, parameters: { ...document.parameters } });
	}

	applyConfigurations(detail: { active?: string; rows?: ConfigurationRow[]; parameters?: Record<string, number> }) {
		clearTimeout(this.parameterTimer);
		const rows = Array.isArray(detail?.rows) ? detail.rows : [];
		const active = String(detail?.active || '');
		const asked = detail?.parameters || {};
		return this.enqueueEdit(async () => {
			if (this.pendingParameters) await this.sendParameters();
			const document = this.document as CadDocument | null;
			if (!document || document.kind === 'assembly') return;
			const parameters = { ...document.parameters, ...asked };
			const next: CadDocument = { ...document, parameters };
			if (rows.length) next.configurations = { active, rows };
			else delete next.configurations;
			this.document = next;
			const name = rows.find((row) => row.id === active)?.name;
			this.status = rows.length ? `Showing ${name || 'this version'}.` : 'This part has one version.';
			await this.drainQueue();
			if (!this.document) return;
			const id = this.document.id;
			const version = this.document.version ?? 1;
			const op = { type: 'configurations', active, rows, parameters };
			try {
				const remote = await api('/document/' + id, { method: 'PATCH', body: { version, op } });
				this.takeServer(id, remote, true);
				if (this.document?.id === id && !remote.configurations) {
					const cleared = { ...this.document };
					delete cleared.configurations;
					this.document = cleared;
				}
			} catch (error) {
				if (await this.conflicted(error)) return;
				if (await this.keepLocal(error, version, op)) return;
				this.error = (error as Error).message;
			}
		});
	}

	axisBounds(axis: string) {
		let min = Infinity;
		let max = -Infinity;
		const index = axis === 'x' ? 0 : axis === 'y' ? 1 : 2;
		for (const body of this.displayBodies()) {
			const positions = body.mesh?.positions || [];
			const lift = axis === 'x' ? body.placement?.x || 0 : axis === 'y' ? body.placement?.y || 0 : body.placement?.z || 0;
			for (let cursor = index; cursor < positions.length; cursor += 3) {
				const value = positions[cursor] + lift;
				if (value < min) min = value;
				if (value > max) max = value;
			}
		}
		if (!Number.isFinite(min) || min === max) return { min: 0, max: 20 };
		return { min, max };
	}

	beginMove(id: string, quiet = false) {
		const document = this.document as CadDocument | null;
		id = this.resolvePickId(id);
		const owned = this.ownerOf(id);
		if (owned) id = owned.instance.id;
		const feature = document?.features.find((item) => item.id === id);
		const body = document?.bodies?.find((item) => item.id === id);
		const instance = document?.instances?.find((item) => item.id === id);
		const movable = !!instance || !!body || (!!feature && (isMovableSolid(feature.type) || feature.type === 'merge' || feature.type === 'sketch'));
		if (!movable) return;
		if (!instance && !this.shapeVisible(id)) return;
		const held = feature ? [feature.id] : (body?.features || []);
		if (held.some((featureId) => (document?.constraints || []).some((tie) => tie.type === 'lock' && tie.a === featureId))) {
			this.status = 'That solid is locked. Remove the lock to move it.';

			return;
		}
		if (instance && (this.concealed || []).includes(id)) return;
		if (!quiet && this.moveId === id) {
			this.stopMove();
			this.status = this.kernelNote();
			return;
		}
		this.moveId = id;
		this.selected = id;
		this.picked = [id];
		this.tool = 'select';
		this.measuring = false;
		this.measurePoints = [];
		this.measureText = '';
		if (instance) this.armAssemblyPlacer(id);
		else this.armPlacer(id);
		const label = feature?.name || body?.name || instance?.name || id;
		const mates = instance ? fastenedIds(document?.joints || [], id) : [];
		const following = mates.map((mate) => document?.instances?.find((item) => item.id === mate)?.name || mate);
		const follow = following.length ? ` ${following.join(' and ')} follows.` : '';
		this.status = quiet
			? `Moving ${label}. Let go to place it.`
			: instance
				? `Drag the blue sphere to move ${label} across the bed.${follow} Drag a line to move only along that line. Drag anywhere else to move the view. Press Escape or right-click when you are done.`
				: `Drag the blue sphere to move ${label} across the bed. Drag a line to move only along that line. Drag anywhere else to move the view. Press Escape or right-click when you are done.`;
	}

	stopMove() {
		this.showDrag('');
		this.placerStamp = (this.placerStamp || 0) + 1;
		this.placer = null;
		this.moveId = '';
	}

	/** Amber ghosts for an inserted part and every part fastened to it. Each mate keeps its own mesh so a turn still goes around the part you grabbed. */
	armAssemblyPlacer(id: string) {
		const document = this.document as CadDocument | null;
		const instance = document?.instances?.find((item) => item.id === id);
		const mesh = instance ? instanceGhost(instance) : null;
		if (!document || !instance || !mesh) {
			this.placer = null;
			return;
		}
		const hidden = new Set<string>(this.concealed || []);
		const company = [];
		for (const mateId of fastenedIds(document.joints || [], id)) {
			if (hidden.has(mateId)) continue;
			const mate = document.instances?.find((item) => item.id === mateId);
			const mateMesh = mate ? instanceGhost(mate) : null;
			if (!mate || !mateMesh) continue;
			company.push({ id: mate.id, mesh: mateMesh });
		}
		this.placer = { id, mesh, local: false, spin: { rx: 0, ry: 0, rz: 0 }, company };
	}

	armPlacer(id: string) {
		const document = this.document as CadDocument | null;
		const feature = document?.features.find((item) => item.id === id);
		if (feature?.type === 'sketch') {
			const placed = this.placements().find((item) => item.id === id);
			if (!document || !placed) {
				this.placer = null;
				return;
			}
			const pose = sketchPose(feature, document.parameters);
			const ghost = sketchGhost(feature);
			this.placer = {
				id,
				mesh: { positions: ghost.positions, indices: [] },
				lines: ghost.positions,
				local: true,
				pivot: ghost.pivot,
				spin: { rx: pose.rx, ry: pose.ry, rz: pose.rz },
			};
			return;
		}
		const placed = this.placements().find((item) => item.id === id);
		const body = document?.bodies?.find((item) => item.id === placed?.bodyId);
		if (!document || !placed || !body?.mesh?.indices?.length) {
			this.placer = null;
			return;
		}
		const spin = {
			rx: feature?.rx ? Number(document.parameters[feature.rx]) || 0 : 0,
			ry: feature?.ry ? Number(document.parameters[feature.ry]) || 0 : 0,
			rz: feature?.rz ? Number(document.parameters[feature.rz]) || 0 : 0,
		};
		if (!placed.local) {
			this.placer = { id, mesh: body.mesh, local: false, spin };
			return;
		}
		const pose = { x: placed.x, y: placed.y, z: placed.z, rx: spin.rx, ry: spin.ry, rz: spin.rz };
		const ghost = feature && isGroupFeature(feature)
			? groupGhost(body.mesh, feature.type === 'merge' ? groupLeaves(document.features, feature.id) : [feature.id], pose)
			: feature ? featureGhost(body.mesh, id, pose) : null;
		if (ghost) {
			this.placer = { id, mesh: ghost, local: true, spin };
			return;
		}
		const recipe = featureRecipe(document, id);
		const step = recipe?.steps?.[0] as { x?: number; y?: number; z?: number } | undefined;
		if (!recipe || !step) {
			this.placer = null;
			return;
		}
		step.x = 0;
		step.y = 0;
		step.z = 0;
		const stamp = ++this.placerStamp;
		void buildBody(document.id, `${id}-placer`, recipe).then((result) => {
			if (stamp !== this.placerStamp || this.moveId !== id) return;
			const mesh = result.bodies?.[0];
			if (!mesh?.indices?.length) return;
			const current = (this.document as CadDocument | null)?.features.find((item) => item.id === id);
			const parameters = this.document?.parameters || {};
			this.placer = {
				id,
				mesh,
				local: true,
				spin: {
					rx: current?.rx ? Number(parameters[current.rx]) || 0 : 0,
					ry: current?.ry ? Number(parameters[current.ry]) || 0 : 0,
					rz: current?.rz ? Number(parameters[current.rz]) || 0 : 0,
				},
			};
		}).catch(() => undefined);
	}

	/** The highlighted rows an action should touch. A row inside another highlighted row goes with that row. */
	chosenIds(anchor = ''): string[] {
		const document = this.document as CadDocument | null;
		if (!document) return anchor ? [anchor] : [];
		const picked = [...(this.picked || [])] as string[];
		const ids = anchor && picked.includes(anchor) ? picked : (anchor ? [anchor] : picked);
		const roots = selectionRoots(document, ids);
		return roots.length ? roots : ids.filter(Boolean);
	}

	copyIds(ids: string[]) {
		const document = this.document as CadDocument | null;
		if (!document) return false;
		const usable = ids.filter((id) => document.features.some((feature) => feature.id === id) || (document.bodies || []).some((body) => body.id === id));
		if (!usable.length) return false;
		this.clips = usable;
		this.clip = usable[0];
		this.carried = carriedCopy(document, usable);
		const names = usable.map((id) => document.features.find((feature) => feature.id === id)?.name || (document.bodies || []).find((body) => body.id === id)?.name || id);
		this.status = usable.length > 1 ? `Copied ${usable.length} parts.` : `Copied ${names[0]}.`;
		return true;
	}

	removeIds(ids: string[]) {
		const document = this.document as CadDocument | null;
		if (!document || !ids.length) return;
		const items = ids.filter((id) => findItem(document, id));
		const folders = ids.filter((id) => (document.folders || []).some((folder) => folder.id === id));
		const parts = ids.filter((id) => document.features.some((feature) => feature.id === id) || (document.bodies || []).some((body) => body.id === id));
		const held = ids.filter((id) => parseConstraintRef(id) || (document.constraints || []).some((tie) => tie.id === id));
		for (const itemId of items) {
			const found = findItem(document, itemId);
			if (found) void this.commit({ sketch: { sketch: found.sketch.id, remove: { item: found.item.id } } });
		}
		for (const holdId of held) {
			const row = parseConstraintRef(holdId);
			this.dropConstraint({ sketch: row?.sketch || '', id: row?.constraint || holdId });
		}
		for (const folderId of folders) void this.sendArrange({ type: 'folder', id: folderId, name: '', remove: true });
		if (parts.length) void this.sendArrange({ type: 'remove', target: 'feature', id: parts[0], ids: parts });
		if (this.moveId && ids.includes(this.moveId)) this.stopMove();
		const gone = new Set(ids);
		this.picked = ((this.picked || []) as string[]).filter((item) => !gone.has(item));
		if (gone.has(String(this.selected || ''))) this.selected = (this.picked as string[])[this.picked.length - 1] || '';
		if (parts.some((id) => String(this.face || '').split('.')[0] === id)) {
			this.face = '';
			this.faceStart = null;
			this.faceTriangle = null;
		}
		this.status = ids.length > 1 ? `Deleted ${ids.length} parts.` : `Deleted ${ids[0]}.`;
	}

	/** Deleting a row leaves what sits under it, so a child row goes only when it is highlighted too. */
	removalIds(anchor: string): string[] {
		const picked = [...(this.picked || [])] as string[];
		return picked.includes(anchor) ? picked : [anchor];
	}

	removeAsked(detail: { target?: string; id?: string }) {
		const id = String(detail?.id || '');
		const target = detail?.target === 'body' || detail?.target === 'folder' || detail?.target === 'instance' ? detail.target : 'feature';
		if (!id || !this.document) return;
		const owned = this.ownerOf(id);
		if (owned?.local) {
			this.status = this.partTabNote();
			return;
		}
		const ids = this.removalIds(id);
		if (ids.length > 1) {
			this.removeIds(ids);
			return;
		}
		const held = parseConstraintRef(id);
		if (held || detail.target === 'constraint' || (this.document.constraints || []).some((tie) => tie.id === id)) {
			this.dropConstraint({ sketch: held?.sketch || '', id: held?.constraint || id });

			return;
		}
		const found = findItem(this.document, id);
		if (found) {
			this.picked = (this.picked || []).filter((item: string) => item !== id);
			if (this.selected === id) this.selected = '';
			this.status = `Deleting ${itemName(found.item)}.`;
			void this.commit({ sketch: { sketch: found.sketch.id, remove: { item: found.item.id } } });
			return;
		}
		if (this.moveId) this.stopMove();
		if (target === 'folder') {
			void this.sendArrange({ type: 'folder', id, name: '', remove: true });
			this.status = 'Deleted the folder';
			return;
		}
		if (target === 'instance') {
			const instance = this.document.instances?.find((item) => item.id === id);
			const name = instance?.name || id;
			const joints = (this.document.joints || []).filter((joint) => joint.a !== id && joint.b !== id);
			const next = { ...this.document, instances: (this.document.instances || []).filter((item) => item.id !== id) };
			if (joints.length) next.joints = joints;
			else delete next.joints;
			this.document = next;
			this.picked = (this.picked || []).filter((item: string) => item !== id);
			if (this.selected === id) this.selected = this.picked[this.picked.length - 1] || '';
			void this.sendArrange({ type: 'remove', target: 'instance', id });
			this.status = `Deleted ${name}`;
			return;
		}
		const feature = this.document.features.find((item) => item.id === id);
		const body = this.document.bodies?.find((item) => item.id === id);
		const name = feature?.name || body?.name || id;
		const owner = feature && (feature.type === 'fillet' || feature.type === 'chamfer') ? String(feature.edge || '').split('.')[0] : '';
		this.picked = (this.picked || []).filter((item: string) => item !== id);
		if (owner && this.document.features.some((item) => item.id === owner)) {
			this.selected = owner;
			this.picked = [owner];
		} else if (this.selected === id) this.selected = this.picked[this.picked.length - 1] || '';
		if (String(this.face || '').split('.')[0] === id) {
			this.face = '';
			this.faceStart = null;
			this.faceTriangle = null;
		}
		void this.sendArrange({ type: 'remove', target, id });
		this.status = `Deleted ${name}`;
	}

	shapeVisible(id: string) {
		const document = this.document as CadDocument | null;
		if (!document) return false;
		return !partHidden(id, document.features, document.bodies || [], this.revealed || [], this.concealed || []);
	}

	looseMesh() {
		const document = this.document as CadDocument | null;
		if (!document?.mesh?.indices?.length) return null;
		if ((document.bodies || []).some((body) => body.mesh?.indices?.length)) return null;
		return document.mesh;
	}

	selectionGhostIds(): string[] {
		const document = this.shapeDocument();
		if (!document) return [];
		return ghostsOf(document, { revealed: this.revealed || [], concealed: this.concealed || [] }, { selected: this.picked || [] });
	}

	scheduleGhosts() {
		const overlays = (this.revealed || []).length || this.selectionGhostIds().length || (this.ghosts || []).length || (this.shownParts || []).length || this.previewId;
		const partials = (this.concealed || []).length || (this.partials || []).length;
		if (!overlays && !partials) return;
		clearTimeout(this.ghostTimer);
		this.ghostTimer = setTimeout(() => {
			if (overlays) void this.refreshGhosts();
			if (partials) void this.refreshPartials();
		}, 180);
	}

	shownGhosts() {
		const document = this.shapeDocument();
		if (!document) return [];
		const solid = new Set<string>((this.shownParts || []).map((part: { id: string }) => part.id));
		return (this.ghosts || []).filter((ghost: { id: string }) => !solid.has(ghost.id)).map((ghost: { id: string; mesh: unknown; placement: { x: number; y: number; z: number; rx: number; ry: number; rz: number } }) => {
			const body = document?.bodies?.find((item) => item.features.includes(ghost.id));
			return body ? { ...ghost, placement: body.placement } : ghost;
		});
	}

	overlayPlacement(id: string) {
		const document = this.shapeDocument();
		const body = document?.bodies?.find((item) => item.features.includes(id));
		return body?.placement || { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 };
	}

	/** Hover ghosts the node under the pointer. A selected node ghosts only while it is not drawn, and the ghost stays after hover leaves. */
	ghostIds() {
		const document = this.shapeDocument();
		if (!document) return [];
		const hiddenPart = (id: string) => (this.document?.instances || []).some((instance) => (this.concealed || []).includes(instance.id) && (id === instance.id || id.startsWith(`${instance.id}:`)));
		return ghostsOf(document, { revealed: this.revealed || [], concealed: this.concealed || [] }, { hovered: this.previewId, selected: this.picked || [] }).filter((id) => !hiddenPart(id));
	}

	memberIds() {
		const document = this.shapeDocument();
		if (!document) return [];
		return viewOf(document, { revealed: this.revealed || [], concealed: this.concealed || [] }).bodies.flatMap((body) => body.revealed);
	}

	async overlayMesh(document: CadDocument, id: string, stamp: number) {
		const body = document.bodies?.find((item) => item.features.includes(id));
		const ranged = partRangeMesh(body?.mesh, id);
		if (ranged?.indices?.length) return ranged;
		const recipe = ghostRecipe(document, id);
		if (!recipe) return null;
		const cache = this.ghostCache as Map<string, { mesh: unknown }>;
		const key = `${document.id}:${id}:${JSON.stringify(recipe)}`;
		let mesh = cache.get(key)?.mesh as { indices?: unknown[] } | undefined;
		if (mesh?.indices?.length) return mesh;
		const result = await buildBody(document.id, id, recipe);
		if (stamp !== this.ghostStamp) return null;
		mesh = result.bodies?.[0];
		if (mesh?.indices?.length) cache.set(key, { mesh });
		return mesh?.indices?.length ? mesh : null;
	}

	async refreshGhosts() {
		const document = this.shapeDocument();
		const ghostsWanted = this.ghostIds();
		const partsWanted = this.memberIds();
		const ids = [...new Set([...ghostsWanted, ...partsWanted])];
		const selected = new Set<string>(this.selectionGhostIds());
		const stamp = ++this.ghostStamp;
		if (!document || !ids.length) {
			this.ghosts = [];
			this.shownParts = [];
			return;
		}
		const ghosts: { id: string; mesh: unknown; placement: { x: number; y: number; z: number; rx: number; ry: number; rz: number }; selected?: boolean }[] = [];
		const parts: { id: string; mesh: unknown; placement: { x: number; y: number; z: number; rx: number; ry: number; rz: number } }[] = [];
		const ghostSet = new Set(ghostsWanted);
		const partSet = new Set(partsWanted);
		for (const id of ids) {
			try {
				const mesh = await this.overlayMesh(document, id, stamp);
				if (stamp !== this.ghostStamp) return;
				if (!mesh) continue;
				const row = { id, mesh, placement: this.overlayPlacement(id) };
				if (partSet.has(id)) parts.push(row);
				if (ghostSet.has(id)) ghosts.push({ ...row, selected: selected.has(id) || id === this.previewId });
			} catch (error) {
				if (stamp === this.ghostStamp) this.status = (error as Error).message;
			}
		}
		if (stamp !== this.ghostStamp || this.document?.id !== document.id) return;
		this.ghosts = ghosts;
		this.shownParts = parts;
	}

	/** Dropped shapes can be rebuilt here without the server; anything else returns null. */
	localRecipe(ids: string[]) {
		const document = this.document as CadDocument | null;
		if (!document) return null;
		const steps: Record<string, unknown>[] = [];
		for (const id of ids) {
			const step = featureRecipe(document, id)?.steps?.[0];
			if (!step) return null;
			steps.push({ ...step, mode: steps.length ? 'fuse' : 'new' });
		}
		return { steps };
	}

	/** A body whose solids are joined cannot just drop triangles, so it is built again without the hidden ones. */
	partialJob(body: Body): PartialJob | null {
		const document = this.document as CadDocument | null;
		if (!document || !body.mesh?.indices?.length) return null;
		const view = bodyView(body, document.features, document.bodies || [], this.revealed || [], this.concealed || []);
		if (!view.hidden.length || !view.shown.length) return null;
		if (body.apart && this.strippedMesh(body, view.hidden) !== undefined) return null;
		const recipe = this.localRecipe(view.shown);
		const key = recipe
			? `local:${body.id}:${JSON.stringify(recipe)}`
			: `server:${document.id}:${body.id}:${body.hash || ''}:${view.hidden.join(',')}`;
		return { key, bodyId: body.id, hidden: view.hidden, recipe };
	}

	partialJobs(): PartialJob[] {
		const document = this.document as CadDocument | null;
		return (document?.bodies || []).flatMap((body) => this.partialJob(body) || []);
	}

	schedulePartials() {
		if (this.partialTimer) return;
		this.partialTimer = setTimeout(() => {
			this.partialTimer = 0;
			void this.refreshPartials();
		}, 0);
	}

	async refreshPartials() {
		const document = this.document as CadDocument | null;
		if (!document) return;
		const jobs = this.partialJobs();
		const wanted = new Set(jobs.map((job) => job.key));
		const kept = (this.partials || []).filter((partial: PartialMesh) => wanted.has(partial.key));
		if (kept.length !== (this.partials || []).length) this.partials = kept;
		const flight = (this.partialFlight || (this.partialFlight = new Set<string>())) as Set<string>;
		for (const job of jobs) {
			if (flight.has(job.key) || kept.some((partial: PartialMesh) => partial.key === job.key)) continue;
			flight.add(job.key);
			void this.buildPartial(document.id, job).finally(() => flight.delete(job.key));
		}
	}

	async buildPartial(documentId: string, job: PartialJob) {
		let entry: PartialMesh;
		try {
			const mesh = job.recipe
				? (await buildBody(documentId, `${job.bodyId}:shown`, job.recipe)).bodies?.[0]
				: await api('/document/' + documentId + '/shown', { method: 'POST', body: { body: job.bodyId, hidden: job.hidden } });
			entry = mesh?.indices?.length ? { key: job.key, bodyId: job.bodyId, mesh } : { key: job.key, bodyId: job.bodyId, failed: true };
		} catch (error) {
			entry = { key: job.key, bodyId: job.bodyId, failed: true };
			if (this.document?.id === documentId) this.status = `${job.bodyId} is shown whole because it could not be built without ${job.hidden.join(', ')}: ${(error as Error).message}`;
		}
		if (this.document?.id !== documentId) return;
		const wanted = new Set(this.partialJobs().map((item) => item.key));
		if (!wanted.has(job.key)) return;
		this.partials = [...(this.partials || []).filter((partial: PartialMesh) => partial.key !== job.key && wanted.has(partial.key)), entry];
	}

	onTreeSelect(detail: { id?: string; ids?: string[]; toggle?: boolean; keep?: boolean; clear?: boolean }) {
		if (detail.clear) {
			this.clearSelection();
			return;
		}
		if (detail.ids?.length) {
			const ids = detail.ids.map((item) => this.resolvePickId(item));
			if (this.waitingSketchConstraint()) {
				for (const id of ids) this.holdConstraintPick(id);
				this.addConstraint(String(this.constraint));

				return;
			}
			if (this.compoundPick) {
				const anchor = String(this.compoundAnchor || '');
				const rest = ids.filter((id) => id !== anchor);
				this.picked = anchor ? [anchor, ...rest] : ids;
			} else this.picked = ids;
			this.selected = this.picked[this.picked.length - 1] || '';
			const feature = this.document?.features?.find((item: Feature) => item.id === this.selected);
			if (feature?.type === 'sketch') this.sketchId = feature.id;
			const ref = parseItemRef(this.selected);
			if (ref) this.sketchId = ref.sketch;
			const held = parseConstraintRef(this.selected);
			if (held) this.sketchId = held.sketch;
			if (this.compoundPick) this.noteCompound();
			this.heldShow = [];

			return;
		}
		this.pickPart(String(detail.id || ''), !!detail.toggle, !!detail.keep);
	}

	clearSelection() {
		this.compoundPick = '';
		this.compoundAnchor = '';
		this.picked = [];
		this.selected = '';
		this.heldShow = [];
		this.face = '';
		this.faceStart = null;
		this.faceTriangle = null;
		this.edgeMarks = [];
		this.status = this.kernelNote();
	}

	pickPart(id: string, shift = false, keep = false, fromFace = false) {

		if (!id) return;

		this.heldShow = [];
		id = this.resolvePickId(id);

		if (this.waitingTie()) {
			this.pickTieSolid(id);
			this.addConstraint(String(this.constraint));

			return;
		}
		if (this.waitingSketchConstraint()) {
			this.holdConstraintPick(id);
			this.addConstraint(String(this.constraint));

			return;
		}
		const current = [...(this.picked || [])];
		if (keep && current.includes(id)) {
			this.selected = id;
			return;
		}
		if (this.compoundPick) {
			this.pickForCompound(id);

			return;
		}
		if (!fromFace && !shift) {
			this.face = '';
			this.faceStart = null;
			this.faceTriangle = null;
		}
		if (!shift) {
			if (this.moveId && this.moveId !== id) this.stopMove();
			this.picked = [id];
			this.selected = id;
		} else if (current.includes(id)) {
			const next = current.filter((item) => item !== id);
			this.picked = next;
			this.selected = next[next.length - 1] || '';
		} else {
			this.picked = [...current, id];
			this.selected = id;
		}
		const feature = this.document?.features?.find((item: Feature) => item.id === id);
		if (feature?.type === 'sketch') this.sketchId = id;
		const ref = parseItemRef(id);
		if (ref) this.sketchId = ref.sketch;
		const held = parseConstraintRef(id);
		if (held) this.sketchId = held.sketch;
		this.scheduleGhosts();
		if (!shift) return;
		const shapes = this.sketchItemPicks();
		if (shapes) {
			this.status = shapes.items.length > 1
				? `${shapes.items.length} sketch shapes selected. ${itemName(shapes.items[0])} stays. Choose Merge, Diff, or Intersect.`
				: 'Ctrl-click or Shift-click another closed shape in the same sketch. The first one stays.';
			return;
		}
		const count = this.compoundIds().length;
		this.status = count > 1
			? `${count} parts selected. The first one stays. Choose Merge, Diff, or Intersect.`
			: 'Ctrl-click or Shift-click another part. The first one stays.';
	}

	compoundIds(): string[] {
		const document = this.document as CadDocument | null;
		if (!document) return [];
		const owned = this.ownerOf(String((this.picked || [])[0] || ''));
		if (owned) {
			const features = owned.instance.features || [];
			const prefix = `${owned.instance.id}:`;
			const seen = new Set<string>();
			const ids: string[] = [];
			for (const id of this.picked || []) {
				if (!String(id).startsWith(prefix)) continue;
				const next = combineId(features, String(id).slice(prefix.length));
				if (!next || seen.has(next)) continue;
				seen.add(next);
				ids.push(`${prefix}${next}`);
			}
			return ids;
		}
		const seen = new Set<string>();
		const ids: string[] = [];
		for (const id of this.picked || []) {
			const next = combineId(document.features, id);
			if (!next || seen.has(next)) continue;
			seen.add(next);
			ids.push(next);
		}
		return ids;
	}

	/** Picked sketch shapes, when every pick is a closed shape in one sketch. */
	sketchItemPicks(): { sketch: Feature; items: SketchItem[] } | null {
		const found = (this.picked || []).map((ref: string) => findItem(this.document, ref));
		if (!found.length || found.some((entry: ReturnType<typeof findItem>) => !entry || !closedItem(entry.item))) return null;
		const sketch = found[0].sketch;
		if (found.some((entry: ReturnType<typeof findItem>) => entry?.sketch.id !== sketch.id)) return null;
		return { sketch, items: found.map((entry: ReturnType<typeof findItem>) => entry!.item) };
	}

	/** Joins the selected parts, or waits on the status bar until another part is tapped. */
	combine(command: string) {
		const shapes = this.sketchItemPicks();
		if (shapes && shapes.items.length >= 2) {
			this.noteUse(command);
			this.compoundPick = '';
			this.compoundAnchor = '';
			const [target, ...tools] = shapes.items;
			this.workingLabel = command === 'merge' ? 'Merging…' : command === 'diff' ? 'Cutting…' : 'Intersecting…';
			this.status = `${command === 'merge' ? 'Merging' : command === 'diff' ? 'Cutting' : 'Intersecting'} ${shapes.items.map(itemName).join(', ')}.`;
			this.picked = [];
			this.selected = shapes.sketch.id;
			void this.commit({ sketch: { sketch: shapes.sketch.id, combine: { kind: command, target: target.id, tools: tools.map((item) => item.id) } } });

			return;
		}
		if (shapes && shapes.items.length === 1) {
			this.armCompound(command, String((this.picked || [])[0] || ''));

			return;
		}
		const ids = this.compoundIds();
		if (ids.length >= 2) {
			this.noteUse(command);
			this.compoundPick = '';
			this.compoundAnchor = '';
			const [target, tool, ...tools] = ids;
			const names: Record<string, string> = { merge: 'Merge', diff: 'Diff', intersect: 'Intersect' };
			const busy: Record<string, string> = { merge: 'Merging…', diff: 'Cutting…', intersect: 'Intersecting…' };
			this.workingLabel = busy[command] || 'Combining…';
			this.status = `${names[command] || 'Combine'} uses ${ids.join(', ')}. ${target} stays.`;
			void this.runFeature({ command, target, tool, ...(tools.length ? { tools } : {}) });

			return;
		}
		if (ids.length === 1) {
			this.armCompound(command, ids[0]);

			return;
		}
		this.compoundPick = '';
		this.compoundAnchor = '';
		const label = command === 'diff' ? 'Diff' : command === 'intersect' ? 'Intersect' : 'Merge';
		this.status = `Select the part that stays, then ${label}.`;
	}

	/** Starts a compound and keeps the first part selected. */
	armCompound(command: string, anchor: string) {
		this.stopMove();
		this.stopEdge();
		this.tool = 'select';
		this.measuring = false;
		this.measurePoints = [];
		this.measureText = '';
		this.compoundPick = command;
		this.compoundAnchor = anchor;
		if (!parseItemRef(anchor)) {
			const ids = this.compoundIds();
			this.picked = ids.length ? ids : [anchor];
			this.selected = this.picked[this.picked.length - 1] || anchor;
		}
		this.noteCompound();
	}

	/** How many parts or closed shapes are ready to combine. */
	compoundCount(): number {
		const anchor = String(this.compoundAnchor || '');
		if (parseItemRef(anchor)) return this.sketchItemPicks()?.items.length || 1;
		return Math.max(this.compoundIds().length, anchor ? 1 : 0);
	}

	/** The name of the part or shape that stays. */
	compoundStayName(): string {
		const anchor = String(this.compoundAnchor || '');
		const found = findItem(this.document, anchor);
		if (found) return itemName(found.item);
		const feature = this.document?.features?.find((item: Feature) => item.id === anchor);
		if (feature?.name) return feature.name;
		const body = this.document?.bodies?.find((item: Body) => item.id === anchor);
		if (body?.name) return body.name;
		const instance = this.document?.instances?.find((item) => item.id === anchor || anchor.startsWith(`${item.id}:`));
		const local = instance?.features?.find((item) => item.id === anchor.slice(instance.id.length + 1));
		if (local?.name) return local.name;
		return anchor || 'The first part';
	}

	/** Says which part stays, and how many others have been tapped. */
	noteCompound() {
		const anchor = String(this.compoundAnchor || '');

		if (!this.compoundPick || !anchor) return;

		const shape = !!parseItemRef(anchor);
		const count = this.compoundCount();
		const name = this.compoundStayName();
		const noun = shape ? 'shapes' : 'parts';
		this.status = count > 1 ? `${count} ${noun}. ${name} stays.` : `Tap the other ${noun}. ${name} stays.`;
	}

	/** A tap during a compound adds a part, or removes one other than the part that stays. */
	pickForCompound(id: string) {
		const anchor = String(this.compoundAnchor || '');
		const sketchRef = parseItemRef(anchor);
		if (sketchRef) {
			const found = findItem(this.document, id);
			if (!found || found.sketch.id !== sketchRef.sketch || !closedItem(found.item)) {
				this.status = `Tap another closed shape in the same sketch. ${this.compoundStayName()} stays.`;

				return;
			}
		} else {
			const document = this.document as CadDocument | null;
			const owned = this.ownerOf(id);
			let next = '';
			if (owned) {
				const prefix = `${owned.instance.id}:`;
				const local = id.startsWith(prefix) ? id.slice(prefix.length) : '';
				const mapped = local ? combineId(owned.instance.features || [], local) : '';
				next = mapped ? `${prefix}${mapped}` : '';
			} else if (document) next = combineId(document.features, id);
			if (!next) {
				this.status = `Tap another part. ${this.compoundStayName()} stays.`;

				return;
			}
			id = next;
		}
		if (id === anchor) {
			this.selected = anchor;
			this.noteCompound();

			return;
		}
		const current = [...(this.picked || [])];
		if (anchor && !current.includes(anchor)) current.unshift(anchor);
		this.picked = current.includes(id) ? current.filter((item) => item !== id) : [...current, id];
		if (anchor && !(this.picked || []).includes(anchor)) this.picked = [anchor, ...(this.picked || [])];
		this.selected = (this.picked || [])[(this.picked || []).length - 1] || anchor;
		const feature = this.document?.features?.find((item: Feature) => item.id === id);
		if (feature?.type === 'sketch') this.sketchId = id;
		const ref = parseItemRef(id);
		if (ref) this.sketchId = ref.sketch;
		this.scheduleGhosts();
		this.noteCompound();
	}

	renamePart(detail: { kind: string; id: string; name: string }) {
		if (this.editId === detail.id) this.editId = '';
		const document = this.document as CadDocument | null;
		if (!document) return;
		if (this.insidePart(detail.id)) {
			this.status = this.partTabNote();
			return;
		}
		if (detail.kind === 'instance') {
			void this.renameInstance(detail.id, detail.name);
			return;
		}
		const target = detail.kind === 'body' ? 'body' : detail.kind === 'folder' ? 'folder' : detail.kind === 'instance' ? 'instance' : 'feature';
		const name = detail.name;
		if (nameTaken(document, target, detail.id, name)) {
			this.status = 'That name is already used.';
			return;
		}
		if (target === 'feature') {
			this.document = { ...document, features: document.features.map((feature) => feature.id === detail.id ? named(feature, name) : feature) };
		} else if (target === 'body') {
			this.document = { ...document, bodies: (document.bodies || []).map((body) => body.id === detail.id ? named(body, name) : body) };
		} else if (target === 'instance') {
			this.document = { ...document, instances: (document.instances || []).map((item) => item.id === detail.id ? { ...item, name: name || item.name } : item) };
		} else {
			this.document = { ...document, folders: (document.folders || []).map((folder) => folder.id === detail.id ? { ...folder, name: name || folder.name } : folder) };
		}
		void this.sendArrange({ type: 'rename', target, id: detail.id, name });
	}

	renameInstance(id: string, name: string) {
		const document = this.document as CadDocument | null;
		const instance = document?.instances?.find((item) => item.id === id);
		const label = name.trim().slice(0, 120);
		if (!document || !instance || !label || label === instance.name) return;
		if (nameTaken(document, 'instance', id, label)) {
			this.status = 'That name is already used.';
			return;
		}
		this.document = { ...document, instances: (document.instances || []).map((item) => item.id === id ? { ...item, name: label } : item) };
		this.status = `${label} is the name in this assembly.`;
		void this.sendArrange({ type: 'rename', target: 'instance', id, name: label });
	}

	newBody() {
		const document = this.document as CadDocument | null;
		if (!document) return;
		if (this.isAssembly()) {
			this.status = this.partTabNote();
			return;
		}
		const bodies = document.bodies || [];
		const used = new Set(bodies.map((body) => body.id));
		let number = 1;
		while (used.has(`body-${number}`)) number += 1;
		const id = `body-${number}`;
		const placement = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 };
		this.document = { ...document, bodies: [...bodies, { id, features: [], placement }] };
		this.activeBody = id;
		this.selected = id;
		this.picked = [id];
		this.editId = id;
		this.status = `Added ${id}. Shapes you add now go into it.`;
		void this.sendArrange({ type: 'body', id });
	}

	async mutePart(id: string) {
		if (this.insidePart(id)) {
			this.status = this.partTabNote();
			return;
		}
		const document = this.document as CadDocument | null;
		const feature = document?.features.find((item) => item.id === id);
		const name = feature?.name || id;
		const muted = !(document?.muted || []).includes(id);
		this.error = '';
		await this.sendArrange({ type: 'mute', feature: id, muted });
		if (this.error) return;
		this.status = muted ? `Muted ${name}. It stays in the tree and drops out of the solid.` : `Unmuted ${name}.`;
	}

	async rollPart(id: string) {
		if (id && this.insidePart(id)) {
			this.status = this.partTabNote();
			return;
		}
		const document = this.document as CadDocument | null;
		const feature = document?.features.find((item) => item.id === id);
		const name = feature?.name || id;
		this.error = '';
		await this.sendArrange({ type: 'rollback', feature: id });
		if (this.error) return;
		this.status = id ? `Rolled back to ${name}. Later steps stay in the tree.` : 'Rolled to the end.';
	}

	async orderPart(detail: { feature: string; before: string }) {
		const document = this.document as CadDocument | null;
		const moving = parseItemRef(detail.feature);
		if (moving) {
			if (this.insidePart(detail.feature) || this.insidePart(moving.sketch)) {
				this.status = this.partTabNote();
				return;
			}
			const beforeRef = detail.before ? parseItemRef(detail.before) : null;
			const before = beforeRef && beforeRef.sketch === moving.sketch ? beforeRef.item : '';
			const found = findItem(document, detail.feature);
			this.error = '';
			await this.commit({ sketch: { sketch: moving.sketch, order: { item: moving.item, before } } });
			if (this.error) return;
			this.status = `Moved ${found ? itemName(found.item) : detail.feature}.`;
			return;
		}
		const instance = document?.instances?.find((item) => item.id === detail.feature);
		if (instance) {
			this.error = '';
			await this.sendArrange({ type: 'order', feature: detail.feature, before: detail.before, part: true });
			if (this.error) return;
			this.status = `Moved ${instance.name || detail.feature}.`;
			return;
		}
		if (this.insidePart(detail.feature)) {
			this.status = this.partTabNote();
			return;
		}
		const feature = document?.features.find((item) => item.id === detail.feature);
		const body = document?.bodies?.find((item) => item.id === detail.feature);
		const name = feature?.name || body?.name || detail.feature;
		this.error = '';
		await this.sendArrange({ type: 'order', feature: detail.feature, before: detail.before });
		if (this.error) return;
		this.status = `Moved ${name}. The part rebuilds in this order.`;
	}

	filePart(detail: { feature: string; folder: string }) {
		const document = this.document as CadDocument | null;
		if (!document) return;
		if (this.insidePart(detail.feature)) {
			this.status = this.partTabNote();
			return;
		}
		const ids = this.chosenIds(detail.feature).filter((id) => document.features.some((feature) => feature.id === id));
		const targets = ids.length ? ids : [detail.feature];
		const moving = new Set(targets);
		this.document = {
			...document,
			features: document.features.map((feature) => moving.has(feature.id) ? namedFolder(feature, detail.folder) : feature),
		};
		void this.sendArrange({ type: 'file', feature: targets[0], ...(targets.length > 1 ? { features: targets } : {}), folder: detail.folder });
	}

	/** A part document built from a copy, so paste can read it after the source tab is closed. */
	documentFromCarry(carried: CarriedCopy): CadDocument {
		return {
			id: carried.sourceId,
			name: 'Copied',
			parameters: { ...carried.parameters },
			features: carried.features.map((feature) => structuredClone(feature)),
			bodies: carried.bodies.map((body) => ({
				id: body.id,
				features: [...body.features],
				placement: { ...body.placement },
				...(body.name ? { name: body.name } : {}),
				...(body.colour ? { colour: body.colour } : {}),
			})),
		};
	}

	/** The last body still expanded in the tree. A paste with nowhere else to land goes here. */
	lastOpenBody(): string {
		const document = this.document as CadDocument | null;
		if (!document) return '';
		const folded = new Set<string>(this.folded || []);
		const bodies = document.bodies || [];
		const features = document.features || [];
		const visual: string[] = [];
		const placed = new Set<string>();
		for (const folder of document.folders || []) {
			const grouped = bodies.filter((body) => bodyFolder(body, features) === folder.id);
			for (const body of grouped) placed.add(body.id);
			if (folded.has(folder.id)) continue;
			for (const body of grouped) visual.push(body.id);
		}
		for (const body of bodies) if (!placed.has(body.id)) visual.push(body.id);
		for (let index = visual.length - 1; index >= 0; index -= 1) {
			if (!folded.has(visual[index])) return visual[index];
		}
		return visual[visual.length - 1] || bodies[bodies.length - 1]?.id || '';
	}

	pastePart(folder: string, into = '') {
		const document = this.document as CadDocument | null;
		if (document && this.isAssembly(document)) {
			this.status = this.partTabNote();
			return;
		}
		const clips = ((this.clips || []) as string[]).filter(Boolean);
		const clip = clips[0] || (this.clip as string);
		if (!document || !clip) return;
		const list = clips.length ? clips : [clip];
		const carried = this.carried as CarriedCopy | null;
		const foreign = !!carried && carried.sourceId !== document.id;
		if (foreign && this.isAssembly(document)) {
			this.status = 'Open a part to paste into.';
			return;
		}
		const sourceBodies = new Set((carried?.bodies || []).map((body) => body.id));
		const copiedBody = (id: string) => foreign ? sourceBodies.has(id) : (document.bodies || []).some((body) => body.id === id);
		const onlyBodies = list.every((id) => copiedBody(id));
		const target = onlyBodies ? '' : (into || (!folder ? this.lastOpenBody() : ''));
		const origin = foreign && carried ? this.documentFromCarry(carried) : undefined;
		let cursor = document;
		let preview: ReturnType<typeof duplicateCopied> = null;
		const created: string[] = [];
		for (const id of list) {
			const step = origin
				? duplicateCopied(cursor, id, folder, copiedBody(id) ? '' : target, origin)
				: duplicateCopied(cursor, id, folder, copiedBody(id) ? '' : target);
			if (!step) continue;
			cursor = step.document;
			preview = step;
			if (step.featureId) created.push(step.featureId);
		}
		if (!preview) {
			this.status = 'Copy a part to paste another.';
			return;
		}
		const version = document.version ?? 1;
		const previousSelected = this.selected;
		const previousPicked = [...(this.picked || [])];
		const stamp = ++this.meshStamp;
		this.document = preview.document;
		this.selected = created[created.length - 1] || preview.featureId;
		this.picked = created.length ? created : (preview.featureId ? [preview.featureId] : []);
		this.face = '';
		this.faceStart = null;
		this.faceTriangle = null;
		this.error = '';
		this.revision += 1;
		const painted = this.paintBody(preview.document.id, preview.bodyId, stamp);
		const op = foreign && carried
			? { type: 'paste', roots: list, carried: { features: carried.features, parameters: carried.parameters, bodies: carried.bodies }, ...(folder ? { folder } : {}), ...(target ? { into: target } : {}) }
			: { type: 'duplicate', feature: list[0], ...(list.length > 1 ? { features: list } : {}), ...(folder ? { folder } : {}), ...(target ? { into: target } : {}) };
		void this.enqueueEdit(async () => {
			try {
				await this.drainQueue();
				if (!this.document) return;
				const remote = await api('/document/' + preview.document.id, { method: 'PATCH', body: { version, op } });
				this.takeServer(preview.document.id, remote, true);
				const known = new Set([...(document.features || []).map((feature) => feature.id), ...(document.bodies || []).map((body) => body.id)]);
				const fresh = [
					...(remote.features || []).map((feature: { id: string }) => feature.id),
					...(remote.bodies || []).map((body: { id: string }) => body.id),
				].filter((id: string) => !known.has(id));
				const landed = created.filter((id) => fresh.includes(id));
				const chosen = landed.length ? landed : fresh;
				this.selected = chosen[chosen.length - 1] || '';
				this.picked = chosen.length ? chosen : [];
				this.status = this.kernelNote();
			} catch (error) {
				if (await this.conflicted(error)) return;
				if (this.unreachable(error)) {
					await painted;
					await enqueueOp(preview.document.id, version, op);
					if (this.document?.id === preview.document.id) this.document = { ...this.document, version: version + 1 };
					this.status = 'Kept on this computer. It will sync when the server is back.';
					this.scheduleSync();
					return;
				}
				if (this.document?.id === document.id) {
					this.document = document;
					this.selected = previousSelected;
					this.picked = previousPicked;
				}
				this.error = (error as Error).message;
			}
		});
	}

	beginEdge(kind: 'fillet' | 'chamfer', featureId = '') {
		if (this.isAssembly()) {
			this.status = this.partTabNote();
			return;
		}
		if (this.sketching) {
			this.status = 'Finish the sketch before picking an edge.';
			return;
		}
		const selected = (this.document as CadDocument | null)?.features?.find((feature) => feature.id === this.selected);
		this.edgePick = kind;
		this.edgeFeature = featureId || (selected?.type === kind ? selected.id : '');
		this.tool = 'select';
		this.measuring = false;
		this.measurePoints = [];
		this.measureText = '';
		this.status = kind === 'fillet'
			? 'Click an edge to round it. Each edge keeps its own radius, and it stays on that one part. Escape leaves this.'
			: 'Click an edge to chamfer it. Each edge keeps its own distance, and it stays on that one part. Escape leaves this.';
	}

	stopEdge() {
		this.edgePick = '';
		this.edgeFeature = '';
	}

	async sendEdge(op: { type: 'edge' | 'unedge' | 'edgemode'; kind?: 'fillet' | 'chamfer'; at?: number[]; [key: string]: unknown }) {
		if (this.isAssembly()) {
			this.status = this.partTabNote();
			return;
		}
		return this.enqueueEdit(async () => {
			if (!this.document) return;
			await this.drainQueue();
			if (!this.document) return;
			const id = this.document.id;
			const version = this.document.version ?? 1;
			const owner = op.type === 'unedge' ? String((this.document.features.find((item) => item.id === op.feature) as { edge?: string } | undefined)?.edge || '').split('.')[0] : '';
			try {
				const remote = await api('/document/' + id, { method: 'PATCH', body: { version, op } });
				this.takeServer(id, remote, true);
				const features: Feature[] = remote.features || [];
				if (op.type === 'edge' && op.at) {
					const at = op.at;
					const found = features.find((feature) => feature.type === op.kind && feature.edges?.some((edge) => Math.hypot(edge.at[0] - at[0], edge.at[1] - at[1], edge.at[2] - at[2]) < 0.05));
					if (found) {
						this.selected = found.id;
						this.picked = [found.id];
						this.edgeFeature = found.id;
						const count = found.edges?.length || 0;
						this.status = `${found.name || found.id} has ${count} ${count === 1 ? 'edge' : 'edges'}. Click another, or Escape to leave.`;
					}
				} else if (op.type === 'unedge' && !features.some((feature) => feature.id === op.feature)) {
					this.selected = owner && features.some((item) => item.id === owner) ? owner : '';
					this.picked = this.selected ? [this.selected] : [];
					this.edgeFeature = '';
					this.status = this.kernelNote();
				} else if (!features.some((feature) => feature.id === this.selected)) {
					this.selected = '';
					this.picked = [];
					this.edgeFeature = '';
					this.status = this.edgePick ? 'Click an edge. Escape leaves this.' : this.kernelNote();
				}
				this.error = '';
			} catch (error) {
				if (await this.conflicted(error)) return;
				if (await this.keepLocal(error, version, op)) return;
				this.error = (error as Error).message;
			}
		});
	}

	async sendArrange(op: { type: string; [key: string]: unknown }) {
		return this.enqueueEdit(async () => {
			if (!this.document) return;
			await this.drainQueue();
			if (!this.document) return;
			if (this.linkedOp(op)) {
				this.status = this.partTabNote();
				return;
			}
			const id = this.document.id;
			const version = this.document.version ?? 1;
			try {
				const remote = await api('/document/' + id, { method: 'PATCH', body: { version, op } });
				this.takeServer(id, remote, true);
			} catch (error) {
				if (await this.conflicted(error)) return;
				if (await this.keepLocal(error, version, op)) return;
				this.error = (error as Error).message;
			}
		});
	}

	setTool(tool: string) {
		this.noteUse(tool);
		if (tool === this.tool && tool !== 'select') {
			this.tool = 'select';
			this.constraint = '';
			this.live = '';
			this.status = this.sketching ? this.sketchHint() : this.kernelNote();
			return;
		}
		if (tool !== 'select' && (!this.sketching || !this.sketchFeature())) {
			this.tool = 'select';
			this.status = 'Start a sketch first. Use Start sketch at the front of the Sketch tools.';
			return;
		}
		if (tool !== 'select') {
			this.compoundPick = '';
			this.compoundAnchor = '';
			this.constraint = '';
			this.stopMove();
		}
		this.tool = tool;
		const hints: Record<string, string> = {
			select: 'Click a part to select it, then drag that selection to move it. Right-click, or press and hold, to choose the part or its parent.',
			line: 'Click the start, then click the end. The pointer snaps to a nearby point or edge. Right-click cancels.',
			curve: 'Click the start, then the end. Click the curve to add a handle, then drag that handle to bend it. Right-click cancels the length.',
			arc: 'Click the start, then the end, then pull the bulge. The pointer snaps to a nearby point or edge. Near the middle a free pointer snaps to a uniform arc; pull toward either end to bias it.',
			'center-arc': 'Click the centre, then the radius, then where the arc stops. The stop snaps to a point or a line the circle meets, or you can stop anywhere on the circle. Right-click cancels.',
			circle: 'Click the centre, then click the edge. Right-click cancels.',
			rectangle: 'Click one corner, then the opposite corner. Right-click cancels.',
			polygon: 'Click the centre, then click where a corner goes. It has 6 sides; change them in Properties.',
			text: 'Click where the letters start. They read “Text” at 8 mm. Change the letters and the size in Properties. Extrude them, then diff that solid to cut them into a shape.',
			trim: 'Click the piece of a line or shape between two crossings to cut it away.',
		};
		this.status = tool === 'select' && this.sketching ? this.sketchHint() : hints[tool] || this.kernelNote();
		if (this.compoundPick) this.noteCompound();
		this.advanceGuide(tool);
	}

	sketchFeature() {
		const id = String(this.sketchId || this.selected || '');
		const owned = this.ownerOf(id);
		if (owned?.local) {
			const feature = (owned.instance.features || []).find((item) => item.type === 'sketch' && item.id === owned.local);
			return feature ? { ...feature, id } : null;
		}
		const features: Feature[] = this.document?.features || [];
		if (this.sketchId) return features.find((feature) => feature.type === 'sketch' && feature.id === this.sketchId) || null;
		return features.find((feature) => feature.type === 'sketch') || null;
	}

	endFaces() {
		const parameters = this.viewParameters();
		return this.viewFeatures()
			.filter((feature) => feature.type === 'extrude' || (!!feature.height && feature.type !== 'sphere' && feature.type !== 'torus'))
			.map((feature) => {
				const key = feature.type === 'extrude' ? feature.distance || '' : feature.height || '';
				const base = feature.z ? parameters[feature.z] || 0 : 0;
				return { id: `${feature.id}.end`, z: (parameters[key] || 0) + base };
			});
	}

	onSketch(event: CustomEvent) {
		const detail = event.detail || {};
		if (detail.dragging !== undefined) {
			this.showDrag(String(detail.dragging || ''));
			return;
		}
		if (detail.edge && this.edgePick) {
			const edge = detail.edge;
			void this.sendEdge({
				type: 'edge',
				kind: this.edgePick,
				body: edge.body,
				at: edge.at,
				along: edge.along,
				...(edge.part ? { target: edge.part } : {}),
				...(this.edgeFeature ? { feature: this.edgeFeature } : {}),
			});
			return;
		}
		if (detail.clearSelection) {
			this.clearSelection();
			return;
		}
		if (detail.pickPart) {
			this.pickPart(String(detail.pickPart.id || ''), !!detail.pickPart.shift, !!detail.pickPart.keep);
			return;
		}
		if (detail.compound) {
			const hit = String(detail.id || '');
			if (hit) {
				const resolved = this.resolvePickId(hit);
				if (!(this.picked || []).includes(resolved)) this.pickPart(resolved);
			}
			this.combine(String(detail.compound));

			return;
		}
		if (detail.pick) {
			const clicked = String(detail.pick.face || '').split('.')[0];
			let part = String(detail.pick.part || clicked);
			const owned = this.ownerOf(this.resolvePickId(part));
			if (owned) part = owned.instance.id;
			if (part === clicked) {
				this.faceTriangle = Number.isInteger(detail.pick.triangle) ? detail.pick.triangle : null;
				this.face = detail.pick.face;
				this.faceStart = detail.pick.start ?? null;
				this.pickPart(part, false, false, true);
			} else {
				this.face = '';
				this.faceStart = null;
				this.faceTriangle = null;
				this.pickPart(part);
			}

			if (this.compoundPick) return;
			if (this.waitingTie()) return;

			const label = this.document?.instances?.find((item) => item.id === part)?.name || part;
			this.status = `${label}. ${this.kernelNote()}`;
			return;
		}
		if (detail.movePart) {
			this.beginMove(String(detail.movePart));
			return;
		}
		if (detail.pivot) {
			this.setPivot(String(detail.pivot.id || ''), detail.pivot);
			return;
		}
		if (detail.endMove) {
			this.showDrag('');
			this.stopMove();
			return;
		}
		if (detail.cancelMove) {
			this.showDrag('');
			this.stopMove();
			this.status = this.kernelNote();
			return;
		}
		if (detail.solidMenu === 'hide') {
			this.toggleReveal(String(detail.id || ''));
			return;
		}
		if (detail.solidMenu === 'copy') {
			this.copyIds(this.chosenIds(String(detail.id || '')));
			return;
		}
		if (detail.solidMenu === 'paste') {
			this.pastePart('', '');
			return;
		}
		if (detail.solidMenu === 'undo') {
			void this.undo();
			return;
		}
		if (detail.solidMenu === 'redo') {
			void this.redo();
			return;
		}
		if (detail.solidMenu === 'delete') {
			this.removeAsked({ target: 'feature', id: String(detail.id || '') });
			return;
		}
		if (detail.live !== undefined) this.live = String(detail.live || '');
		if (detail.select) this.toggleSelect(detail.select);
		else if (detail.move) {
			this.showDrag('');
			this.moveFeature(detail.move);
		}
		else if (detail.measure) this.addMeasure(detail.measure);
		else if (detail.pull) this.commit({ pull: detail.pull });
		else if (detail.drag) this.commit({ sketch: { drag: detail.drag } });
		else if (detail.shift) this.commit({ sketch: { shift: detail.shift } });
		else if (detail.line) this.commit({ sketch: { line: detail.line } });
		else if (detail.curve) this.commit({ sketch: { curve: detail.curve } });
		else if (detail.curvePoint) this.commit({ sketch: { curvePoint: detail.curvePoint } });
		else if (detail.arc) this.commit({ sketch: { arc: detail.arc } });
		else if (detail.circle) this.commit({ sketch: { circle: detail.circle } });
		else if (detail.rectangle) this.commit({ sketch: { rectangle: detail.rectangle } });
		else if (detail.polygon) this.commit({ sketch: { polygon: detail.polygon } });
		else if (detail.text) this.commit({ sketch: { text: detail.text } });
		else if (detail.trim) this.commit({ sketch: { trim: detail.trim } });
		else if (detail.status) this.status = detail.status;
	}

	/** Adds or removes a sketch pick, then finishes a waiting constraint when the picks are enough. */
	toggleSelect(hit: { point?: string; entity?: string }) {
		const sketch = this.sketchFeature();
		if (hit.point && !hit.entity && sketch && this.constraintUsesEntity(String(this.constraint || ''))) {
			const entity = this.constraintEntityAt(sketch, hit.point);
			if (entity) hit = { entity };
		}
		const selection = {
			points: [...(this.selection?.points || [])],
			entities: [...(this.selection?.entities || [])],
		};
		if (hit.point) {
			const index = selection.points.indexOf(hit.point);
			if (index >= 0) selection.points.splice(index, 1);
			else selection.points.push(hit.point);
		}
		if (hit.entity) {
			const index = selection.entities.indexOf(hit.entity);
			if (index >= 0) selection.entities.splice(index, 1);
			else selection.entities.push(hit.entity);
		}
		while (selection.points.length + selection.entities.length > 2) {
			if (selection.points.length) selection.points.shift();
			else selection.entities.shift();
		}
		this.selection = selection;
		const owner = itemOwning(sketch, String(hit.entity || hit.point || ''));
		if (sketch && owner) {
			const ref = itemRef(sketch.id, owner.id);
			const chosen = [...selection.entities, ...selection.points].some((id) => itemOwning(sketch, id)?.id === owner.id);
			if (chosen) this.selected = ref;
			else if (this.selected === ref) this.selected = '';
		}
		if (this.constraint) this.addConstraint(String(this.constraint));
	}

	waitConstraint(message: string) {
		this.error = '';
		this.status = message;
	}

	/** Starts a constraint, or finishes it when the needed picks are already in hand. */
	addConstraint(type: string) {
		this.noteUse(type);

		if (type === 'flush' || type === 'centre' || type === 'gap' || type === 'coaxial' || type === 'pin') {
			this.addTie(type);

			return;
		}

		if (!this.sketching) {
			this.status = 'Start a sketch first.';

			return;
		}

		const sketch = this.sketchFeature();

		if (!sketch) return;
		this.constraint = type;
		this.tool = 'select';
		this.live = '';
		this.sketchAnchor = null;
		const points = this.selection?.points || [];
		const entities = (this.selection?.entities || []).map((id: string) => sketch.entities?.find((entity) => entity.id === id)).filter(Boolean);
		const lines = entities.filter((entity) => entity.type === 'line');
		const circles = entities.filter((entity) => entity.type === 'circle');
		let constraint: Record<string, unknown> | null = null;
		if (type === 'horizontal' || type === 'vertical') {
			if (!lines[0]) {
				this.waitConstraint(`${type} needs a line. Click the line.`);
				return;
			}
			constraint = { type, line: lines[0].id };
		}
		if (type === 'coincident') {
			if (points.length < 2) {
				this.waitConstraint('Coincident needs two points. Click them.');
				return;
			}
			constraint = { type, a: points[0], b: points[1] };
		}
		if (type === 'diameter') {
			if (!circles[0]) {
				this.waitConstraint('Diameter needs a circle. Click it.');

				return;
			}
			constraint = { type: 'distance', a: circles[0].id, value: roundMeasure((Number(circles[0].radius) || 0) * 2) };
		}
		if (type === 'distance') {
			if (points.length >= 2) {
				const a = sketch.points?.find((point) => point.id === points[0]);
				const b = sketch.points?.find((point) => point.id === points[1]);
				constraint = { type, a: a.id, b: b.id, value: roundMeasure(Math.hypot(a.x - b.x, a.y - b.y)) };
			} else if (lines[0]) {
				const a = sketch.points?.find((point) => point.id === lines[0].a);
				const b = sketch.points?.find((point) => point.id === lines[0].b);
				constraint = { type, a: a.id, b: b.id, value: roundMeasure(Math.hypot(a.x - b.x, a.y - b.y)) };
			} else {
				this.waitConstraint('Distance needs two points or a line. Click them.');
				return;
			}
		}
		if (type === 'equal') {
			if (lines.length >= 2) constraint = { type, a: lines[0].id, b: lines[1].id };
			else if (circles.length >= 2) constraint = { type, a: circles[0].id, b: circles[1].id };
			else {
				this.waitConstraint('Equal needs two lines or two circles. Click them.');
				return;
			}
		}
		if (type === 'tangent') {
			if (lines[0] && circles[0]) constraint = { type, a: lines[0].id, b: circles[0].id };
			else if (circles.length >= 2) constraint = { type, a: circles[0].id, b: circles[1].id };
			else {
				this.waitConstraint('Tangent needs a line and a circle, or two circles. Click them.');
				return;
			}
		}
		if (type === 'angle') {
			if (lines.length < 2) {
				this.waitConstraint('Angle needs two lines. Click them.');
				return;
			}
			constraint = { type, a: lines[0].id, b: lines[1].id, value: roundMeasure(angleBetween(sketch, lines[0], lines[1])) };
		}
		if (type === 'parallel' || type === 'perpendicular') {
			if (lines.length < 2) {
				this.waitConstraint(`${type === 'parallel' ? 'Parallel' : 'Perpendicular'} needs two lines. Click them.`);
				return;
			}
			constraint = { type, a: lines[0].id, b: lines[1].id };
		}
		if (type === 'concentric') {
			const rounds = entities.filter((entity) => entity.type === 'circle' || entity.type === 'arc');
			if (rounds.length < 2) {
				this.waitConstraint('Concentric needs two circles or arcs. Click them.');
				return;
			}
			constraint = { type, a: rounds[0].id, b: rounds[1].id };
		}
		if (type === 'lock') {
			if (points[0]) constraint = { type, point: points[0] };
			else if (lines[0]) constraint = { type, line: lines[0].id };
			else if (circles[0]?.center) constraint = { type, point: circles[0].center };
			else {
				this.waitConstraint('Lock needs a point, a line, or a circle. Click it.');
				return;
			}
		}
		if (!constraint) return;
		this.constraint = '';
		this.error = '';
		this.commit({ sketch: { constraint } });
	}

	/** True while a solid constraint is waiting for its picks. */
	waitingTie() {
		const type = String(this.constraint || '');
		return type === 'flush' || type === 'centre' || type === 'gap' || type === 'coaxial' || type === 'pin';
	}

	/** True while a sketch constraint is waiting for its picks. */
	waitingSketchConstraint() {
		return !!this.constraint && !!this.sketching && !this.waitingTie();
	}

	/** True when the waiting constraint wants lines or circles, not points. */
	constraintUsesEntity(type: string) {
		return type === 'horizontal' || type === 'vertical' || type === 'equal' || type === 'tangent' || type === 'angle' || type === 'parallel' || type === 'perpendicular' || type === 'concentric' || type === 'diameter';
	}

	/**
	 * The one line or circle that owns this point, when the waiting constraint can use it.
	 * @returns The entity id, or an empty string when the point is shared or unused.
	 */
	constraintEntityAt(sketch: Feature, pointId: string) {
		const type = String(this.constraint || '');
		const found = (sketch.entities || []).filter((entity) => {
			if (entity.type === 'line') return entity.a === pointId || entity.b === pointId;
			if (entity.type === 'circle') return entity.center === pointId;
			if (entity.type === 'arc') return entity.a === pointId || entity.b === pointId;
			return false;
		}).filter((entity) => {
			if (type === 'diameter') return entity.type === 'circle';
			if (type === 'concentric') return entity.type === 'circle' || entity.type === 'arc';
			if (type === 'tangent' || type === 'equal') return entity.type === 'line' || entity.type === 'circle';
			return entity.type === 'line';
		});

		return found.length === 1 ? found[0].id : '';
	}

	/**
	 * Geometry on this item that the waiting constraint can take.
	 * @returns The points and entities to add, or null when the view still needs a click.
	 */
	constraintItemPicks(sketch: Feature, itemId: string) {
		const type = String(this.constraint || '');
		const entities = itemEntities(sketch, itemId).map((id) => sketch.entities?.find((entity) => entity.id === id)).filter((entity): entity is NonNullable<typeof entity> => !!entity);
		const lines = entities.filter((entity) => entity.type === 'line');
		const circles = entities.filter((entity) => entity.type === 'circle');
		const rounds = entities.filter((entity) => entity.type === 'circle' || entity.type === 'arc');
		if (type === 'horizontal' || type === 'vertical' || type === 'parallel' || type === 'perpendicular' || type === 'angle' || type === 'distance') {
			return lines.length === 1 ? { points: [] as string[], entities: [lines[0].id] } : null;
		}
		if (type === 'equal') {
			const usable = [...lines, ...circles];
			return usable.length === 1 ? { points: [] as string[], entities: [usable[0].id] } : null;
		}
		if (type === 'diameter') return circles.length === 1 ? { points: [] as string[], entities: [circles[0].id] } : null;
		if (type === 'concentric') return rounds.length === 1 ? { points: [] as string[], entities: [rounds[0].id] } : null;
		if (type === 'tangent') {
			const usable = [...lines, ...circles];
			return usable.length === 1 ? { points: [] as string[], entities: [usable[0].id] } : null;
		}
		if (type === 'lock') {
			if (lines.length === 1) return { points: [] as string[], entities: [lines[0].id] };
			if (circles.length === 1) return { points: [] as string[], entities: [circles[0].id] };
			const points = itemPoints(sketch, itemId);
			return points.length === 1 ? { points, entities: [] as string[] } : null;
		}

		return null;
	}

	/** Adds a sketch item to the waiting constraint, keeping the earlier picks. */
	holdConstraintPick(id: string) {
		const sketch = this.sketchFeature();
		const ref = parseItemRef(id);

		if (!sketch || !ref || ref.sketch !== sketch.id) return;

		const picks = this.constraintItemPicks(sketch, ref.item);

		if (!picks) return;

		const selection = {
			points: [...(this.selection?.points || [])],
			entities: [...(this.selection?.entities || [])],
		};
		for (const point of picks.points) {
			const index = selection.points.indexOf(point);
			if (index >= 0) selection.points.splice(index, 1);
			else selection.points.push(point);
		}
		for (const entity of picks.entities) {
			const index = selection.entities.indexOf(entity);
			if (index >= 0) selection.entities.splice(index, 1);
			else selection.entities.push(entity);
		}
		while (selection.points.length + selection.entities.length > 2) {
			if (selection.points.length) selection.points.shift();
			else selection.entities.shift();
		}
		this.selection = selection;
		const owners = [...selection.entities, ...selection.points].map((entry) => itemOwning(sketch, entry)?.id).filter(Boolean);
		this.picked = [...new Set(owners.map((item) => itemRef(sketch.id, String(item))))];
		this.selected = this.picked[this.picked.length - 1] || itemRef(sketch.id, ref.item);
		this.sketchId = sketch.id;
	}

	/** The dropped solid or extrude a pick names, including a body that holds only one. */
	tieSolidId(id: string) {
		const document = this.document as CadDocument | null;

		if (!document || !id) return '';

		const feature = document.features.find((item) => item.id === id);

		if (feature && (isDroppedShape(feature.type) || feature.type === 'extrude')) return id;

		const body = document.bodies?.find((item) => item.id === id);

		if (!body) return '';
		const solids = body.features.filter((featureId) => {
			const item = document.features.find((entry) => entry.id === featureId);
			return !!item && (isDroppedShape(item.type) || item.type === 'extrude');
		});
		return solids.length === 1 ? solids[0] : '';
	}

	/** Adds a solid to the waiting constraint, keeping the first pick. */
	pickTieSolid(id: string) {
		const solid = this.tieSolidId(id);

		if (!solid) {
			this.status = 'Pick a dropped solid or an extrude.';

			return;
		}

		const current = ((this.picked || []) as string[]).map((item) => this.tieSolidId(item)).filter(Boolean);

		if (this.constraint === 'pin') {
			this.picked = [solid];
			this.selected = solid;

			return;
		}

		if (current.includes(solid)) {
			this.picked = current;
			this.selected = solid;

			return;
		}
		this.picked = [...current, solid].slice(-2);
		this.selected = solid;
	}

	/** Places a solid constraint once the needed solids are picked. */
	addTie(type: string) {

		if (this.sketching) {
			this.status = 'Finish the sketch first.';

			return;
		}

		if (this.isAssembly()) {
			this.status = 'Open a part first.';

			return;
		}

		this.constraint = type;
		const ids = [...new Set(((this.picked || []) as string[]).map((id) => this.tieSolidId(id)).filter(Boolean))];

		if (type === 'pin') {
			if (!ids[0]) {
				this.waitConstraint('Lock position needs a solid. Pick it.');

				return;
			}
			this.constraint = '';
			void this.sendArrange({ type: 'tie', kind: 'lock', a: ids[0] });

			return;
		}

		if (ids.length < 2) {
			this.waitConstraint(`${type === 'gap' ? 'Offset' : type === 'coaxial' ? 'Concentric' : type === 'centre' ? 'Centre' : 'Flush'} needs two solids. The first stays. Pick them.`);

			return;
		}
		const kind = type === 'gap' ? 'offset' : type === 'coaxial' ? 'concentric' : type;
		this.constraint = '';
		void this.sendArrange({ type: 'tie', kind, a: ids[0], b: ids[1] });
	}

	/** Highlights the shapes a constraint holds, without changing the properties selection. */
	showHeld(detail: { ids?: string[] }) {
		const ids = (detail?.ids || []).map((id) => String(id || '')).filter(Boolean);
		if (!ids.length) return;
		this.heldShow = ids;
	}

	/** Removes a sketch constraint or a solid constraint. */
	dropConstraint(detail: { sketch?: string; id?: string }) {
		const id = String(detail?.id || '');
		const sketch = String(detail?.sketch || '');

		if (!id || !this.document) return;

		const row = sketch ? `${sketch}#${id}` : id;
		this.picked = ((this.picked || []) as string[]).filter((item) => item !== row && item !== id);

		if (this.selected === row || this.selected === id) this.selected = (this.picked as string[])[this.picked.length - 1] || '';

		if (sketch) {
			void this.commit({ sketch: { sketch, drop: { constraint: id } } });

			return;
		}

		void this.sendArrange({ type: 'tie', id, remove: true });
	}

	commit(body: { pull?: unknown; sketch?: Record<string, unknown> }) {
		if (!this.document) return Promise.resolve();
		const askedSketch = String(body.sketch?.sketch || this.sketchId || '');
		if (this.isAssembly() && (body.sketch || body.pull || this.insidePart(askedSketch))) {
			this.status = this.partTabNote();
			return Promise.resolve();
		}
		if (body.sketch) body = { sketch: { ...body.sketch, sketch: body.sketch.sketch || this.sketchId || this.sketchFeature()?.id } };
		const sketchId = String(body.sketch?.sketch || '');
		const shape = body.sketch ? draftShape(body.sketch) : null;
		const draft = shape ? { sketch: sketchId, ...shape } : null;
		if (draft) this.drafts = [...(this.drafts || []), draft];
		return this.enqueueEdit(async () => {
			try {
				await this.drainQueue();
				if (!this.document) return;
				const id = this.document.id;
				const version = this.document.version ?? 1;
				const before = this.sketchItems(sketchId);
				try {
					const remote = await api('/document/' + id, { method: 'PATCH', body: { ...body, version } });
					this.takeServer(id, remote);
					this.selection = { points: [], entities: [] };
					this.status = body.sketch ? this.sketchReport(sketchId, before, body.sketch) : this.kernelNote();
				} catch (error) {
					if (await this.conflicted(error)) return;
					this.error = (error as Error).message;
					this.revision += 1;
				}
			} finally {
				if (draft) this.drafts = (this.drafts || []).filter((item: unknown) => item !== draft);
			}
		});
	}

	sketchItems(sketchId: string): SketchItem[] {
		return (this.document?.features || []).find((feature: Feature) => feature.id === sketchId)?.items || [];
	}

	/** Says what a sketch edit added or removed, and selects a new shape so its sizes show in Properties. */
	sketchReport(sketchId: string, before: SketchItem[], edit: Record<string, unknown>): string {
		const after = this.sketchItems(sketchId);
		const had = new Set(before.map((item) => item.id));
		const has = new Set(after.map((item) => item.id));
		const added = after.filter((item) => !had.has(item.id));
		const removed = before.filter((item) => !has.has(item.id));
		const names = (items: SketchItem[]) => items.map(itemName).join(', ');
		if (edit.curvePoint) {
			const spot = edit.curvePoint as { item?: string; x?: number; y?: number };
			const itemId = String(spot.item || '');
			const made = after.find((item) => item.id === itemId);
			const sketch = (this.document?.features || []).find((feature: Feature) => feature.id === sketchId);
			if (made && sketch) {
				this.selected = itemRef(sketchId, made.id);
				this.picked = [];
				const handles = (sketch.points || []).filter((point) => point.id.startsWith(`${made.id}-p`));
				let chosen = '';
				let nearest = Infinity;
				for (const handle of handles) {
					const distance = Math.hypot(handle.x - Number(spot.x), handle.y - Number(spot.y));
					if (distance < nearest) {
						chosen = handle.id;
						nearest = distance;
					}
				}
				this.selection = { points: chosen ? [chosen] : [], entities: [] };
				return `Added a handle on ${itemName(made)}. Drag it to bend the curve.`;
			}
		}
		if (edit.trim) {
			const loosened = removed.filter((item) => item.kind !== 'line');
			return `Trimmed back to the crossings.${loosened.length ? ` ${names(loosened)} became lines so it could be cut.` : ''}`;
		}
		if (edit.mirror) {
			const across = (edit.mirror as { axis?: string }).axis ? 'the line' : 'the vertical axis';
			if (added.length) {
				this.selected = itemRef(sketchId, added[added.length - 1].id);
				this.picked = [];
			}
			return added.length ? `Mirrored ${names(added)} across ${across}.` : this.kernelNote();
		}
		if (added.length === 1) {
			const made = added[0];
			const ref = itemRef(sketchId, made.id);
			this.selected = ref;
			this.picked = edit.combine ? [ref] : [];
			if (made.target) {
				const parts = [made.target, ...(made.tools || [])].map((id) => after.find((item) => item.id === id)).filter((item): item is SketchItem => !!item);
				return `Made ${itemName(made)} from ${names(parts)}. Delete it to get them back on their own.`;
			}
			if (made.kind === 'curve') return `Added ${itemName(made)}. Click the curve to add a handle, then drag the handle to bend it.`;
			if (made.kind === 'text') return `Added ${itemName(made)}. Change the letters in Properties, then extrude them.`;
			return `Added ${itemName(made)}. Change its sizes in Properties.`;
		}
		if (added.length) return `Added ${names(added)}.`;
		if (removed.length) return `Deleted ${names(removed)}.`;
		return this.kernelNote();
	}

	/** A body that keeps its solids apart names every triangle after its solid, so hiding one only drops triangles. Undefined means the mesh is not split that way. */
	strippedMesh(body: Body, hidden: string[]): Body['mesh'] | undefined {
		const signature = `${body.id}:${body.hash || ''}:${hidden.join(',')}:${body.mesh?.indices?.length || 0}`;
		const cache = (this.stripped || (this.stripped = new Map())) as Map<string, Body['mesh'] | undefined>;
		if (cache.has(signature)) return cache.get(signature);
		const mesh = meshWithout(body.mesh, hidden);
		cache.set(signature, mesh);
		if (cache.size > 32) cache.delete(cache.keys().next().value as string);
		return mesh;
	}

	/** What a body draws with its hidden solids left out. Null means nothing is left; a joined body stays whole until it has been built without them. */
	shownMesh(body: Body): Body['mesh'] {
		const document = this.document as CadDocument | null;
		if (!document) return body.mesh;
		const view = bodyView(body, document.features, document.bodies || [], this.revealed || [], this.concealed || []);
		if (body.mesh?.parts?.length) {
			const roots = new Set(body.mesh.parts.map((part) => part.id));
			const hiddenRoots = view.hidden.filter((id) => roots.has(id));
			const hiddenMembers = view.hidden.filter((id) => !roots.has(id));
			const dropped = meshWithoutParts(body.mesh, hiddenRoots);
			if (!hiddenMembers.length) return dropped;
			const job = this.partialJob(body);
			const ready = job ? (this.partials || []).find((partial: PartialMesh) => partial.key === job.key) : undefined;
			if (ready?.mesh) return ready.mesh;
			if (job && !ready) this.schedulePartials();
			return dropped || body.mesh;
		}
		if (!view.hidden.length) return this.leaveOutConsumed(body, body.mesh);
		if (!view.shown.length) return null;
		if (body.apart) {
			const stripped = this.strippedMesh(body, view.hidden);
			if (stripped !== undefined) return this.leaveOutConsumed(body, stripped);
		}
		const job = this.partialJob(body);
		const ready = job ? (this.partials || []).find((partial: PartialMesh) => partial.key === job.key) : undefined;
		if (ready?.mesh) return this.leaveOutConsumed(body, ready.mesh);
		if (job && !ready) this.schedulePartials();
		return this.leaveOutConsumed(body, body.mesh);
	}

	/** Members a diff, intersect, round, or chamfer has used up. Their triangles must not be drawn in the result. */
	leaveOutConsumed(body: Body, mesh: Body['mesh']): Body['mesh'] {
		const document = this.document as CadDocument | null;
		if (!document || !mesh?.indices?.length) return mesh;
		const used = body.features.filter((id) => partHidden(id, document.features, document.bodies || [], this.revealed || [], this.concealed || []));
		if (!used.length) return mesh;
		const stripped = meshWithout(mesh, used);
		return stripped === undefined ? mesh : stripped;
	}

	/** Inserted solids in assembly space. Feature names are prefixed to match the part the view is editing. */
	assemblyBodies(): Body[] {
		const document = this.document as CadDocument | null;
		if (!document) return [];
		const concealed = new Set<string>(this.concealed || []);
		const rows: Body[] = [];
		for (const instance of document.instances || []) {
			if (concealed.has(instance.id)) continue;
			for (const body of instance.bodies || []) {
				if (concealed.has(`${instance.id}:${body.id}`)) continue;
				const mesh = this.shownInstanceMesh(instance, body);
				if (!mesh?.indices?.length) continue;
				rows.push({
					id: `${instance.id}:${body.id}`,
					name: body.name || instance.name,
					features: (body.features || []).map((featureId) => `${instance.id}:${featureId}`),
					placement: composePlacements(instance.placement, body.placement),
					mesh: prefixMesh(mesh, instance.id),
					...(instance.colour || body.colour ? { colour: instance.colour || body.colour } : {}),
					...(body.apart ? { apart: true } : {}),
				});
			}
		}
		return rows;
	}

	/** Hide a solid inside an inserted part the same way a part hides it, when the mesh already names that solid. */
	shownInstanceMesh(instance: Instance, body: Body): Body['mesh'] | null {
		const prefix = `${instance.id}:`;
		const local = (ids: string[]) => ids.filter((id) => id.startsWith(prefix)).map((id) => id.slice(prefix.length));
		const features = instance.features || [];
		const bodies = instance.bodies || [];
		const view = bodyView(body, features, bodies, local(this.revealed || []), local(this.concealed || []));
		const mesh = body.mesh;
		if (!mesh?.indices?.length) return null;
		if (!view.hidden.length) return mesh;
		if (!view.shown.length) return null;
		if (mesh.parts?.length) {
			const roots = new Set(mesh.parts.map((part) => part.id));
			const hiddenRoots = view.hidden.filter((id) => roots.has(id));
			if (!hiddenRoots.length) return mesh;
			const dropped = meshWithoutParts(mesh, hiddenRoots);
			return dropped?.indices?.length ? dropped : null;
		}
		if (body.apart) {
			const stripped = meshWithout(mesh, view.hidden);
			if (stripped === null) return null;
			if (stripped) return stripped;
		}
		return mesh;
	}

	shownBodies(taken: Set<string>): Body[] {
		return (this.shownParts || []).flatMap((part: { id: string; mesh?: Body['mesh']; placement?: Body['placement'] }) => {
			if (!part.mesh?.indices?.length || taken.has(part.id)) return [];
			return [{
				id: part.id,
				features: [part.id],
				placement: part.placement || { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 },
				mesh: part.mesh,
			} as Body];
		});
	}

	displayBodies() {
		const document = this.document as CadDocument | null;
		if (!document) return [];
		const concealed = new Set<string>(this.concealed || []);
		if (this.isAssembly(document)) {
			const rows = this.assemblyBodies();
			return rows.concat(this.shownBodies(new Set(rows.map((body) => body.id))));
		}
		if (!document.bodies?.length) return [];
		const parents = featureParents(document.features, document.bodies);
		const hiddenBody = (bodyId: string) => {
			if (concealed.has(bodyId)) return true;
			const body = document.bodies?.find((item) => item.id === bodyId);
			if (body && concealed.has(bodyFolder(body, document.features))) return true;
			if (!body) return false;
			const result = resultFeatureId(body, document.features, parents);
			return !!result && concealed.has(result);
		};
		const diff = document.features.find((feature) => feature.type === 'diff' && document.bodies?.some((body) => body.id === feature.tool));
		const cutShowing = !!diff?.target && !!document.mesh?.indices?.length && !concealed.has(diff.id) && !hiddenBody(String(diff.target)) && !concealed.has(String(diff.tool));
		const fused = document.bodies.flatMap((body) => {
			if (!body.mesh?.indices?.length || hiddenBody(body.id)) return [];
			if (diff && body.id === diff.tool) return [];
			if (cutShowing && body.id === diff?.target) return [];
			const mesh = this.shownMesh(body);
			if (!mesh?.indices?.length) return [];
			return [mesh === body.mesh ? body : { ...body, mesh }];
		});
		if (cutShowing && diff?.target) {
			fused.unshift({
				id: String(diff.target),
				features: document.bodies.find((body) => body.id === diff.target)?.features || [],
				placement: { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 },
				mesh: document.mesh,
			} as Body);
		}
		return fused.concat(this.shownBodies(new Set(fused.map((body) => body.id))));
	}

	placements() {
		const document = this.document as CadDocument | null;
		if (!document) return [];
		const rows = [];
		const pose = (body: { id: string; placement: { x: number; y: number; z: number; rx: number; ry: number; rz: number } }, id: string, local: boolean, feature?: Feature) => ({
			id,
			bodyId: body.id,
			local,
			x: local ? (feature?.x ? Number(document.parameters[feature.x]) || 0 : 0) : body.placement.x,
			y: local ? (feature?.y ? Number(document.parameters[feature.y]) || 0 : 0) : body.placement.y,
			z: local ? (feature?.z ? Number(document.parameters[feature.z]) || 0 : 0) : body.placement.z,
			rx: body.placement.rx,
			ry: body.placement.ry,
			rz: body.placement.rz,
			anchorX: body.placement.x,
			anchorY: body.placement.y,
			anchorZ: body.placement.z,
		});
		for (const feature of document.features) {
			if (feature.type !== 'sketch' || !this.shapeVisible(feature.id)) continue;
			const owner = document.bodies?.find((item) => item.features.includes(feature.id));
			const shifted = sketchPose(feature, document.parameters);
			const anchor = owner?.placement || { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 };
			rows.push({
				id: feature.id,
				bodyId: owner?.id || feature.id,
				local: true,
				x: shifted.x,
				y: shifted.y,
				z: shifted.z,
				rx: anchor.rx,
				ry: anchor.ry,
				rz: anchor.rz,
				anchorX: anchor.x,
				anchorY: anchor.y,
				anchorZ: anchor.z,
			});
		}
		for (const feature of document.features) {
			if (!isMovableSolid(feature.type) || !this.shapeVisible(feature.id)) continue;
			const body = document.bodies?.find((item) => item.features.includes(feature.id));
			if (!body) continue;
			const local = solidMates(document, feature.id) > 1 || !!feature.x;
			rows.push(pose(body, feature.id, local, feature));
		}
		for (const body of document.bodies || []) {
			if (!this.shapeVisible(body.id)) continue;
			rows.push(pose(body, body.id, false));
			for (const feature of document.features) {
				if (!body.features.includes(feature.id) || feature.type !== 'merge') continue;
				if (!this.shapeVisible(feature.id)) continue;
				rows.push(pose(body, feature.id, true, feature));
			}
		}
		for (const instance of document.instances || []) {
			if ((this.concealed || []).includes(instance.id)) continue;
			const parameters = instance.parameters || {};
			for (const feature of instance.features || []) {
				if (feature.type !== 'sketch' || !this.shapeVisible(`${instance.id}:${feature.id}`)) continue;
				const owner = (instance.bodies || []).find((item) => item.features.includes(feature.id));
				const shifted = sketchPose(feature, parameters);
				const anchor = composePlacements(instance.placement, owner?.placement || { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 });
				rows.push({
					id: `${instance.id}:${feature.id}`,
					bodyId: owner ? `${instance.id}:${owner.id}` : instance.id,
					local: true,
					x: shifted.x,
					y: shifted.y,
					z: shifted.z,
					rx: anchor.rx,
					ry: anchor.ry,
					rz: anchor.rz,
					anchorX: anchor.x,
					anchorY: anchor.y,
					anchorZ: anchor.z,
				});
			}
			rows.push({
				id: instance.id,
				bodyId: instance.id,
				local: false,
				x: instance.placement.x,
				y: instance.placement.y,
				z: instance.placement.z,
				rx: instance.placement.rx,
				ry: instance.placement.ry,
				rz: instance.placement.rz,
				anchorX: instance.placement.x,
				anchorY: instance.placement.y,
				anchorZ: instance.placement.z,
			});
		}
		return rows;
	}

	moveFeature(move: { id: string; x?: number; y?: number; z?: number; axis?: string; value?: number; snap?: string; once?: boolean; dx?: number; dy?: number; dz?: number; turn?: number; pivot?: { x: number; y: number; z: number } | null }) {
		const placed = this.placements().find((item) => item.id === move.id);
		const ownedMove = this.ownerOf(move.id);
		if (ownedMove?.local) {
			this.status = this.partTabNote();
			return;
		}
		const feature = ownedMove?.local
			? (ownedMove.instance.features || []).find((item) => item.id === ownedMove.local)
			: this.document?.features.find((item) => item.id === move.id);
		const body = this.document?.bodies?.find((item) => item.id === move.id);
		const instance = this.document?.instances?.find((item) => item.id === move.id);
		if (!placed || !this.document || (!feature && !body && !instance)) return;
		const parameters = (ownedMove?.local ? ownedMove.instance.parameters : this.document.parameters) || {};
		const sentId = ownedMove?.local ? move.id : (feature?.id || move.id);
		const axis = move.axis || 'xy';
		const snap = move.snap ? `${move.snap} ` : '';
		const again = move.once ? '' : 'Drag again, or press Escape or right-click when you are done.';
		const by = dragBy(move);
		if (feature?.type === 'sketch') {
			const sketch = ownedMove?.local ? { ...feature, id: ownedMove.local } : feature;
			const current = sketchPose(sketch, parameters);
			const next = { ...current };
			if (axis === 'line') {
				next.x = Number(move.x);
				next.y = Number(move.y);
				next.z = Number(move.z);
				const label = feature.name || feature.id;
				this.status = `${label} is at ${next.x}, ${next.y}, ${next.z}.${by} ${again}`.trim();
				this.writeSketchPose(sketch, next, ownedMove?.instance.id || '');
				return;
			}
			if (axis === 'z') next.z = Number(move.value);
			else if (axis === 'rx' || axis === 'rz') {
				next[axis] = Number(move.value);
				const turned = settledPose(current, next, move.pivot || this.turnPivot(feature.id));
				next.x = turned.x;
				next.y = turned.y;
				next.z = turned.z;
			} else {
				next.x = move.x ?? current.x;
				next.y = move.y ?? current.y;
			}
			const label = feature.name || feature.id;
			const turned = axis === 'rx' ? next.rx : next.rz;
			this.status = axis === 'z'
				? `${label} is ${next.z} mm off the bed.${by} ${snap}${again}`
				: axis === 'rx' || axis === 'rz'
					? `${label} is turned ${turned}°.${by} ${again}`
					: `${label} is at ${next.x}, ${next.y}.${by} ${snap}${again}`.trim();
			this.writeSketchPose(sketch, next, ownedMove?.instance.id || '');
			return;
		}
		const name = feature?.name || body?.name || instance?.name || move.id;
		if (axis === 'line') {
			const x = Number(move.x);
			const y = Number(move.y);
			const z = Number(move.z);
			if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return;
			if (!placed.local) {
				this.queuePlacement(placed.bodyId, { x, y, z }, true);
				this.status = `${name} is at ${x}, ${y}, ${z}.${by} ${again}`;
				return;
			}
			if (!feature) return;
			this.status = `${name} is at ${x}, ${y}, ${z}.${by} ${again}`;
			void this.sendOffset(sentId, x, y, z);
			return;
		}
		if (axis === 'z' || axis === 'rx' || axis === 'rz') {
			const value = Number(move.value);
			if (!Number.isFinite(value)) return;
			if (!placed.local) {
				if (axis === 'z') {
					this.queuePlacement(placed.bodyId, { z: value }, true);
					this.status = `${name} is ${value} mm off the bed.${by} ${snap}${again}`;
					return;
				}
				const body = this.document.bodies?.find((item) => item.id === placed.bodyId);
				const instancePose = this.document.instances?.find((item) => item.id === placed.bodyId);
				const current = body?.placement || instancePose?.placement || { x: placed.x, y: placed.y, z: placed.z || 0, rx: placed.rx || 0, ry: placed.ry || 0, rz: placed.rz || 0 };
				const turned = settledPose(current, { ...current, [axis]: value }, move.pivot || this.turnPivot(placed.bodyId));
				this.queuePlacement(placed.bodyId, { x: turned.x, y: turned.y, z: turned.z, rx: turned.rx, ry: turned.ry, rz: turned.rz }, true);
				this.status = `${name} is turned ${value}°.${by} ${again}`;
				return;
			}
			if (!feature) return;
			const x = feature.x ? Number(parameters[feature.x]) || 0 : placed.x;
			const y = feature.y ? Number(parameters[feature.y]) || 0 : placed.y;
			const z = axis === 'z' ? value : (feature.z ? Number(parameters[feature.z]) || 0 : placed.z);
			const rotation = {
				rx: axis === 'rx' ? value : (feature.rx ? Number(parameters[feature.rx]) || 0 : 0),
				ry: feature.ry ? Number(parameters[feature.ry]) || 0 : 0,
				rz: axis === 'rz' ? value : (feature.rz ? Number(parameters[feature.rz]) || 0 : 0),
			};
			this.status = axis === 'z'
				? `${name} is ${value} mm off the bed.${by} ${snap}${again}`
				: `${name} is turned ${value}°.${by} ${again}`;
			if (this.placer?.id === sentId) this.placer = { ...this.placer, spin: rotation };
			void this.sendOffset(sentId, x, y, z, rotation, axis === 'z' ? null : (move.pivot || this.turnPivot(sentId)));
			return;
		}
		const done = `${name} is at ${move.x}, ${move.y}.${by} ${snap}${again}`.trim();
		if (!placed.local) {
			this.queuePlacement(placed.bodyId, { x: move.x, y: move.y }, true);
			this.status = done;
			return;
		}
		if (!feature) return;
		if (feature.x && feature.y) {
			const x = move.x ?? placed.x;
			const y = move.y ?? placed.y;
			const z = feature.z ? Number(parameters[feature.z]) || 0 : placed.z || 0;
			this.status = done;
			void this.sendOffset(sentId, x, y, z);
			return;
		}
		this.status = done;
		void this.sendOffset(sentId, move.x ?? placed.x, move.y ?? placed.y, placed.z || 0);
	}

	async sendOffset(featureId: string, x: number, y: number, z: number, rotation?: { rx?: number; ry?: number; rz?: number }, pivot?: { x: number; y: number; z: number } | null, paint = true) {
		const document = this.document as CadDocument | null;
		if (!document) return;
		if (this.insidePart(featureId)) {
			this.status = this.partTabNote();
			return;
		}
		const spin = rotation || {};
		const entry = { featureId, x, y, z, rx: spin.rx, ry: spin.ry, rz: spin.rz, px: pivot?.x, py: pivot?.y, pz: pivot?.z };
		this.pendingOffset = { ...(this.pendingOffset || {}), [featureId]: entry };
		this.document = posedDocument(document, featureId, x, y, z, spin, pivot);
		const body = document.bodies?.find((item) => item.features.includes(featureId));
		if (paint && body) {
			const stamp = ++this.meshStamp;
			void this.paintBody(document.id, body.id, stamp);
		}
		return this.enqueueEdit(() => this.postOffset());
	}

	async flushOffset() {
		return this.enqueueEdit(() => this.postOffset());
	}

	/** Sends the newest offset for one feature. Other features keep their own pending pose. */
	async postOffset() {
		if (!this.pendingOffset || !this.document) return;
		await this.drainQueue();
		if (!this.document || !this.pendingOffset) return;
		const key = Object.keys(this.pendingOffset)[0];
		if (!key) {
			this.pendingOffset = null;
			return;
		}
		const latest = this.pendingOffset[key];
		const rest = { ...this.pendingOffset };
		delete rest[key];
		this.pendingOffset = Object.keys(rest).length ? rest : null;
		const id = this.document.id;
		const version = this.document.version ?? 1;
		const op: { type: 'offset'; feature: string; x: number; y: number; z: number; rx?: number; ry?: number; rz?: number; px?: number; py?: number; pz?: number } = {
			type: 'offset',
			feature: latest.featureId,
			x: latest.x,
			y: latest.y,
			z: latest.z,
		};
		if (latest.rx !== undefined) op.rx = latest.rx;
		if (latest.ry !== undefined) op.ry = latest.ry;
		if (latest.rz !== undefined) op.rz = latest.rz;
		if (Number.isFinite(latest.px) && Number.isFinite(latest.py) && Number.isFinite(latest.pz)) {
			op.px = latest.px;
			op.py = latest.py;
			op.pz = latest.pz;
		}
		if (this.insidePart(latest.featureId)) {
			this.pendingOffset = null;
			this.status = this.partTabNote();
			return;
		}
		try {
			const remote = await api('/document/' + id, { method: 'PATCH', body: { version, op } });
			this.takeServer(id, remote, true);
			this.scheduleGhosts();
			if (this.pendingOffset) await this.postOffset();
		} catch (error) {
			const leftover = this.pendingOffset;
			this.pendingOffset = null;
			if (await this.conflicted(error)) return;
			if (await this.keepLocal(error, version, op)) {
				this.pendingOffset = leftover;
				if (this.pendingOffset) await this.postOffset();
				return;
			}
			this.error = (error as Error).message;
		}
	}

	copySelection() {
		if ((this.chosenIds(String(this.selected || '')) as string[]).some((id) => this.insidePart(id))) {
			this.status = this.partTabNote();
			return;
		}
		return this.copyIds(this.chosenIds(String(this.selected || '')));
	}

	deleteSelection() {
		const document = this.document as CadDocument | null;
		const id = this.selected as string;
		if (!document || !id) return;
		if (document.joints?.some((joint) => joint.id === id)) {
			this.unfasten(id);
			return;
		}
		if (parseConstraintRef(id) || (document.constraints || []).some((tie) => tie.id === id)) {
			this.removeAsked({ target: 'constraint', id });

			return;
		}
		this.removeAsked({ target: 'feature', id });
	}

	onHinge(detail: { id?: string; angle?: number; axis?: string; play?: boolean; clear?: boolean; seconds?: number }) {
		const document = this.document as CadDocument | null;
		if (!document || !this.isAssembly(document)) return;
		const joint = (document.joints || []).find((item) => item.id === detail.id);
		if (!joint) return;
		if (detail.clear) {
			this.stopMotion();
			void this.sendArrange({ type: 'joint', id: joint.id, a: joint.a, b: joint.b, hinge: null });
			this.status = 'The hinge is off. The parts move together from here.';
			return;
		}
		const hinge = this.hingeOf(document, joint, detail);
		if (!hinge) return;
		this.document = { ...document, joints: (document.joints || []).map((item) => item.id === joint.id ? { ...item, hinge } : item) };
		if (detail.play === false) return;
		this.playHinge(joint.b, joint.id, hinge, detail.seconds);
	}

	hingeOf(document: CadDocument, joint: { id: string; a: string; b: string; hinge?: { axis: 'x' | 'y' | 'z'; angle: number; pivot: { x: number; y: number; z: number }; rest: { x: number; y: number; z: number; rx: number; ry: number; rz: number } } }, detail: { angle?: number; axis?: string }) {
		const axis = detail.axis === 'x' || detail.axis === 'y' || detail.axis === 'z' ? detail.axis : joint.hinge?.axis || 'z';
		const raw = detail.angle === undefined ? joint.hinge?.angle ?? 90 : Number(detail.angle);
		if (!Number.isFinite(raw)) return null;
		const angle = Math.max(-360, Math.min(360, raw));
		if (joint.hinge) return { ...joint.hinge, axis, angle };
		const ground = (document.instances || []).find((item) => item.id === joint.a);
		const driven = (document.instances || []).find((item) => item.id === joint.b);
		if (!ground || !driven) return null;
		return {
			axis,
			angle,
			pivot: { x: ground.placement.x || 0, y: ground.placement.y || 0, z: ground.placement.z || 0 },
			rest: {
				x: driven.placement.x || 0,
				y: driven.placement.y || 0,
				z: driven.placement.z || 0,
				rx: driven.placement.rx || 0,
				ry: driven.placement.ry || 0,
				rz: driven.placement.rz || 0,
			},
		};
	}

	playHinge(instanceId: string, jointId: string, hinge: { axis: 'x' | 'y' | 'z'; angle: number; pivot: { x: number; y: number; z: number }; rest: { x: number; y: number; z: number; rx: number; ry: number; rz: number } }, seconds?: number) {
		this.stopMotion();
		const documentId = this.document?.id || '';
		const duration = Math.min(30000, Math.max(200, (Number(seconds) || 3) * 1000));
		const run = this.motionRun;
		let started = 0;
		this.playing = true;
		const tick = (now: number) => {
			if (this.motionRun !== run || !this.document || this.document.id !== documentId) {
				if (this.motionRun === run) this.playing = false;
				return;
			}
			if (!started) started = now;
			const along = Math.min(1, (now - started) / duration);
			this.showHinge(instanceId, hinge, hinge.angle * along);
			if (along < 1) {
				this.motionFrame = requestAnimationFrame(tick);
				return;
			}
			this.motionFrame = 0;
			const joint = (this.document.joints || []).find((item) => item.id === jointId);
			if (!joint) {
				this.playing = false;
				return;
			}
			this.status = `The hinge is at ${hinge.angle}°. This is the motion, not a stress result.`;
			void this.sendArrange({ type: 'joint', id: joint.id, a: joint.a, b: joint.b, hinge }).finally(() => {
				if (this.motionRun !== run) return;
				this.playing = false;
				void this.catchLive();
			});
		};
		this.showHinge(instanceId, hinge, 0);
		this.status = `Playing the hinge to ${hinge.angle}° over ${Math.round(duration / 100) / 10}s.`;
		this.motionFrame = requestAnimationFrame(tick);
	}

	showHinge(instanceId: string, hinge: { axis: 'x' | 'y' | 'z'; angle: number; pivot: { x: number; y: number; z: number }; rest: { x: number; y: number; z: number; rx: number; ry: number; rz: number } }, angle: number) {
		const document = this.document as CadDocument | null;
		if (!document) return;
		const pose = hingePlacement(hinge.rest, hinge.pivot, hinge.axis, angle);
		this.document = {
			...document,
			instances: (document.instances || []).map((item) => item.id === instanceId ? { ...item, placement: { x: pose.x, y: pose.y, z: pose.z, rx: pose.rx, ry: pose.ry, rz: pose.rz } } : item),
		};
	}

	stopMotion() {
		if (this.motionFrame) cancelAnimationFrame(this.motionFrame);
		this.motionFrame = 0;
		this.motionRun = (this.motionRun || 0) + 1;
		this.playing = false;
	}

	fastenParts(a: string, b: string) {
		const document = this.document as CadDocument | null;
		if (!document || !this.isAssembly(document) || !a || !b || a === b) return;
		if (fastenedIds(document.joints || [], a).includes(b)) {
			this.status = 'Those parts already move together.';
			return;
		}
		const instances = document.instances || [];
		if (!instances.some((item) => item.id === a) || !instances.some((item) => item.id === b)) return;
		const id = nextJointId(document.joints);
		this.document = { ...document, joints: [...(document.joints || []), { id, a, b }] };
		this.selected = id;
		this.picked = [id];
		const name = (part: string) => instances.find((item) => item.id === part)?.name || part;
		this.status = `${name(a)} is fastened to ${name(b)}. Move either one and the other follows.`;
		void this.sendArrange({ type: 'joint', id, a, b });
	}

	unfasten(id: string) {
		const document = this.document as CadDocument | null;
		const joint = document?.joints?.find((item) => item.id === id);
		if (!document || !joint) return;
		const joints = (document.joints || []).filter((item) => item.id !== id);
		const next = { ...document };
		if (joints.length) next.joints = joints;
		else delete next.joints;
		this.document = next;
		if (this.selected === id) {
			this.selected = '';
			this.picked = [];
		}
		this.status = 'The joint is gone. The parts move on their own.';
		void this.sendArrange({ type: 'joint', id, a: joint.a, b: joint.b, remove: true });
	}

	pasteSelection() {
		const document = this.document as CadDocument | null;
		if (this.isAssembly()) {
			this.status = this.partTabNote();
			return;
		}
		if (!document || !this.clip) {
			this.status = 'Copy a part to paste another.';
			return;
		}
		const id = this.selected as string;
		if (id && (document.folders || []).some((folder) => folder.id === id)) {
			this.pastePart(id, '');
			return;
		}
		const into = id && (document.features.some((feature) => feature.id === id) || (document.bodies || []).some((body) => body.id === id)) ? id : '';
		this.pastePart('', into);
	}

	nudge(event: KeyboardEvent) {
		const chord = event.ctrlKey || event.metaKey;
		const key = event.key.toLowerCase();
		if (chord && key === 's') {
			event.preventDefault();
			if (event.shiftKey) this.beginSaveAs();
			else void this.saveFile();
			return;
		}
		if (this.chooser && !typingTarget(event)) {
			if (event.key === 'Enter' && this.libraryPick) {
				event.preventDefault();
				this.browserActivate();
				return;
			}
			if (event.key === 'Enter' && this.libraryFolder) {
				event.preventDefault();
				this.browseLibrary(String(this.libraryFolder));
				return;
			}
			if (event.key === 'Backspace' && this.shelf && !event.repeat) {
				event.preventDefault();
				this.upDirectory();
				return;
			}
		}
		if (!typingTarget(event)) {
			const key = event.key.toLowerCase();
			const chord = event.ctrlKey || event.metaKey;
			if (chord && key === 'z' && !event.shiftKey) {
				event.preventDefault();
				if (!event.repeat) {
					if (this.moveId) this.stopMove();
					void this.undo();
				}
				return;
			}
			if (chord && key === 'z' && event.shiftKey) {
				event.preventDefault();
				if (!event.repeat) {
					if (this.moveId) this.stopMove();
					void this.redo();
				}
				return;
			}
			if (chord && key === 'y') {
				event.preventDefault();
				if (!event.repeat) {
					if (this.moveId) this.stopMove();
					void this.redo();
				}
				return;
			}
			if (chord && key === 'h' && this.selected) {
				event.preventDefault();
				if (!event.repeat) this.toggleReveal(String(this.selected));
				return;
			}
			if (chord && key === 'c' && this.copySelection()) {
				event.preventDefault();
				return;
			}
			if (chord && key === 'v' && this.clip) {
				event.preventDefault();
				this.pasteSelection();
				return;
			}
			if (!chord && event.key === 'Delete' && this.selected && !event.repeat) {
				event.preventDefault();
				this.deleteSelection();
				return;
			}
		}
		if (event.key !== 'Escape') return;
		if (this.welcome) {
			event.preventDefault();
			this.dismissWelcome();

			return;
		}
		if (this.compoundPick) {
			event.preventDefault();
			this.endMode();

			return;
		}
		if (this.closeAsk) {
			event.preventDefault();
			this.closeAsk = '';
			return;
		}
		if (this.edgePick && !this.sketching) {
			event.preventDefault();
			this.stopEdge();
			this.status = this.kernelNote();
			return;
		}
		if (this.panelSheet) {
			event.preventDefault();
			this.panelSheet = '';
			return;
		}
		if (this.fileAsk) {
			event.preventDefault();
			this.fileAsk = '';
			this.inserting = false;
			this.importInsert = false;
			return;
		}
		if (this.chooser || this.naming) {
			event.preventDefault();
			if (this.chooser && this.libraryMenu) {
				this.libraryMenu = null;
				return;
			}
			if (this.chooser && this.libraryMode) {
				this.libraryMode = '';
				return;
			}
			this.chooser = false;
			this.naming = false;
			return;
		}
		if (this.drawer) {
			event.preventDefault();
			this.drawer = '';
			return;
		}
		if (this.measuring) {
			event.preventDefault();
			this.measuring = false;
			this.measurePoints = [];
			this.measureText = '';
			this.live = '';
			this.status = this.kernelNote();
			return;
		}
		if (this.moveId) {
			event.preventDefault();
			this.stopMove();
			this.status = this.kernelNote();
			return;
		}
		if (this.constraint) {
			event.preventDefault();
			this.constraint = '';
			this.tool = 'select';
			this.live = '';
			this.status = this.sketching ? this.sketchHint() : this.kernelNote();
			return;
		}
		if (this.tool && this.tool !== 'select') {
			event.preventDefault();
			this.setTool('select');
			return;
		}
		if (this.sketching) {
			event.preventDefault();
			this.finishSketch();
			return;
		}
		if (this.menu) {
			event.preventDefault();
			this.menu = '';
		}
	}

	placeFolders() {
		if (this.filePlace === 'account' && this.user?.guest) return [];
		const source = this.filePlace === 'account' ? this.library : this.computerFolders;
		return libraryFolders(source || []);
	}

	partHome(id: string): 'computer' | 'account' | 'drive' {
		const marked = knownHome(id);
		if (marked) return marked;
		if (driveFileFor(id) || (this.driveFiles || []).some((part: { id: string }) => part.id === id)) return 'drive';
		if ((this.computerFiles || []).some((part: { id: string }) => part.id === id)) return 'computer';
		return 'account';
	}

	fileAskSheet() {
		const ask = String(this.fileAsk || '');
		const title = ask === 'save-as' ? 'Save as' : ask === 'insert' ? 'Insert part' : 'Open';
		const local = ask === 'save-as' ? 'Save on this computer' : 'Local file';
		const cloud = ask === 'save-as' ? 'Save to cloud account' : 'Cloud file';
		const drive = ask === 'save-as' ? 'Save to Google Drive' : 'Google Drive';
		const close = () => {
			this.fileAsk = '';
			this.inserting = false;
			this.importInsert = false;
		};
		return html`
			<div class="sheet" @click=${(event: Event) => { if (event.target === event.currentTarget) close(); }}>
				<div class="dialog" role="dialog" aria-label=${title} @click=${(event: Event) => event.stopPropagation()}>
					<header>${title}</header>
					<p>${ask === 'save-as' ? 'Choose where the copy goes.' : 'Choose where to open the file from.'}</p>
					<div class="choices">
						<button type="button" @click=${() => this.chooseFileSource('local')}>${local}</button>
						${driveConfigured() ? html`<button type="button" @click=${() => this.chooseFileSource('drive')}>${drive}</button>` : ''}
						${apiConfigured() && !this.user?.guest ? html`<button type="button" @click=${() => this.chooseFileSource('cloud')}>${cloud}</button>` : ''}
					</div>
					<div class="actions"><button type="button" @click=${close}>Close</button></div>
				</div>
			</div>`;
	}

	openSheet() {
		const shelf = String(this.shelf || '');
		const assemblyId = this.isAssembly() ? this.document?.id : '';
		const directories = this.browserFolders();
		const shown = this.browserFiles().filter((item) => !(this.inserting && (item.kind === 'assembly' || item.id === assemblyId)));
		const picked = shown.find((item) => item.id === this.libraryPick);
		const folderTarget = directories.find((folder) => folder.id === this.libraryFolder) || directories.find((folder) => folder.id === this.libraryPick);
		const mode = String(this.libraryMode || '');
		const naming = (kind: 'part' | 'folder', id: string) => (kind === 'part' ? mode === 'rename' && id === this.libraryPick : mode === 'rename-folder' && id === this.libraryFolder);
		const nameField = (label: string) => html`<input class="library-name" aria-label=${label} .value=${this.libraryDraft || ''} @click=${(event: Event) => event.stopPropagation()} @input=${(event: Event) => { this.libraryDraft = (event.target as HTMLInputElement).value; }} @keydown=${(event: KeyboardEvent) => this.libraryNameKey(event)} />`;
		const pendingParent = mode === 'folder' ? String(this.libraryParent || '') : '';
		const nested = folderTarget ? (this.library || []).some((folder: { parent?: string }) => folder.parent === folderTarget.id) : false;
		const saving = this.fileIntent === 'save' || this.fileIntent === 'save-as';
		const title = this.inserting ? 'Insert part' : saving ? 'Save as' : 'Open';
		const folderSelected = directories.some((folder) => folder.id === this.libraryPick);
		const crumbs = this.browserCrumbs();
		const canMakeFolder = this.filePlace === 'drive' || (!this.user?.guest && cloud());
		const actionLabel = folderSelected || !saving ? 'Open' : 'Save';
		const driveBusy = this.filePlace === 'drive' && !!this.working;
		const actionDisabled = driveBusy || (folderSelected ? false : saving ? (this.filePlace !== 'drive' && !!this.user?.guest) : !picked);
		return html`
			<div class="sheet" @click=${(event: Event) => { if (event.target === event.currentTarget) { this.chooser = false; this.inserting = false; } }}>
				<div class="dialog library" role="dialog" aria-label=${title} @click=${(event: Event) => event.stopPropagation()} @contextmenu=${(event: MouseEvent) => { event.preventDefault(); if ((event.target as HTMLElement).closest?.('.files')) return; this.openLibraryMenu(event, 'place', ''); }}>
					<div class="browser-bar">
						<div class="browser-title">
							<strong>${title}</strong>
							${driveBusy ? html`<span class="busy" role="status"><span class="busy-mark" aria-hidden="true"></span>${this.workingLabel || 'Working…'}</span>` : ''}
						</div>
						<div class="browser-tools">
							${canMakeFolder ? html`<button class="quiet" type="button" ?disabled=${driveBusy} @click=${() => { this.libraryFolder = ''; this.startLibrary('folder'); }}>New folder</button>` : ''}
							${this.filePlace === 'drive' && !saving ? html`<button class="quiet" type="button" @click=${() => { void this.pickDriveOpen(); }}>Choose file</button>` : ''}
						</div>
					</div>
					<div class="location">
						<button class="up" type="button" ?disabled=${!shelf} @click=${() => this.upDirectory()}>Up</button>
						<div class="crumbs" @pointerenter=${(event: PointerEvent) => showTip(event.currentTarget as HTMLElement, this.filePlace === 'drive' ? (this.driveRoot || 'Google Drive') : this.filePlace === 'computer' ? (this.computerRoot || 'This computer') : 'Cloud account')} @pointerleave=${() => hideTip()}>
							${crumbs.map((crumb, index) => html`${index ? html`<span class="sep">›</span>` : ''}<button type="button" class=${crumb.id === shelf ? 'on' : ''} @click=${() => this.browseLibrary(crumb.id)}>${crumb.name}</button>`)}
						</div>
					</div>
					${this.error ? html`<p class="problem" role="alert">${this.error}</p>` : ''}
					${mode === 'delete' && picked ? html`<p class="confirm">Delete ${picked.name}? This removes it from ${this.filePlace === 'drive' ? 'Google Drive' : this.filePlace === 'computer' ? 'this computer' : 'your account'}. <button type="button" @click=${() => { void this.deleteLibrary(); }}>Delete</button><button class="quiet" type="button" @click=${() => { this.libraryMode = ''; }}>Cancel</button></p>` : ''}
					${this.filePlace === 'drive' && this.driveAccess !== 'ready' ? html`<p class="confirm">Sign in to Google Drive to see this folder. <button type="button" @click=${() => { void this.allowDrive(); }}>Sign in</button></p>` : ''}
					${this.filePlace === 'drive' && saving ? html`<p class="confirm">Saving in ${this.driveRoot || 'My Drive'}. <button type="button" ?disabled=${driveBusy} @click=${() => { void this.chooseDriveFolder(); }}>Choose folder</button></p>` : ''}
					${mode === 'delete-folder' && folderTarget ? html`<p class="confirm">Delete ${folderTarget.name}? Parts in it go back to the folder above.${nested ? ' Folders inside it move up.' : ''} <button type="button" @click=${() => { void this.deleteShelf(); }}>Delete folder</button><button class="quiet" type="button" @click=${() => { this.libraryMode = ''; }}>Cancel</button></p>` : ''}
					${mode === 'replace' ? html`<p class="confirm">${cadFileName(String(this.saveAsName || ''))} is already in this folder. Replace it? <button type="button" @click=${() => { this.libraryMode = ''; void this.saveHere(true); }}>Replace</button><button class="quiet" type="button" @click=${() => { this.libraryMode = ''; }}>Cancel</button></p>` : ''}
					<div class="browser cloud">
						<div class="files" @contextmenu=${(event: MouseEvent) => this.openLibraryMenu(event, 'place', '')}>
							<div class="head"><span>Name</span><span>Modified</span></div>
							${mode === 'folder' && pendingParent === shelf ? html`<div class="file dir on"><span class="name">${nameField('Folder name')}</span><span class="when">Folder</span></div>` : ''}
							${directories.map((folder) => html`
								<button type="button" class=${folder.id === this.libraryPick ? 'file dir on' : 'file dir'} @click=${() => this.selectBrowserRow(folder.id, true)} @dblclick=${() => this.browseLibrary(folder.id)} @contextmenu=${(event: MouseEvent) => this.openLibraryMenu(event, 'folder', folder.id)} @keydown=${(event: KeyboardEvent) => { if (event.key === 'Enter' && !naming('folder', folder.id)) { event.preventDefault(); event.stopPropagation(); this.browseLibrary(folder.id); } }}>
									<span class="name">${naming('folder', folder.id) ? nameField('Folder name') : folder.name}</span>
									<span class="when">Folder</span>
								</button>
							`)}
							${shown.map((item) => html`
								<button type="button" class=${item.id === this.libraryPick ? 'file on' : 'file'} @click=${() => this.selectBrowserRow(item.id, false)} @dblclick=${() => this.openBrowserRow(item.id, false)} @contextmenu=${(event: MouseEvent) => this.openLibraryMenu(event, 'part', item.id)} @keydown=${(event: KeyboardEvent) => { if (event.key === 'Enter' && !naming('part', item.id)) { event.preventDefault(); event.stopPropagation(); this.openBrowserRow(item.id, false); } }}>
									<span class="name">${naming('part', item.id) ? nameField('Part name') : item.shared ? `${item.name} · shared` : item.name}</span>
									<span class="when">${partWhen(item.updated)}</span>
								</button>
							`)}
							${!directories.length && !shown.length ? html`<p class="empty">This folder is empty.</p>` : ''}
						</div>
					</div>
					<div class="save-row">
						${saving && !this.inserting ? html`<input aria-label="File name" .value=${this.saveAsName || ''} @input=${(event: Event) => { this.saveAsName = (event.target as HTMLInputElement).value; if (this.libraryMode === 'replace') this.libraryMode = ''; }} @keydown=${(event: KeyboardEvent) => { if (event.key === 'Enter') { event.preventDefault(); this.browserActivate(); } }} />` : ''}
						<button type="button" ?disabled=${actionDisabled} @click=${() => this.browserActivate()}>${actionLabel}</button>
						<button type="button" @click=${() => { this.chooser = false; this.inserting = false; }}>Close</button>
					</div>
				</div>
				<cad-context-menu .open=${!!this.libraryMenu} .x=${this.libraryMenu?.x || 0} .y=${this.libraryMenu?.y || 0} .items=${this.libraryMenuItems()} @pick=${(event: CustomEvent) => this.actLibrary(String(event.detail.id || ''))} @close=${() => { this.libraryMenu = null; }}></cad-context-menu>
			</div>
		`;
	}

	browserFolders(): { id: string; name: string; parent?: string }[] {
		const shelf = String(this.shelf || '');
		const source = this.filePlace === 'account' ? (this.user?.guest ? [] : (this.library || [])) : this.filePlace === 'drive' ? (this.driveFolders || []) : (this.computerFolders || []);
		return source.filter((folder: { parent?: string }) => (folder.parent || '') === shelf);
	}

	browserFiles(): { id: string; name: string; folder?: string; updated?: string; kind?: string; shared?: boolean }[] {
		const shelf = String(this.shelf || '');
		const source = this.filePlace === 'account' ? (this.user?.guest ? [] : (this.documents || [])) : this.filePlace === 'drive' ? (this.driveFiles || []) : (this.computerFiles || []);
		return source.filter((item: { folder?: string }) => (item.folder || '') === shelf);
	}

	browserCrumbs(): { id: string; name: string }[] {
		const shelf = String(this.shelf || '');
		if (this.filePlace === 'drive') {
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
			return [{ id: '', name: this.driveRoot || 'Google Drive' }, ...chain];
		}
		if (this.filePlace === 'account') {
			const chain: { id: string; name: string }[] = [];
			let cursor = shelf;
			const seen = new Set<string>();
			while (cursor && !seen.has(cursor)) {
				seen.add(cursor);
				const folder = (this.library || []).find((item: { id: string; name: string; parent?: string }) => item.id === cursor);
				if (!folder) break;
				chain.unshift({ id: folder.id, name: folder.name });
				cursor = folder.parent || '';
			}
			return [{ id: '', name: 'Cloud account' }, ...chain];
		}
		if (!this.computerAbsolute) {
			const chain = [{ id: '', name: this.computerRoot || 'This computer' }];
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
		this.libraryPick = id;
		this.libraryFolder = directory ? id : '';
		this.libraryMode = '';
	}

	openBrowserRow(id: string, directory: boolean) {
		if (directory) {
			this.browseLibrary(id);
			return;
		}
		if (this.fileIntent === 'save' || this.fileIntent === 'save-as') {
			const file = this.browserFiles().find((item) => item.id === id);
			if (file) this.saveAsName = file.name;
			void this.saveHere();
			return;
		}
		this.openLibrary(id);
	}

	browserActivate() {

		if (this.filePlace === 'drive' && this.working) return;
		const folder = this.browserFolders().find((item) => item.id === this.libraryPick);
		if (folder) {
			this.browseLibrary(folder.id);
			return;
		}
		if (this.fileIntent === 'save' || this.fileIntent === 'save-as') {
			if (this.filePlace === 'computer' && this.computerAccess === 'prompt') {
				void this.allowComputerFolder().then(() => { if (this.computerAccess === 'ready') return this.saveHere(); });
				return;
			}
			if (this.filePlace === 'drive' && this.driveAccess !== 'ready') {
				void this.allowDrive().then(() => { if (this.driveAccess === 'ready') return this.saveHere(); });
				return;
			}
			void this.saveHere();
			return;
		}
		if (this.libraryPick) this.openLibrary(String(this.libraryPick));
	}

	upDirectory() {
		const shelf = String(this.shelf || '');
		if (this.filePlace === 'account') {
			if (!shelf) return;
			const folder = (this.library || []).find((item: { id: string; parent?: string }) => item.id === shelf);
			this.browseLibrary(folder?.parent || '');
			return;
		}
		if (this.filePlace === 'drive') {
			if (!shelf) return;
			this.browseLibrary(driveFolderParent(shelf));
			return;
		}
		if (this.computerAbsolute) {
			if (!shelf || shelf === '/') return;
			this.browseLibrary(diskFolderOf(shelf));
			return;
		}
		if (!shelf) return;
		const bits = shelf.split('/').filter(Boolean);
		bits.pop();
		this.browseLibrary(bits.join('/'));
	}

	toggleLibrary(id: string) {
		const open = new Set<string>(this.libraryOpen || []);
		if (open.has(id)) open.delete(id);
		else open.add(id);
		this.libraryOpen = [...open];
	}

	revealLibrary(id: string) {
		const open = new Set<string>(this.libraryOpen || []);
		const folders = this.placeFolders();
		let cursor = id;
		const seen = new Set<string>();
		while (cursor && !seen.has(cursor)) {
			seen.add(cursor);
			open.add(cursor);
			cursor = folders.find((folder) => folder.id === cursor)?.parent || '';
		}
		this.libraryOpen = [...open];
	}

	/** The folder Open and Save return to. An empty value means the default path. */
	rememberFolder(place: 'computer' | 'account' | 'drive', folder: string) {
		localStorage.setItem(place === 'account' ? 'cad-account-dir' : place === 'drive' ? 'cad-drive-dir' : 'cad-computer-dir', folder);
	}

	browseLibrary(id: string) {
		this.shelf = id;
		this.libraryPick = '';
		this.libraryFolder = '';
		this.libraryMode = '';
		this.libraryMenu = null;
		this.rememberFolder(this.filePlace === 'account' ? 'account' : this.filePlace === 'drive' ? 'drive' : 'computer', id);
		if (this.filePlace === 'drive') void this.refreshDrive().catch((error) => { this.error = (error as Error).message; });
		else if (this.filePlace !== 'account') void this.refreshComputer().catch((error) => { this.error = (error as Error).message; });
	}

	openLibraryMenu(event: MouseEvent, kind: 'part' | 'folder' | 'place', id: string) {
		event.preventDefault();
		event.stopPropagation();
		if (kind === 'part') {
			this.libraryPick = id;
			this.libraryFolder = '';
		} else if (kind === 'folder') {
			this.libraryFolder = id;
			this.libraryPick = '';
		} else {
			this.libraryFolder = '';
			this.libraryPick = '';
		}
		if (kind !== 'place') this.libraryMode = '';
		this.libraryMenu = { x: event.clientX, y: event.clientY, kind, id };
	}

	libraryMenuItems(): ContextItem[] {
		const menu = this.libraryMenu as { kind?: string; id?: string } | null;
		if (!menu) return [];
		if (menu.kind === 'place') return (this.filePlace === 'account' && !cloud()) || (this.filePlace === 'computer' && this.computerAccess !== 'ready') || (this.filePlace === 'drive' && this.driveAccess !== 'ready') ? [] : [{ id: 'new-folder', label: 'New folder' }];
		if (menu.kind === 'folder') return [
			{ id: 'open-folder', label: 'Open' },
			{ id: 'new-folder', label: 'New folder' },
			{ id: 'rename-folder', label: 'Rename' },
			{ id: 'delete-folder', label: 'Delete' },
		];
		const part = (this.filePlace === 'account' && !this.user?.guest ? this.documents : this.filePlace === 'drive' ? this.driveFiles || [] : this.computerFiles || []).find((item: { id: string; folder?: string }) => item.id === menu.id);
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

	actLibrary(id: string) {
		this.libraryMenu = null;
		if (id === 'open' && this.libraryPick) this.openBrowserRow(String(this.libraryPick), false);
		else if (id === 'rename') this.startLibrary('rename');
		else if (id === 'duplicate') void this.duplicateLibrary();
		else if (id === 'delete') this.libraryMode = 'delete';
		else if (id === 'new-folder') this.startLibrary('folder');
		else if (id === 'open-folder') this.browseLibrary(String(this.libraryFolder || ''));
		else if (id === 'rename-folder') this.startLibrary('rename-folder');
		else if (id === 'delete-folder') this.libraryMode = 'delete-folder';
		else if (id === 'copy-account') void this.copyToAccount(String(this.libraryPick || ''));
		else if (id === 'move-account') this.libraryMode = 'move-account';
		else if (id === 'copy-computer') void this.copyToComputer(String(this.libraryPick || ''));
		else if (id === 'move-computer') this.libraryMode = 'move-computer';
		else if (id.startsWith('move:')) void this.moveLibrary(id.slice(5));
	}

	libraryNameKey(event: KeyboardEvent) {
		if (event.key === 'Enter') {
			event.preventDefault();
			event.stopPropagation();
			void this.commitLibrary();
		}
		if (event.key === 'Escape') {
			event.preventDefault();
			event.stopPropagation();
			this.libraryMode = '';
		}
	}

	diskFile(id: string) {
		return (this.computerFiles || []).some((file: { id: string }) => file.id === id);
	}

	driveFile(id: string) {
		return (this.driveFiles || []).some((file: { id: string }) => file.id === id);
	}

	openLibrary(id: string) {
		if (this.fileIntent === 'save' || this.fileIntent === 'save-as') {
			this.libraryPick = id;
			return;
		}
		this.rememberOpened(id);
		if (this.inserting) {
			void this.insertPart(id);
			return;
		}
		if (this.driveFile(id) || this.filePlace === 'drive') {
			this.chooser = false;
			void this.trackFile('Opening…', async () => {
				const created = await this.openDrive(id);
				this.adopt(created);
			}).catch((error) => { this.error = (error as Error).message; });
			return;
		}
		if (this.diskFile(id)) {
			this.chooser = false;
			void this.trackFile('Opening…', async () => {
				const created = await this.openDisk(id);
				this.adopt(created);
			}).catch((error) => { this.error = (error as Error).message; });
			return;
		}
		rememberHome(id, this.filePlace === 'account' && !this.user?.guest ? 'account' : 'computer');
		this.chooser = false;
		void this.openTab(id);
	}

	rememberOpened(id: string) {
		if (this.filePlace === 'account') {
			const part = (this.documents || []).find((item: { id: string; folder?: string }) => item.id === id);
			this.rememberFolder('account', part?.folder || String(this.shelf || ''));
			return;
		}
		if (this.filePlace === 'drive') {
			const part = (this.driveFiles || []).find((item: { id: string; folder?: string }) => item.id === id);
			this.rememberFolder('drive', part?.folder || String(this.shelf || ''));
			return;
		}
		this.rememberFolder('computer', this.diskFile(id) ? diskFolderOf(id) : String(this.shelf || ''));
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
		const started = !this.working;
		if (started) this.markWorking('Loading Google Drive…');
		try {
			const home = ensureDriveHome();
			this.driveRoot = home.name;
			const listed = await scanDrive(String(this.shelf || ''));

			if (!listed) return;
			this.driveAccess = listed.access;
			this.driveFiles = listed.access === 'ready' ? listed.files : [];
			this.driveFolders = listed.access === 'ready' ? listed.folders : [];
		} finally {
			if (started) this.clearWorking();
		}
	}

	async openDrive(fileId: string) {
		const created = await loadDiskPart(JSON.parse(await readDriveText(fileId)));
		const listed = (this.driveFiles || []).find((item: { id: string; folder?: string }) => item.id === fileId);
		rememberHome(created.id, 'drive');
		rememberDriveFile(created.id, fileId, listed?.folder || String(this.shelf || ''));
		return created;
	}

	async chooseDriveFolder() {
		this.error = '';
		this.pickingDrive = true;
		try {
			const access = await beginDriveAccess();
			if (access === 'cancel') return;
			const picked = await pickDriveFolder();
			if (picked === 'cancel') return;
			localStorage.setItem('cad-drive-dir', '');
			if (this.filePlace === 'drive') this.shelf = '';
			await this.refreshDrive();
		} catch (error) {
			this.error = (error as Error).message;
		} finally {
			this.pickingDrive = false;
		}
	}

	async allowDrive() {
		this.error = '';
		try {
			const access = await beginDriveAccess();
			if (access === 'cancel') return;
			await this.refreshDrive();
		} catch (error) {
			this.error = (error as Error).message;
		}
	}

	driveWhere(folder = ''): string {
		const home = this.driveRoot || knownDriveHome()?.name || 'Google Drive';
		const name = folder ? driveFolderName(folder) : '';
		return name ? `${home} / ${name}` : home;
	}

	async chooseComputerFolder() {
		this.error = '';
		this.pickingFolder = true;
		const picked = await chooseComputerDirectory();
		this.pickingFolder = false;
		if (picked === 'cancel') return;
		if (!picked) {
			this.error = computerPickFailure() || 'The folder window did not open.';
			return;
		}
		localStorage.setItem('cad-computer-dir', '');
		if (this.filePlace === 'computer') this.shelf = '';
		await this.refreshComputer();
	}

	async allowComputerFolder() {
		this.error = '';
		const allowed = await requestComputerPermission().catch(() => false);
		if (!allowed) {
			this.error = `Allow Cad to open ${this.computerRoot}.`;
			return;
		}
		await this.refreshComputer();
	}

	async useDocumentsFolder() {
		this.error = '';
		const opened = await useDocumentsDirectory();
		if (!opened) {
			this.error = 'Documents could not be opened.';
			return;
		}
		localStorage.setItem('cad-computer-dir', '');
		if (this.filePlace === 'computer') this.shelf = '';
		await this.refreshComputer();
	}

	startLibrary(mode: string) {
		this.libraryMenu = null;
		if (mode === 'rename') {
			const listed = this.filePlace === 'account' && !this.user?.guest ? this.documents : this.filePlace === 'drive' ? this.driveFiles : this.filePlace === 'all' ? [...(this.computerFiles || []), ...(this.documents || [])] : this.computerFiles;
			const item = (listed || []).find((part: { id: string; name: string }) => part.id === this.libraryPick);
			if (!item) return;
			this.libraryDraft = item.name;
		} else if (mode === 'rename-folder') {
			const folders = this.filePlace === 'account' && !this.user?.guest ? this.library : this.filePlace === 'drive' ? this.driveFolders : this.computerFolders;
			const folder = (folders || []).find((item: { id: string; name: string }) => item.id === (this.libraryFolder || this.shelf));
			if (!folder) return;
			this.libraryFolder = folder.id;
			this.libraryDraft = folder.name;
		} else if (mode === 'folder') {
			this.libraryDraft = 'Folder';
			this.libraryParent = String(this.shelf || '');
		}
		this.libraryMode = mode;
	}

	async commitLibrary() {

		if (this.filePlace === 'drive' && this.working) return;
		const name = String(this.libraryDraft || '').trim();
		const mode = String(this.libraryMode || '');
		try {
			if (mode === 'folder') {
				const parent = String(this.libraryParent || '');
				if (this.filePlace === 'computer') {
					const created = await makeDiskFolder(parent, name || 'Folder');
					await this.refreshComputer();
					this.libraryFolder = created;
					this.revealLibrary(created);
				} else if (this.filePlace === 'drive') {
					await this.trackFile('Creating folder…', async () => {
						const created = await makeDriveFolder(parent, name || 'Folder');
						await this.refreshDrive();
						this.libraryFolder = created;
						this.revealLibrary(created);
					});
				} else {
					const created = await this.fileApi('/library', { method: 'POST', body: { name: name || 'Folder', ...(parent ? { parent } : {}) } });
					await this.refreshOpenPlace();
					this.libraryFolder = created.id;
				}
				this.libraryParent = '';
			} else if (mode === 'rename-folder' && (this.libraryFolder || this.shelf)) {
				const id = String(this.libraryFolder || this.shelf);
				if (this.filePlace === 'computer') {
					const renamed = await renameDiskEntry(id, name || 'Folder', false);
					if (this.shelf === id) this.shelf = renamed;
					this.libraryFolder = renamed;
					await this.refreshComputer();
				} else if (this.filePlace === 'drive') {
					await renameDriveEntry(id, name || 'Folder', false);
					this.libraryFolder = id;
					await this.refreshDrive();
				} else {
					await this.fileApi('/library/' + id, { method: 'PATCH', body: { name: name || 'Folder' } });
					await this.refreshOpenPlace();
				}
			} else if (mode === 'rename' && this.libraryPick) {
				await this.renameLibrary(this.libraryPick, name);
			}
			this.libraryMode = '';
		} catch (error) {
			this.error = (error as Error).message;
		}
	}

	async fileApi(path: string, options: { method?: string; body?: unknown } = {}) {
		const library = path.startsWith('/library');
		const match = /^\/document\/([^/?]+)/.exec(path.split('?')[0]);
		const id = match ? decodeURIComponent(match[1]) : '';
		const account = library ? this.filePlace === 'account' : id ? this.partHome(id) === 'account' : this.filePlace === 'account';
		if (account && !this.user?.guest) return api(path, options);
		return localCall(path, options, 'guest');
	}

	async refreshOpenPlace() {
		if (this.filePlace === 'drive') {
			await this.refreshDrive();
			return;
		}
		if (this.filePlace !== 'computer' && !this.user?.guest) await this.refreshDocuments();
		if (this.filePlace !== 'account') await this.refreshComputer();
	}

	choosePlace(place: 'all' | 'computer' | 'account') {
		const next = place === 'account' ? 'account' : 'computer';
		const grant = next === 'computer' ? this.homeFolderGrant() : null;
		this.filePlace = next;
		this.shelf = localStorage.getItem(next === 'account' ? 'cad-account-dir' : 'cad-computer-dir') || '';
		this.libraryPick = '';
		this.libraryFolder = '';
		this.libraryMode = '';
		this.libraryMenu = null;
		this.error = '';
		if (next === 'account' && !this.user?.guest) void this.refreshDocuments().catch((error) => { this.error = (error as Error).message; });
		if (next === 'computer') void this.refreshComputer().catch((error) => { this.error = (error as Error).message; });
		this.afterGrant(grant);
	}

	afterGrant(grant: Promise<unknown> | null) {
		if (!grant) return;
		void grant.then(() => this.refreshComputer()).catch((error) => { this.error = (error as Error).message; });
	}

	openManager(intent: 'open' | 'save-as', place?: 'computer' | 'account') {
		const home = this.document ? (knownHome(this.document.id) || (this.user?.guest ? 'computer' : 'account')) : 'computer';
		const next = place || (intent === 'open' || home !== 'account' ? 'computer' : 'account');
		this.afterGrant(next === 'computer' ? this.homeFolderGrant() : null);
		return this.showFiles(intent);
	}

	async showDriveFiles(intent: 'open' | 'save' | 'save-as') {
		if (intent !== 'open') this.inserting = false;
		this.fileIntent = intent;
		this.naming = false;
		this.error = '';
		this.libraryMode = '';
		this.libraryMenu = null;
		this.libraryPick = '';
		this.libraryFolder = '';
		this.filePlace = 'drive';
		this.shelf = localStorage.getItem('cad-drive-dir') || '';
		if ((intent === 'save' || intent === 'save-as') && this.document) this.saveAsName = intent === 'save-as' ? `${this.document.name} copy` : this.document.name;
		this.chooser = true;
		try {
			const access = await beginDriveAccess();
			if (access === 'cancel') {
				this.chooser = false;
				return;
			}
			ensureDriveHome();
			await this.refreshDrive();
		} catch (error) {
			this.error = (error as Error).message;
		}
	}

	async pickDriveOpen() {
		try {
			const access = await beginDriveAccess();
			if (access === 'cancel') return;
			const picked = await pickDriveFile();
			if (picked === 'cancel') return;
			this.chooser = false;
			await this.trackFile('Opening…', async () => {
				const created = await this.openDrive(picked.id);
				this.adopt(created);
			});
		} catch (error) {
			this.error = (error as Error).message;
		}
	}

	async showFiles(intent: 'open' | 'save' | 'save-as') {
		if (intent !== 'open') this.inserting = false;
		this.fileIntent = intent;
		this.naming = false;
		this.error = '';
		this.libraryMode = '';
		this.libraryMenu = null;
		this.libraryPick = '';
		this.libraryFolder = '';
		this.filePlace = 'account';
		const remembered = localStorage.getItem('cad-account-dir');
		this.shelf = remembered || '';
		if ((intent === 'save' || intent === 'save-as') && this.document) this.saveAsName = intent === 'save-as' ? `${this.document.name} copy` : this.document.name;
		this.chooser = true;
		try {
			await this.refreshComputer();
			if (!this.user?.guest) await this.refreshDocuments();
		} catch (error) {
			this.error = (error as Error).message;
		}
	}

	async renameLibrary(id: string, name: string) {
		if (!name) return;
		if (this.diskFile(id)) {
			const renamed = await renameDiskEntry(id, name, true);
			this.libraryPick = renamed;
			const linked = documentForDiskPath(renamed);
			if (linked) this.renameFile(name, linked, { disk: false });
			await this.refreshComputer();
			return;
		}
		if (this.driveFile(id) || this.filePlace === 'drive') {
			await renameDriveEntry(id, name, true);
			const linked = documentForDriveFile(id);
			if (linked) this.renameFile(name, linked, { disk: false });
			await this.refreshDrive();
			return;
		}
		this.renameFile(name, id, { disk: false });
		if (this.document?.id !== id && knownHome(id) === 'account') {
			const current = await this.fileApi('/document/' + id + '?mesh=0');
			await this.fileApi('/document/' + id, { method: 'PATCH', body: { version: current.version, op: { type: 'title', name } } });
		}
		await this.refreshOpenPlace();
	}

	async duplicateLibrary() {
		const id = String(this.libraryPick || '');
		const listed = this.filePlace === 'account' && !this.user?.guest ? this.documents : this.filePlace === 'drive' ? this.driveFiles : this.filePlace === 'all' ? [...(this.computerFiles || []), ...(this.documents || [])] : this.computerFiles;
		const item = (listed || []).find((part: { id: string; name: string; folder?: string }) => part.id === id);
		if (!item) return;
		try {
			if (this.driveFile(id) || this.filePlace === 'drive') {
				const parsed = JSON.parse(await readDriveText(id)) as { name?: string; document?: { id?: string; name?: string } };
				const copyName = `${item.name} copy`;
				if (parsed.document) {
					parsed.document.id = crypto.randomUUID();
					parsed.document.name = copyName;
				}
				parsed.name = copyName;
				const file = await writeDriveText(item.folder || '', copyName, JSON.stringify(parsed, null, 2));
				await this.refreshDrive();
				this.libraryPick = file;
				this.status = `Duplicated ${copyName}`;
				return;
			}
			if (this.diskFile(id)) {
				const parsed = JSON.parse(await readDiskText(id)) as { name?: string; document?: { id?: string; name?: string } };
				const copyName = `${item.name} copy`;
				if (parsed.document) {
					parsed.document.id = crypto.randomUUID();
					parsed.document.name = copyName;
				}
				parsed.name = copyName;
				const path = await writeDiskText(item.folder || '', copyName, JSON.stringify(parsed, null, 2));
				await this.refreshComputer();
				this.libraryPick = path;
				this.status = `Duplicated ${copyName}`;
				return;
			}
			const created = await this.fileApi('/document/' + id + '/copy', { method: 'POST', body: { name: `${item.name} copy` } });
			rememberHome(created.id, this.partHome(id));
			await this.refreshOpenPlace();
			this.libraryPick = created.id;
			this.status = `Duplicated ${created.name}`;
		} catch (error) {
			this.error = (error as Error).message;
		}
	}

	async closeLinked(ids: string[]) {
		for (const partId of ids) {
			forgetHome(partId);
			await removePart('guest', partId);
			if ((this.tabs || []).some((tab: { id: string }) => tab.id === partId)) await this.closeTab(partId, true);
		}
	}

	async deleteLibrary() {
		const id = String(this.libraryPick || '');
		if (!id) return;
		if (this.libraryMode !== 'delete') {
			this.libraryMode = 'delete';
			return;
		}
		try {
			if (this.diskFile(id)) {
				await removeDisk(id);
				await this.closeLinked(forgetDiskPath(id));
				this.libraryMode = '';
				this.libraryPick = '';
				await this.refreshComputer();
				this.status = 'Deleted the part from this computer';
				return;
			}
			if (this.driveFile(id) || this.filePlace === 'drive') {
				await removeDrive(id);
				const linked = documentForDriveFile(id);
				if (linked) {
					forgetDriveFile(linked);
					await this.closeLinked([linked]);
				}
				this.libraryMode = '';
				this.libraryPick = '';
				await this.refreshDrive();
				this.status = 'Deleted the part from Google Drive';
				return;
			}
			const computer = this.partHome(id) !== 'account' || !!this.user?.guest;
			await this.fileApi('/document/' + id, { method: 'DELETE' });
			forgetHome(id);
			this.libraryMode = '';
			this.libraryPick = '';
			if ((this.tabs || []).some((tab: { id: string }) => tab.id === id)) await this.closeTab(id, true);
			await this.refreshOpenPlace();
			this.status = computer ? 'Deleted the part from this computer' : 'Deleted the part from your account';
		} catch (error) {
			this.error = (error as Error).message;
		}
	}

	async deleteShelf() {
		const id = String(this.libraryFolder || this.shelf || '');
		if (!id || this.libraryMode !== 'delete-folder') return;
		try {
			const parent = this.placeFolders().find((folder) => folder.id === id)?.parent || '';
			if (this.filePlace === 'computer') {
				await this.closeLinked(await removeDiskFolder(id));
				if (this.shelf === id || String(this.shelf || '').startsWith(`${id}/`)) this.shelf = parent;
			} else if (this.filePlace === 'drive') {
				await this.closeLinked(await removeDriveFolder(id));
				if (this.shelf === id) this.shelf = parent;
			} else {
				await this.fileApi('/library/' + id, { method: 'DELETE' });
				if (this.shelf === id) this.shelf = parent;
			}
			this.libraryFolder = '';
			this.libraryMode = '';
			await this.refreshOpenPlace();
		} catch (error) {
			this.error = (error as Error).message;
		}
	}

	async moveLibrary(folder: string) {
		const id = String(this.libraryPick || '');
		if (!id || !folder) return;
		try {
			if (this.diskFile(id)) {
				const moved = await moveDiskEntry(id, folder === 'none' ? '' : folder);
				this.libraryPick = moved;
				await this.refreshComputer();
				return;
			}
			if (this.driveFile(id) || this.filePlace === 'drive') {
				await moveDriveEntry(id, folder === 'none' ? '' : folder);
				const linked = documentForDriveFile(id);
				if (linked) rememberDriveFile(linked, id, folder === 'none' ? '' : folder);
				await this.refreshDrive();
				return;
			}
			await this.fileApi('/document/' + id + '/folder', { method: 'POST', body: { folder: folder === 'none' ? '' : folder } });
			await this.refreshOpenPlace();
		} catch (error) {
			this.error = (error as Error).message;
		}
	}

	/**
	 * Tab label, document title, and computer file basename stay one name.
	 * `disk: false` skips rewriting the .cad.json when the caller already renamed it.
	 */
	renameFile(name: string, id?: string, options: { disk?: boolean } = {}) {
		const label = name.trim().slice(0, 120);
		const targetId = id || this.document?.id || '';
		if (!label || !targetId) return;
		const active = this.document?.id === targetId ? this.document as CadDocument : null;
		if (active && label === active.name) {
			this.tabs = (this.tabs || []).map((tab: { id: string; name: string }) => tab.id === targetId ? { id: targetId, name: label } : tab);
			this.storeTabs();
			return;
		}
		if (active) this.document = { ...active, name: label };
		this.tabs = (this.tabs || []).map((tab: { id: string; name: string }) => tab.id === targetId ? { id: targetId, name: label } : tab);
		this.documents = (this.documents || []).map((item: { id: string; name: string }) => item.id === targetId ? { ...item, name: label } : item);
		this.recent = rememberRecent(targetId, label);
		this.storeTabs();
		if (active) void this.sendArrange({ type: 'title', name: label });
		else if (knownHome(targetId) !== 'account') {
			void localCall('/document/' + targetId, {}, 'guest').then((part: CadDocument) => (
				localCall('/document/' + targetId, { method: 'PATCH', body: { version: part.version, op: { type: 'title', name: label } } }, 'guest')
			)).catch(() => undefined);
		}
		if (options.disk === false) return;
		if (knownHome(targetId) === 'drive' || driveFileFor(targetId)) void this.persistDriveName(targetId, label);
		else if (knownHome(targetId) === 'computer' || diskPathFor(targetId)) void this.persistDiskName(targetId, label);
	}

	/** Rename and rewrite the linked .cad.json so the file matches the part title. */
	async persistDiskName(id: string, name: string) {
		try {
			let path = diskPathFor(id);
			const text = await this.localPartText(id, name);
			if (await writeKnownFile(id, text)) {
				const handlePath = diskPathFor(id);
				if (handlePath && handlePath.split('/').pop() !== cadFileName(name) && this.computerAccess === 'ready') {
					try {
						path = await renameDiskEntry(handlePath, name, true);
						rememberDiskPath(id, path);
					} catch {
						/* The handle write already stored the new title inside the file. */
					}
				}
				return;
			}
			if (!path || this.computerAccess !== 'ready') return;
			if (path.split('/').pop() !== cadFileName(name)) path = await renameDiskEntry(path, name, true);
			path = await writeDiskText(diskFolderOf(path), name, text);
			rememberDiskPath(id, path);
			void this.refreshComputer().catch(() => undefined);
		} catch (error) {
			this.error = (error as Error).message;
		}
	}

	async persistDriveName(id: string, name: string) {
		try {
			const file = driveFileFor(id);
			if (!file) return;
			const text = await this.localPartText(id, name);
			await writeDriveText(driveFolderFor(id), name, text, file);
			await renameDriveEntry(file, name, true);
			void this.refreshDrive().catch(() => undefined);
		} catch (error) {
			this.error = (error as Error).message;
		}
	}

	homeFolderGrant(): Promise<unknown> | null {
		if (this.computerAccess !== 'prompt') return null;
		return requestCachedPermission();
	}

	/** Save writes back to where the part already lives. A cloud part needs a signed-in account. */
	async saveFile() {
		if (!this.document) return;
		return this.trackFile('Saving…', () => this.saveFileNow());
	}

	async saveFileNow() {
		if (!this.document) return;
		const id = this.document.id;
		const home = knownHome(id) === 'account' ? 'account' : knownHome(id) === 'drive' ? 'drive' : 'computer';
		if (home === 'account' && this.user?.guest) {
			this.error = 'Sign in to save this part.';
			return;
		}
		const pendingDrive = home === 'drive' ? beginDriveAccess() : null;
		const pending = home === 'computer' ? beginDiskSave(id, cadFileName(this.document.name), false) : null;
		await this.flushWork();
		if (this.document?.id !== id) {
			await abortHeldWrite(id);
			return;
		}
		try {
			if (home === 'account') {
				await this.keepAccount(this.document.name);
				this.noteSaved(id);
				return;
			}
			if (home === 'drive') {
				const access = await pendingDrive;
				if (access === 'cancel') return;
				await this.keepDrive(this.document.name, driveFolderFor(id));
				if (this.isAssembly() && this.document?.id === id) {
					for (const instance of this.document.instances || []) await this.persistPartDisk(instance.source);
				}
				this.noteSaved(id);
				return;
			}
			const name = this.document.name;
			const text = await this.localPartText(id, name);
			const choice = await pending;
			const result = await finishDiskSave(id, cadFileName(name), text, choice);
			if (result === 'cancel') return;
			const savedAs = choice && typeof choice === 'object' && 'name' in choice
				? String((choice as FileSystemFileHandle).name || '').replace(/\.cad\.json$/i, '')
				: '';
			if (savedAs && savedAs !== name) this.renameFile(savedAs, id, { disk: false });
			else if (diskPathFor(id) && diskPathFor(id)!.split('/').pop() !== cadFileName(this.document?.name || name)) {
				await this.persistDiskName(id, this.document?.name || name);
			}
			if (this.isAssembly() && this.document?.id === id) {
				for (const instance of this.document.instances || []) await this.persistPartDisk(instance.source);
			}
			rememberHome(id, 'computer');
			this.noteSaved(id);
			this.status = result === 'download' ? `Downloaded ${cadFileName(this.document?.name || name)}.` : `Saved ${cadFileName(this.document?.name || name)}.`;
		} catch (error) {
			await abortHeldWrite(id);
			this.error = (error as Error).message;
		}
	}

	async flushWork() {
		if (this.parameterTimer) {
			clearTimeout(this.parameterTimer);
			this.parameterTimer = 0;
		}
		if (this.placementTimer) {
			clearTimeout(this.placementTimer);
			this.placementTimer = 0;
		}
		if (this.pendingParameters) await this.flushParameters();
		if (this.pendingPlacement) await this.flushPlacement();
		if (this.pendingOffset) await this.flushOffset();
		if (this.poseTimer) {
			clearTimeout(this.poseTimer);
			this.poseTimer = 0;
		}
		if (this.pendingPose) await this.flushPose();
	}

	/** Parts rebuild triangles on open. Assemblies only show copied meshes, so those stay in the file. */
	keepsFileMeshes(id: string): boolean {
		return this.tabKind(id) === 'assembly' || (!!this.document && this.document.id === id && this.isAssembly());
	}

	async fileDocument(id: string): Promise<CadDocument> {
		const shell = !this.keepsFileMeshes(id);
		const path = shell ? '/document/' + id + '?mesh=0' : '/document/' + id;
		if (knownHome(id) === 'account') return await api(path) as CadDocument;
		return await localCall(path, {}, 'guest') as CadDocument;
	}

	async localPartText(id: string, name: string): Promise<string> {
		const part = await this.fileDocument(id);
		return JSON.stringify({ cad: 1, name, document: { ...part, name } }, null, 2);
	}

	beginOpen() {
		this.inserting = false;
		this.importInsert = false;
		this.chooser = false;
		if (this.user?.guest) {
			void this.pickComputer();
			return;
		}
		this.fileAsk = 'open';
	}

	beginSaveAs() {
		if (!this.document) return;
		this.inserting = false;
		this.importInsert = false;
		if (this.user?.guest) {
			void this.saveAsLocal();
			return;
		}
		this.fileAsk = 'save-as';
	}

	chooseFileSource(source: 'local' | 'cloud' | 'drive') {
		const ask = String(this.fileAsk || '');
		this.fileAsk = '';
		if (source === 'cloud') {
			if (!apiConfigured()) return;
			this.inserting = ask === 'insert';
			void this.showFiles(ask === 'save-as' ? 'save-as' : 'open');
			return;
		}
		if (source === 'drive') {
			if (!driveConfigured()) return;
			this.inserting = ask === 'insert';
			this.importInsert = ask === 'insert';
			void this.showDriveFiles(ask === 'save-as' ? 'save-as' : 'open');
			return;
		}
		if (ask === 'save-as') {
			void this.saveAsLocal();
			return;
		}
		this.inserting = ask === 'insert';
		this.importInsert = ask === 'insert';
		void this.pickComputer();
	}

	/** Save As always asks for a file. A cloud part becomes a new file on this computer. */
	async saveAsLocal() {
		if (!this.document) return;
		const sourceId = this.document.id;
		const name = this.document.name;
		const home = knownHome(sourceId) === 'account' ? 'account' : 'computer';
		const label = home === 'account' ? `${name} copy` : name;
		const suggested = cadFileName(label);
		const pending = beginDiskSave(home === 'computer' ? sourceId : '', suggested, true);
		await this.flushWork();
		if (!this.document || this.document.id !== sourceId) return;
		const choice = await pending;
		if (choice === 'cancel') return;
		try {
			if (home === 'account') {
				const source = await this.fileDocument(sourceId);
				const created = await localCall('/documents', { method: 'POST', body: { name: label, file: { cad: 1, name: label, document: { ...source, name: label } } } }, 'guest');
				const text = this.keepsFileMeshes(sourceId)
					? JSON.stringify({ cad: 1, name: label, document: { ...created, name: label } }, null, 2)
					: await this.localPartText(created.id, label);
				const result = await finishDiskSave(created.id, suggested, text, choice === 'same' ? 'download' : choice);
				rememberHome(created.id, 'computer');
				this.adopt(created);
				this.noteSaved(created.id);
				this.status = result === 'download' ? `Downloaded ${suggested}.` : `Saved ${suggested}.`;
				return;
			}
			const text = await this.localPartText(sourceId, name);
			const result = await finishDiskSave(sourceId, suggested, text, choice);
			if (result === 'cancel') return;
			const savedAs = choice && typeof choice === 'object' && 'name' in choice
				? String((choice as FileSystemFileHandle).name || '').replace(/\.cad\.json$/i, '')
				: label;
			if (savedAs && savedAs !== (this.document?.name || name)) this.renameFile(savedAs, sourceId, { disk: false });
			rememberHome(sourceId, 'computer');
			this.noteSaved(sourceId);
			this.status = result === 'download' ? `Downloaded ${cadFileName(savedAs || name)}.` : `Saved ${cadFileName(savedAs || name)}.`;
		} catch (error) {
			await abortHeldWrite(sourceId);
			this.error = (error as Error).message;
		}
	}

	async saveHere(replace = false) {
		if (!this.document) return;
		const name = (this.saveAsName || this.document.name || 'Part').trim().slice(0, 120);
		if (!name) return;
		try {
			const copy = this.fileIntent === 'save-as';
			const id = this.document.id;
			const home = this.partHome(id);
			const folder = this.filePlace === 'account' || this.filePlace === 'drive' ? String(this.shelf || '') : String(this.shelf || (this.computerAbsolute ? '/' : ''));
			if (this.filePlace === 'account') {
				if (this.user?.guest || !cloud()) {
					this.error = 'Sign in to save a part to your account.';
					return;
				}
				if (copy || home !== 'account') await this.saveCopyToAccount(name);
				else await this.keepAccount(name, folder);
			} else if (this.filePlace === 'drive') {
				ensureDriveHome();
				if (this.driveAccess !== 'ready') {
					this.error = 'Sign in to Google Drive first.';
					return;
				}
				const own = !copy && home === 'drive' && (this.driveFiles || []).some((file: { id: string; name: string }) => file.id === driveFileFor(id) && file.name === name);
				if (!replace && !own && (this.driveFiles || []).some((file: { name: string }) => file.name === name)) {
					this.saveAsName = name;
					this.libraryMode = 'replace';
					return;
				}
				await this.trackFile('Saving to Google Drive…', async () => {
					if (copy || home !== 'drive') await this.saveCopyToDrive(name);
					else await this.keepDrive(name, folder);
				});
			} else if (this.computerAccess !== 'ready') {
				this.error = this.computerAccess === 'prompt' ? `Allow Cad to open ${this.computerRoot}.` : 'This computer\'s folders are available when Cad is open on that computer.';
				return;
			} else {
				const target = diskChild(folder, cadFileName(name));
				const own = !copy && home === 'computer' && diskPathFor(id) === target;
				if (!replace && !own && (this.computerFiles || []).some((file: { id: string }) => file.id === target)) {
					this.saveAsName = name;
					this.libraryMode = 'replace';
					return;
				}
				if (copy || home !== 'computer') await this.saveCopyToComputer(name);
				else await this.keepComputer(name, folder);
			}
			if (!copy) this.noteSaved(id);
			this.rememberFolder(this.filePlace === 'account' ? 'account' : this.filePlace === 'drive' ? 'drive' : 'computer', folder);
			this.chooser = false;
		} catch (error) {
			this.error = (error as Error).message;
		}
	}

	computerWhere(folder = ''): string {
		if (folder.startsWith('/')) return folder;
		if (folder) return `${this.computerRoot || 'This computer'} / ${folder}`;
		return this.computerRoot || 'This computer';
	}

	async keepComputer(name: string, folder: string) {
		if (!this.document) return;
		if (this.computerAccess !== 'ready') throw new Error(this.computerAccess === 'prompt' ? `Allow Cad to open ${this.computerRoot}.` : 'This computer\'s folders are available when Cad is open on that computer.');
		const id = this.document.id;
		if (name !== this.document.name) this.renameFile(name, id, { disk: false });
		const part = await this.fileDocument(id);
		const text = JSON.stringify({ cad: 1, name, document: { ...part, name } }, null, 2);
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
		await this.refreshComputer();
		this.status = `Saved ${name}.cad.json in ${this.computerWhere(parent)}.`;
	}

	async keepDrive(name: string, folder: string) {
		if (!this.document) return;
		const id = this.document.id;
		if (name !== this.document.name) this.renameFile(name, id, { disk: false });
		const part = await this.fileDocument(id);
		const text = JSON.stringify({ cad: 1, name, document: { ...part, name } }, null, 2);
		const file = await writeDriveText(folder, name, text, driveFileFor(id));
		rememberDriveFile(id, file, folder);
		rememberHome(id, 'drive');
		await this.refreshDrive();
		this.status = `Saved ${name}.cad.json in ${this.driveWhere(folder)}.`;
	}

	async keepAccount(name: string, folder?: string) {
		if (!this.document) return;
		const id = this.document.id;
		if (name !== this.document.name) this.renameFile(name, id, { disk: false });
		await this.enqueueEdit(() => this.drainQueue(), true);
		const listed = (this.documents || []).find((item: { id: string; folder?: string }) => item.id === id);
		if (folder !== undefined && listed && (listed.folder || '') !== folder) {
			await this.fileApi('/document/' + id + '/folder', { method: 'POST', body: { folder } });
			await this.refreshDocuments();
		}
		if (!this.document) return;
		this.status = this.offline ? `Saved ${this.document.name} on this computer. It will sync when you are back online.` : `Saved ${this.document.name} to your account.`;
	}

	async saveCopyToComputer(name: string) {
		if (!this.document) return;
		if (this.computerAccess !== 'ready') throw new Error(this.computerAccess === 'prompt' ? `Allow Cad to open ${this.computerRoot}.` : 'This computer\'s folders are available when Cad is open on that computer.');
		const id = this.document.id;
		const source = await this.fileDocument(id);
		const created = await localCall('/documents', { method: 'POST', body: { name, file: { cad: 1, name, document: { ...source, name } } } }, 'guest');
		const folder = String(this.shelf || '');
		const text = this.keepsFileMeshes(id)
			? JSON.stringify({ cad: 1, name, document: { ...created, name } }, null, 2)
			: await this.localPartText(created.id, name);
		const path = await writeDiskText(folder, name, text);
		rememberDiskPath(created.id, path);
		rememberHome(created.id, 'computer');
		await this.refreshComputer();
		this.adopt(created);
		this.status = `Saved ${name}.cad.json in ${this.computerWhere(folder)}.`;
	}

	async saveCopyToDrive(name: string) {
		if (!this.document) return;
		const id = this.document.id;
		const source = await this.fileDocument(id);
		const created = await localCall('/documents', { method: 'POST', body: { name, file: { cad: 1, name, document: { ...source, name } } } }, 'guest');
		const folder = String(this.shelf || '');
		const text = this.keepsFileMeshes(id)
			? JSON.stringify({ cad: 1, name, document: { ...created, name } }, null, 2)
			: await this.localPartText(created.id, name);
		const file = await writeDriveText(folder, name, text);
		rememberDriveFile(created.id, file, folder);
		rememberHome(created.id, 'drive');
		await this.refreshDrive();
		this.adopt(created);
		this.status = `Saved ${name}.cad.json in ${this.driveWhere(folder)}.`;
	}

	async saveCopyToAccount(name: string) {
		if (!this.document) return;
		const id = this.document.id;
		const home = knownHome(id) || (this.user?.guest ? 'computer' : 'account');
		const source = await this.fileDocument(id);
		const created = home === 'computer'
			? await apiNetwork('/documents', { method: 'POST', body: { name, file: { cad: 1, name, document: { ...source, name } } } })
			: await api('/document/' + id + '/copy', { method: 'POST', body: { name } });
		if (home === 'computer') await noteNetwork('/documents', 'POST', created);
		rememberHome(created.id, 'account');
		if (this.shelf) await api('/document/' + created.id + '/folder', { method: 'POST', body: { folder: this.shelf } });
		await this.refreshDocuments();
		this.adopt(created);
		this.status = `Saved ${created.name} to your account.`;
	}

	async copyToAccount(id: string) {
		if (!cloud()) {
			this.error = 'Sign in and stay online to put a part on your account.';
			return null;
		}
		try {
			const document = this.diskFile(id) ? await this.diskDocument(id) : await this.fileDocument(id);
			const created = await apiNetwork('/documents', { method: 'POST', body: { name: document.name, file: { cad: 1, name: document.name, document } } });
			await noteNetwork('/documents', 'POST', created);
			rememberHome(created.id, 'account');
			if (this.shelf && this.filePlace === 'account') await api('/document/' + created.id + '/folder', { method: 'POST', body: { folder: this.shelf } });
			await this.refreshDocuments();
			this.status = `Copied ${created.name} to your account.`;
			return created;
		} catch (error) {
			this.error = (error as Error).message;
			return null;
		}
	}

	async diskDocument(path: string) {
		const linked = documentForDiskPath(path);
		if (linked && this.document?.id === linked) return this.fileDocument(linked);
		const parsed = JSON.parse(await readDiskText(path)) as { name?: string; document?: { name?: string; kind?: string } };
		const document = parsed.document || parsed;
		if (!document.name) document.name = path.split('/').pop()?.replace(/\.cad\.json$/i, '') || 'Part';
		return document;
	}

	async copyToComputer(id: string) {
		try {
			if (this.computerAccess !== 'ready') throw new Error(this.computerAccess === 'prompt' ? `Allow Cad to open ${this.computerRoot}.` : 'This computer\'s folders are available when Cad is open on that computer.');
			rememberHome(id, 'account');
			const document = await this.fileDocument(id);
			const created = await localCall('/documents', { method: 'POST', body: { name: document.name, file: { cad: 1, name: document.name, document } } }, 'guest');
			const folder = this.filePlace === 'computer' ? String(this.shelf || '') : '';
			const text = this.keepsFileMeshes(id)
				? JSON.stringify({ cad: 1, name: created.name, document: created }, null, 2)
				: await this.localPartText(created.id, created.name);
			const path = await writeDiskText(folder, created.name, text);
			rememberDiskPath(created.id, path);
			rememberHome(created.id, 'computer');
			await this.refreshComputer();
			this.libraryPick = path;
			this.filePlace = 'computer';
			this.status = `${created.name}.cad.json is in ${this.computerWhere(folder)}.`;
			return created;
		} catch (error) {
			this.error = (error as Error).message;
			return null;
		}
	}

	async moveToAccount(id: string) {
		const created = await this.copyToAccount(id);
		if (!created) return;
		const path = this.diskFile(id) ? id : diskPathFor(id);
		if (path) await removeDisk(path);
		await this.closeLinked(path ? forgetDiskPath(path) : [id]);
		this.adopt(created);
		this.libraryMode = '';
		this.libraryPick = created.id;
		this.filePlace = 'account';
		await this.refreshComputer();
		await this.refreshDocuments();
		this.status = `Moved ${created.name} to your account.`;
	}

	async moveToComputer(id: string) {
		const created = await this.copyToComputer(id);
		if (!created) return;
		try {
			await api('/document/' + id, { method: 'DELETE' });
		} catch (error) {
			this.error = (error as Error).message;
			return;
		}
		forgetHome(id);
		if ((this.tabs || []).some((tab: { id: string }) => tab.id === id)) await this.closeTab(id, true);
		this.adopt(created);
		this.libraryMode = '';
		this.libraryPick = diskPathFor(created.id) || created.id;
		this.filePlace = 'computer';
		await this.refreshDocuments();
		this.status = `Moved ${created.name} to this computer.`;
	}

	async pickComputer() {
		const insert = !!this.importInsert;
		const picked = await pickCadFile();
		if (picked === 'cancel') {
			this.inserting = false;
			this.importInsert = false;
			return;
		}
		if (picked) {
			this.importInsert = false;
			await this.readComputerFile(picked.file, picked.handle, insert);
			return;
		}
		const input = this.shadowRoot?.querySelector('input.computer') as HTMLInputElement | null;
		input?.click();
	}

	async loadComputer(event: Event) {
		const insert = !!this.importInsert;
		this.importInsert = false;
		const input = event.target as HTMLInputElement;
		const file = input.files?.[0];
		input.value = '';
		if (!file) return;
		await this.readComputerFile(file, undefined, insert);
	}

	async readComputerFile(file: File, handle?: FileSystemFileHandle, insert = false) {
		return this.trackFile('Opening…', () => this.readComputerFileNow(file, handle, insert));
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
				await this.openedLocal(created, insert);
			} catch (error) {
				this.error = (error as Error).message;
			}
			return;
		}
		try {
			const text = await file.text();

			if (!text.trim()) throw new Error('That file is empty.');

			const parsed = cadFileJson(text);
			const name = typeof parsed?.name === 'string' ? parsed.name : parsed?.document?.name;
			const created = await localCall('/documents', { method: 'POST', body: { name, file: parsed } }, 'guest');
			rememberHome(created.id, 'computer');
			if (handle) {
				const { rememberHandle } = await import('@/service/desk');
				await rememberHandle(created.id, handle);
			}
			await this.openedLocal(created, insert);
		} catch (error) {
			this.error = (error as Error).message;
		}
	}

	async openedLocal(created: CadDocument, insert: boolean) {
		this.chooser = false;
		this.inserting = false;
		if (insert && this.isAssembly()) {
			this.filePlace = 'computer';
			await this.insertPart(created.id);
			return;
		}
		this.adopt(created);
		this.recent = rememberRecent(created.id, created.name);
		this.status = `Opened ${created.name} from this computer`;
	}

	queueParameter(name: string, number: number) {
		if (!this.document || !Number.isFinite(number)) return;
		number = roundMeasure(number);
		if (this.insidePart(String(this.selected || '')) || this.insidePart(name.split('.')[0])) {
			this.status = this.partTabNote();
			return;
		}
		this.pendingPartId = '';
		this.pendingParameters = { ...(this.pendingParameters || {}), [name]: number };
		const parameters = { ...this.document.parameters, [name]: number };
		const features = this.document.features.map((feature: Feature) => (feature.items && name.startsWith(`${feature.id}.`) ? layoutSketch(feature, parameters) : feature));
		const table = this.document.configurations;
		const configurations = table?.rows.length
			? { ...table, rows: table.rows.map((row) => row.id === table.active ? { ...row, values: { ...row.values, [name]: number } } : row) }
			: table;
		this.document = { ...this.document, parameters, features, configurations };
		this.touchPart();
		const axisWord = name.endsWith('.axis') ? (number === 0 ? 'X' : number === 1 ? 'Y' : number === 2 ? 'Z' : '') : '';
		this.status = axisWord ? `${this.parameterLabel(name)} is ${axisWord}. ${this.kernelNote()}` : `${this.parameterLabel(name)} is ${number}. ${this.kernelNote()}`;
		this.scheduleGhosts();
		clearTimeout(this.parameterTimer);
		this.parameterTimer = setTimeout(() => { this.flushParameters(); }, 180);
	}

	parameterLabel(name: string): string {
		const edgeOwner = this.document?.features.find((item: Feature) => item.edges?.some((edge) => edge.amount === name));
		const edgeIndex = edgeOwner?.edges?.findIndex((edge) => edge.amount === name) ?? -1;
		if (edgeOwner && edgeIndex >= 0) return `${edgeOwner.name || edgeOwner.id} edge ${edgeIndex + 1}`;
		const owned = /^([^.]+)\.([^.]+)$/.exec(name);
		const feature = owned ? this.document?.features.find((item: Feature) => item.id === owned[1]) : undefined;
		const body = owned ? this.document?.bodies?.find((item) => item.id === owned[1]) : undefined;
		if (owned && (owned[2] === 'px' || owned[2] === 'py' || owned[2] === 'pz')) {
			const who = feature?.name || body?.name || owned[1];
			return `${who} P${owned[2].slice(1)}`;
		}
		if (owned && feature?.type === 'cone' && owned[2] === 'radius') return `${feature.name || feature.id} radius 1`;
		if (owned && feature?.type === 'cone' && owned[2] === 'inner') return `${feature.name || feature.id} radius 2`;
		if (owned && feature) return `${feature.name || feature.id} ${owned[2]}`;
		const match = /^([^.]+)\.([^.]+)\.([^.]+)$/.exec(name);
		const found = match ? findItem(this.document, itemRef(match[1], match[2])) : null;
		if (!match || !found) return name;
		const label = itemFields(found.item.kind, found.item.count).find(([field]) => field === match[3])?.[1] || match[3];
		return `${itemName(found.item)} ${label.toLowerCase()}`;
	}

	async flushParameters() {
		return this.enqueueEdit(() => this.sendParameters());
	}

	async sendParameters() {
		if (!this.pendingParameters || !this.document) return;
		await this.drainQueue();
		if (!this.document || !this.pendingParameters) return;
		const pending = this.pendingParameters;
		const partId = String(this.pendingPartId || '');
		this.pendingParameters = null;
		this.pendingPartId = '';
		if (partId && this.isAssembly()) {
			this.status = this.partTabNote();
			return;
		}
		this.document = { ...this.document, parameters: { ...this.document.parameters, ...pending } };
		const id = this.document.id;
		const version = this.document.version ?? 1;
		const stamp = ++this.meshStamp;
		const paints = bodiesForParameters(this.document, Object.keys(pending)).map((bodyId) => this.paintBody(id, bodyId, stamp));
		this.parameterFlight = true;
		try {
			const document = await api('/document/' + id, { method: 'PATCH', body: { version, parameters: pending } });
			this.parameterFlight = false;
			this.takeServer(id, document);
			if (this.pendingParameters) await this.sendParameters();
		} catch (error) {
			this.parameterFlight = false;
			this.pendingParameters = null;
			if (await this.conflicted(error)) return;
			if (this.unreachable(error)) {
				await Promise.all(paints);
				let next = version;
				for (const [name, value] of Object.entries(pending)) {
					await enqueueOp(id, next, { type: 'set', name, value });
					next += 1;
				}
				if (this.document?.id === id) this.document = { ...this.document, version: next };
				this.status = 'Kept on this computer. It will sync when the server is back.';
				this.scheduleSync();
				return;
			}
			this.error = (error as Error).message;
		}
	}

	changeParameters(names: string[], value: string, label = '') {
		const number = Number(value);
		if (!Number.isFinite(number) || !names?.length) return;
		for (const name of names) this.queueParameter(name, number);
		if (names.length > 1) this.status = `${label || 'Size'} is ${roundMeasure(number)} on ${names.length} edges. ${this.kernelNote()}`;
	}

	/** Sets one shared value on every selected part. */
	applyShared(names: string[], value: string, label = '', count = 0) {
		const unique = [...new Set((names || []).filter((name) => typeof name === 'string' && name))];
		if (!unique.length) return;
		const letters = unique.some((name) => name.startsWith('letters:'));
		if (!letters && !Number.isFinite(Number(value))) return;
		for (const name of unique) void this.changeParameter(name, value);
		const total = count > 1 ? count : unique.length;
		if (total < 2) return;
		const shown = value.trim();
		this.status = shown
			? `${label || 'Value'} is ${shown} on ${total} parts. ${this.kernelNote()}`
			: `${label || 'Value'} is cleared on ${total} parts. ${this.kernelNote()}`;
	}

	async changeParameter(name: string, value: string) {
		const letters = /^letters:([^:]+):([^:]+)$/.exec(name);
		if (letters) {
			const owned = this.ownerOf(String(this.selected || ''));
			const sketch = owned?.local ? `${owned.instance.id}:${letters[1]}` : letters[1];
			void this.commit({ sketch: { sketch, letters: { item: letters[2], text: value } } });
			return;
		}
		const number = Number(value);
		if (!Number.isFinite(number)) return;
		const placement = /^placement:([^:]+):(x|y|z|rx|ry|rz)$/.exec(name);
		if (placement) {
			if (placement[2].startsWith('r')) {
				const body = this.document?.bodies?.find((item) => item.id === placement[1]);
				const inserted = this.document?.instances?.find((item) => item.id === placement[1]);
				const current = body?.placement || inserted?.placement || { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 };
				const turned = settledPose(current, { ...current, [placement[2]]: number }, this.turnPivot(placement[1]));
				this.queuePlacement(placement[1], { x: turned.x, y: turned.y, z: turned.z, rx: turned.rx, ry: turned.ry, rz: turned.rz });
				return;
			}
			this.queuePlacement(placement[1], { [placement[2]]: number });
			return;
		}
		const pose = /^pose:([^:]+):(x|y|z|rx|ry|rz)$/.exec(name);
		if (pose) {
			this.poseFeature(pose[1], pose[2] as 'x' | 'y' | 'z' | 'rx' | 'ry' | 'rz', number);
			return;
		}
		const pivot = /^pivot:([^:]+):(x|y|z)$/.exec(name);
		if (pivot) {
			this.queueParameter(`${pivot[1]}.p${pivot[2]}`, number);
			return;
		}
		const sketchPoseKey = /^sketchpose:([^:]+):(x|y|z|rx|ry|rz)$/.exec(name);
		if (sketchPoseKey) {
			this.poseSketch(sketchPoseKey[1], sketchPoseKey[2] as 'x' | 'y' | 'z' | 'rx' | 'ry' | 'rz', number);
			return;
		}
		const turn = /^turn:([^:]+):([^:]+)$/.exec(name);
		if (turn) {
			this.turnItem(turn[1], turn[2], number);
			return;
		}
		const count = name.endsWith('.sides') ? Math.min(64, Math.max(3, Math.round(number))) : name.endsWith('.starts') ? Math.min(4, Math.max(1, Math.round(number))) : number;
		this.queueParameter(name, count);
	}

	/** The point a turn keeps still: the centre of the part, in the same space as its position. */
	turnPivot(id: string) {
		const document = this.document as CadDocument | null;
		const placed = this.placements().find((item) => item.id === id);
		if (!document || !placed) return null;
		const feature = document.features.find((item) => item.id === id);
		const body = document.bodies?.find((item) => item.id === placed.bodyId);
		const instance = document.instances?.find((item) => item.id === id);
		const offset = {
			x: Number(document.parameters[`${id}.px`]) || 0,
			y: Number(document.parameters[`${id}.py`]) || 0,
			z: Number(document.parameters[`${id}.pz`]) || 0,
		};
		if (feature?.type === 'sketch') {
			const center = boundsCenter(sketchGhost(feature).positions);
			return center ? worldPivot(center, offset, sketchPose(feature, document.parameters)) : null;
		}
		if (!placed.local) {
			const mesh = body?.mesh || instance?.bodies?.find((item) => item.mesh?.positions?.length)?.mesh;
			const pose = body?.placement || instance?.placement;
			const center = boundsCenter(mesh?.positions) || (body ? this.gatheredCenter(body) : null);
			return center && pose ? worldPivot(center, offset, pose) : null;
		}
		const spin = {
			rx: feature?.rx ? Number(document.parameters[feature.rx]) || 0 : 0,
			ry: feature?.ry ? Number(document.parameters[feature.ry]) || 0 : 0,
			rz: feature?.rz ? Number(document.parameters[feature.rz]) || 0 : 0,
		};
		const pose = { x: placed.x, y: placed.y, z: placed.z, rx: spin.rx, ry: spin.ry, rz: spin.rz };
		const ghost = feature && isGroupFeature(feature)
			? groupGhost(body?.mesh, feature.type === 'merge' ? groupLeaves(document.features, feature.id) : [feature.id], pose)
			: feature ? featureGhost(body?.mesh, id, pose) : null;
		const center = boundsCenter(ghost?.positions) || this.knownCenter(feature);
		return center ? worldPivot(center, offset, pose) : null;
	}

	/** Centre of one solid from its size, before the mesh has arrived. */
	knownCenter(feature: Feature | undefined) {
		const document = this.document as CadDocument | null;
		if (!document || !feature) return null;
		const number = (key?: string) => (key ? Number(document.parameters[key]) || 0 : 0);
		return solidCenter(feature.type, {
			width: number(feature.width),
			depth: number(feature.depth),
			height: number(feature.height),
			radius: number(feature.radius),
			inner: number(feature.inner || `${feature.id}.inner`),
		});
	}

	/** Centre of a body in its own space, from the solids in it, when the mesh is not ready. */
	gatheredCenter(body: { features: string[] }) {
		const document = this.document as CadDocument | null;
		if (!document) return null;
		const centers: { x: number; y: number; z: number }[] = [];
		for (const id of body.features) {
			const feature = document.features.find((item) => item.id === id);
			const local = this.knownCenter(feature);
			if (!feature || !local) continue;
			const read = (key?: string) => (key ? Number(document.parameters[key]) || 0 : 0);
			centers.push(worldPivot(local, { x: 0, y: 0, z: 0 }, {
				x: read(feature.x),
				y: read(feature.y),
				z: read(feature.z),
				rx: read(feature.rx),
				ry: read(feature.ry),
				rz: read(feature.rz),
			}));
		}
		if (!centers.length) return null;
		const sum = centers.reduce((total, point) => ({ x: total.x + point.x, y: total.y + point.y, z: total.z + point.z }), { x: 0, y: 0, z: 0 });
		return { x: sum.x / centers.length, y: sum.y / centers.length, z: sum.z / centers.length };
	}

	/** Remembers how far the turn point sits from the centre. The part stays put until the next turn. */
	setPivot(id: string, offset: { x?: number; y?: number; z?: number }) {
		const document = this.document as CadDocument | null;
		if (!document || !id) return;
		if (this.insidePart(id)) {
			this.status = this.partTabNote();
			return;
		}
		const pending = {
			[`${id}.px`]: roundMeasure(Number(offset.x) || 0),
			[`${id}.py`]: roundMeasure(Number(offset.y) || 0),
			[`${id}.pz`]: roundMeasure(Number(offset.z) || 0),
		};
		this.pendingParameters = { ...(this.pendingParameters || {}), ...pending };
		this.document = { ...document, parameters: { ...document.parameters, ...pending } };
		this.touchPart();
		const feature = document.features.find((item) => item.id === id);
		const body = document.bodies?.find((item) => item.id === id);
		const name = feature?.name || body?.name || id;
		this.status = `${name} turns around ${pending[`${id}.px`]}, ${pending[`${id}.py`]}, ${pending[`${id}.pz`]} mm from its centre.`;
		clearTimeout(this.parameterTimer);
		this.parameterTimer = setTimeout(() => { this.flushParameters(); }, 180);
	}

	/** Moves or turns one shape inside its body, leaving the body and its other parts where they are. The ghost follows at once. The solid draws after the number has sat still. */
	poseFeature(featureId: string, axis: 'x' | 'y' | 'z' | 'rx' | 'ry' | 'rz', value: number) {
		const owned = this.ownerOf(String(this.selected || ''));
		const inPart = !!owned?.local && (owned.instance.features || []).some((item) => item.id === featureId);
		const document = (inPart ? this.partView(owned.instance) : this.document) as CadDocument | null;
		const feature = document?.features.find((item) => item.id === featureId);
		if (!document || !feature || !this.document) return;
		const sentId = inPart ? `${owned.instance.id}:${featureId}` : featureId;
		if (this.insidePart(sentId)) {
			this.status = this.partTabNote();
			return;
		}
		const read = (key?: string) => (key ? Number(document.parameters[key]) || 0 : 0);
		const held = ((this.pendingPose || {}) as Record<string, { x: number; y: number; z: number; px?: number; py?: number; pz?: number }>)[sentId];
		const keep = !!held && axis.startsWith('r');
		const pose = { x: keep ? held.x : read(feature.x), y: keep ? held.y : read(feature.y), z: keep ? held.z : read(feature.z), rx: read(feature.rx), ry: read(feature.ry), rz: read(feature.rz), [axis]: value };
		const pivot = axis.startsWith('r')
			? (keep && Number.isFinite(held.px) && Number.isFinite(held.py) && Number.isFinite(held.pz) ? { x: held.px as number, y: held.py as number, z: held.pz as number } : this.turnPivot(featureId))
			: null;
		if (this.pendingParameters) {
			clearTimeout(this.parameterTimer);
			void this.flushParameters();
		}
		if (!this.moveId && this.poseGhost !== featureId) {
			this.poseGhost = featureId;
			this.armPoseGhost(featureId);
		}
		this.document = posedDocument(this.document, sentId, pose.x, pose.y, pose.z, { rx: pose.rx, ry: pose.ry, rz: pose.rz }, pivot);
		const settled = this.document.parameters;
		const number = (axisName: 'x' | 'y' | 'z' | 'rx' | 'ry' | 'rz') => Number(settled[`${sentId}.${axisName}`]) || 0;
		this.pendingPose = {
			...(this.pendingPose || {}),
			[sentId]: {
				featureId: sentId,
				x: pose.x,
				y: pose.y,
				z: pose.z,
				rx: pose.rx,
				ry: pose.ry,
				rz: pose.rz,
				px: pivot?.x,
				py: pivot?.y,
				pz: pivot?.z,
			},
		};
		if (!this.moveId && this.placer?.id === featureId) this.placer = { ...this.placer, spin: { rx: number('rx'), ry: number('ry'), rz: number('rz') } };
		this.touchPart();
		const name = feature.name || feature.id;
		const nudged = read(`${featureId}.px`) || read(`${featureId}.py`) || read(`${featureId}.pz`);
		const where = axis.startsWith('r') ? `${name} is turned ${value}° about its ${nudged ? 'pivot' : 'centre'}.` : `${name} is at ${number('x')}, ${number('y')}, ${number('z')}.`;
		this.status = `${where} A ghost shows where it will sit. It draws when you pause.`;
		clearTimeout(this.poseTimer);
		this.poseTimer = setTimeout(() => { void this.flushPose(); }, 100);
	}

	/** A see-through copy of one shape, in the shape's own coordinates, so a later nudge can slide it without rebuilding. */
	armPoseGhost(id: string) {
		const document = this.document as CadDocument | null;
		const feature = document?.features.find((item) => item.id === id);
		if (!document || !feature || this.moveId) return;
		const read = (key?: string) => (key ? Number(document.parameters[key]) || 0 : 0);
		const spin = { rx: read(feature.rx), ry: read(feature.ry), rz: read(feature.rz) };
		const placed = this.placements().find((item) => item.id === id);
		const body = document.bodies?.find((item) => item.id === placed?.bodyId);
		const pose = { x: placed?.x || read(feature.x), y: placed?.y || read(feature.y), z: placed?.z || read(feature.z), rx: spin.rx, ry: spin.ry, rz: spin.rz };
		const members = feature.type === 'merge' ? groupLeaves(document.features, feature.id) : [feature.id];
		const ghost = isGroupFeature(feature) ? groupGhost(body?.mesh, members, pose) : featureGhost(body?.mesh, id, pose);
		if (ghost?.indices?.length) {
			this.placer = { id, mesh: ghost, local: true, spin };
			return;
		}
		const recipe = featureRecipe(document, id);
		const step = recipe?.steps?.[0] as { x?: number; y?: number; z?: number } | undefined;
		if (!recipe || !step) return;
		step.x = 0;
		step.y = 0;
		step.z = 0;
		const stamp = ++this.placerStamp;
		void buildBody(document.id, `${id}-pose`, recipe).then((result) => {
			if (stamp !== this.placerStamp || this.poseGhost !== id || this.moveId) return;
			const mesh = result.bodies?.[0];
			if (!mesh?.indices?.length) return;
			const current = (this.document as CadDocument | null)?.features.find((item) => item.id === id);
			const parameters = this.document?.parameters || {};
			this.placer = {
				id,
				mesh,
				local: true,
				spin: {
					rx: current?.rx ? Number(parameters[current.rx]) || 0 : 0,
					ry: current?.ry ? Number(parameters[current.ry]) || 0 : 0,
					rz: current?.rz ? Number(parameters[current.rz]) || 0 : 0,
				},
			};
		}).catch(() => undefined);
	}

	/** Draws each solid at the pose the ghost has been showing. */
	async flushPose() {
		clearTimeout(this.poseTimer);
		this.poseTimer = 0;
		const pending = this.pendingPose as Record<string, { featureId: string; x: number; y: number; z: number; rx: number; ry: number; rz: number; px?: number; py?: number; pz?: number }> | null;
		if (!pending || !this.document) return;
		this.pendingPose = null;
		const poses = Object.values(pending);

		if (!poses.length) return;
		const last = poses[poses.length - 1];
		const feature = this.document.features.find((item) => item.id === last.featureId);
		const name = feature?.name || last.featureId;
		this.status = poses.length === 1 ? `Drawing ${name}.` : `Drawing ${poses.length} parts.`;
		try {
			for (const pose of poses) {
				const turning = pose.rx || pose.ry || pose.rz;
				const pivot = Number.isFinite(pose.px) && Number.isFinite(pose.py) && Number.isFinite(pose.pz)
					? { x: pose.px as number, y: pose.py as number, z: pose.pz as number }
					: turning ? this.turnPivot(pose.featureId) : null;
				this.pendingOffset = {
					...(this.pendingOffset || {}),
					[pose.featureId]: { featureId: pose.featureId, x: pose.x, y: pose.y, z: pose.z, rx: pose.rx, ry: pose.ry, rz: pose.rz, px: pivot?.x, py: pivot?.y, pz: pivot?.z },
				};
				await this.enqueueEdit(() => this.postOffset());
			}
		} finally {
			const replaced = this.pendingPose || this.moveId;
			const ghostHeld = poses.length === 1
				? this.poseGhost !== last.featureId
				: !!this.poseGhost && !poses.some((pose) => pose.featureId === this.poseGhost);
			const failed = this.error || ghostHeld;
			if (!replaced && !failed) {
				this.poseGhost = '';
				if (this.placer && poses.some((pose) => this.placer.id === pose.featureId)) this.placer = null;
				this.status = poses.length === 1 ? `${name} is drawn.` : `${poses.length} parts are drawn.`;
			}
		}
	}

	/** Forgets a pose that was only a ghost, so it cannot land on the next part. */
	dropPosePreview() {
		clearTimeout(this.poseTimer);
		this.poseTimer = 0;
		const ghost = String(this.poseGhost || '');
		this.pendingPose = null;
		this.poseGhost = '';
		if (!this.moveId && ghost && this.placer?.id === ghost) this.placer = null;
	}

	/** Stores a sketch's position and turn. Shapes built from the sketch follow on the next rebuild. */
	poseSketch(featureId: string, axis: 'x' | 'y' | 'z' | 'rx' | 'ry' | 'rz', value: number) {
		const owned = this.ownerOf(String(this.selected || '')) || this.ownerOf(String(this.sketchId || ''));
		const inPart = !!owned?.local && (owned.instance.features || []).some((item) => item.id === featureId && item.type === 'sketch');
		const document = (inPart ? this.partView(owned.instance) : this.document) as CadDocument | null;
		const feature = document?.features.find((item) => item.id === featureId && item.type === 'sketch');
		if (!document || !feature) return;
		const current = sketchPose(feature, document.parameters);
		const pose = axis.startsWith('r')
			? settledPose(current, { ...current, [axis]: value }, this.turnPivot(featureId))
			: { ...current, [axis]: value };
		const name = feature.name || feature.id;
		const nudged = Number(document.parameters[`${featureId}.px`]) || Number(document.parameters[`${featureId}.py`]) || Number(document.parameters[`${featureId}.pz`]);
		this.status = axis.startsWith('r') ? `${name} is turned ${value}° about its ${nudged ? 'pivot' : 'centre'}.` : `${name} is at ${pose.x}, ${pose.y}, ${pose.z}.`;
		this.writeSketchPose(feature, pose, inPart ? owned.instance.id : '');
	}

	writeSketchPose(feature: Feature, pose: { x: number; y: number; z: number; rx: number; ry: number; rz: number }, instanceId = '') {
		if (instanceId || this.isAssembly()) {
			this.status = this.partTabNote();
			return;
		}
		const document = this.document as CadDocument | null;
		if (!document || feature.type !== 'sketch') return;
		const pending = sketchPoseParameters(feature, pose);
		this.pendingParameters = { ...(this.pendingParameters || {}), ...pending };
		if (instanceId) {
			this.pendingPartId = instanceId;
			const instance = (document.instances || []).find((item) => item.id === instanceId);
			if (instance) {
				const parameters = { ...(instance.parameters || {}), ...pending };
				const features = (instance.features || []).map((item) => item.id === feature.id && item.items ? layoutSketch(item, parameters) : item);
				this.document = {
					...document,
					instances: (document.instances || []).map((item) => item.id === instanceId ? { ...item, parameters, features } : item),
				};
			}
		} else {
			this.pendingPartId = '';
			this.document = { ...document, parameters: { ...document.parameters, ...pending } };
		}
		this.touchPart();
		if (this.placer?.id === feature.id) this.placer = { ...this.placer, spin: { rx: pose.rx, ry: pose.ry, rz: pose.rz } };
		this.scheduleGhosts();
		clearTimeout(this.parameterTimer);
		this.parameterTimer = setTimeout(() => { this.flushParameters(); }, 180);
	}

	/** Turns a sketch item about its middle until it points at the angle typed in Properties. */
	turnItem(sketchId: string, itemId: string, value: number) {
		const owned = this.ownerOf(String(this.selected || '')) || this.ownerOf(String(this.sketchId || ''));
		const inPart = !!owned?.local && (owned.instance.features || []).some((item) => item.id === sketchId);
		const document = (inPart ? this.partView(owned.instance) : this.document) as CadDocument | null;
		const found = findItem(document, itemRef(sketchId, itemId));
		if (!document || !found) return;
		const current = itemAngle(found.sketch, found.item, document.parameters);
		if (current === null) return;
		const angle = roundMeasure(value - current);
		if (!angle) return;
		if (this.pendingParameters) {
			clearTimeout(this.parameterTimer);
			void this.flushParameters();
		}
		void this.commit({ sketch: { sketch: inPart ? `${owned.instance.id}:${sketchId}` : sketchId, turn: { item: itemId, angle } } });
	}

	queuePlacement(bodyId: string, patch: Record<string, number>, immediate = false) {
		const document = this.document as CadDocument | null;
		if (!document) return;
		this.touchPart();
		const clean = Object.fromEntries(Object.entries(patch).map(([key, value]) => [key, roundMeasure(value)]));
		const instance = document.instances?.find((item) => item.id === bodyId);
		if (instance) {
			const before = instance.placement;
			const placement = { ...before, ...clean };
			const mates = new Set<string>(fastenedIds(document.joints || [], bodyId));
			this.document = {
				...document,
				instances: (document.instances || []).map((item) => {
					if (item.id === bodyId) return { ...item, placement };
					if (!mates.has(item.id)) return item;
					const carried = carryPlacement(before, placement, item.placement);
					return {
						...item,
						placement: {
							x: roundMeasure(carried.x),
							y: roundMeasure(carried.y),
							z: roundMeasure(carried.z),
							rx: roundMeasure(carried.rx),
							ry: roundMeasure(carried.ry),
							rz: roundMeasure(carried.rz),
						},
					};
				}),
			};
			this.rememberPlacement({ instance: bodyId, ...placement });
		} else {
			if (!document.bodies) return;
			const bodies = document.bodies.map((body) => body.id === bodyId ? { ...body, placement: { ...body.placement, ...clean } } : body);
			const placement = bodies.find((body) => body.id === bodyId)?.placement;
			if (!placement) return;
			this.document = { ...document, bodies };
			this.rememberPlacement({ body: bodyId, ...placement });
		}
		clearTimeout(this.placementTimer);
		if (immediate) void this.flushPlacement();
		else this.placementTimer = setTimeout(() => { void this.flushPlacement(); }, 180);
	}

	rememberPlacement(sent: { body?: string; instance?: string; x: number; y: number; z: number; rx?: number; ry?: number; rz?: number }) {
		const key = sent.instance ? `instance:${sent.instance}` : `body:${sent.body}`;
		this.pendingPlacement = { ...(this.pendingPlacement || {}), [key]: sent };
	}

	async flushPlacement() {
		return this.enqueueEdit(() => this.sendPlacement());
	}

	async sendPlacement() {
		if (!this.pendingPlacement || !this.document) return;
		await this.drainQueue();
		if (!this.document || !this.pendingPlacement) return;
		const key = Object.keys(this.pendingPlacement)[0];
		if (!key) {
			this.pendingPlacement = null;
			return;
		}
		const sent = this.pendingPlacement[key];
		const rest = { ...this.pendingPlacement };
		delete rest[key];
		this.pendingPlacement = Object.keys(rest).length ? rest : null;
		if (sent.instance) {
			const instances = (this.document.instances || []).map((item) => item.id === sent.instance ? { ...item, placement: { ...item.placement, x: sent.x, y: sent.y, z: sent.z, rx: sent.rx || 0, ry: sent.ry || 0, rz: sent.rz || 0 } } : item);
			this.document = { ...this.document, instances };
		} else {
			const bodies = (this.document.bodies || []).map((body) => body.id === sent.body ? { ...body, placement: { ...body.placement, x: sent.x, y: sent.y, z: sent.z, rx: sent.rx || 0, ry: sent.ry || 0, rz: sent.rz || 0 } } : body);
			this.document = { ...this.document, bodies };
		}
		const id = this.document.id;
		const version = this.document.version ?? 1;
		this.placementFlight = true;
		try {
			const document = await api('/document/' + id, { method: 'PATCH', body: { version, placement: sent } });
			this.placementFlight = false;
			this.takeServer(id, document);
			if (this.pendingPlacement) await this.sendPlacement();
		} catch (error) {
			this.placementFlight = false;
			const leftover = this.pendingPlacement;
			this.pendingPlacement = null;
			if (await this.conflicted(error)) return;
			if (this.unreachable(error)) {
				await enqueueOp(id, version, {
					type: 'place',
					...(sent.instance ? { instance: sent.instance } : { body: sent.body }),
					placement: { x: sent.x, y: sent.y, z: sent.z, rx: sent.rx || 0, ry: sent.ry || 0, rz: sent.rz || 0 },
				});
				if (this.document?.id === id) {
					this.document = { ...this.document, version: version + 1 };
					this.revision += 1;
				}
				this.pendingPlacement = leftover;
				this.status = 'Kept on this computer. It will sync when the server is back.';
				this.scheduleSync();
				if (this.pendingPlacement) await this.sendPlacement();
				return;
			}
			this.error = (error as Error).message;
		}
	}

	async undo() {
		await this.history('undo');
	}

	async redo() {
		await this.history('redo');
	}

	async history(kind: 'undo' | 'redo') {
		if (!this.document) return;
		const id = this.document.id;
		this.markWorking(kind === 'undo' ? 'Undoing…' : 'Redoing…');
		try {
			this.document = await api('/document/' + id + '/' + kind, { method: 'POST' });
			this.touchPart();
			this.applyShown(this.document);
			this.settleSelection();
			this.forgetMissing(this.document);
			this.revision += 1;
			this.error = '';
			this.status = this.kernelNote();
		} catch (error) {
			if (await this.conflicted(error)) return;
			this.error = (error as Error).message;
		} finally {
			this.clearWorking();
			if (!this.editing) void this.catchLive();
		}
	}

	settleSelection() {
		const document = this.document as CadDocument | null;
		if (!document || !this.selected) return;
		const known = document.features.some((feature) => feature.id === this.selected)
			|| !!findItem(document, this.selected)
			|| (document.folders || []).some((folder) => folder.id === this.selected)
			|| (document.bodies || []).some((body) => body.id === this.selected && body.features.length > 1)
			|| (document.instances || []).some((instance) => instance.id === this.selected || (instance.bodies || []).some((body) => `${instance.id}:${body.id}` === this.selected || (body.features || []).some((featureId) => `${instance.id}:${featureId}` === this.selected)) || (instance.features || []).some((feature) => `${instance.id}:${feature.id}` === this.selected) || (instance.folders || []).some((folder) => `${instance.id}:${folder.id}` === this.selected))
			|| (document.joints || []).some((joint) => joint.id === this.selected);
		if (!known) this.selected = document.features[0]?.id || (document.instances || [])[0]?.id || '';
	}

	async conflicted(error: unknown) {
		const status = (error as { status?: number }).status;
		const message = error instanceof Error ? error.message : '';
		if (status !== 409 && message !== 'The part changed in another tab') return false;
		if (!this.document) return true;
		const id = this.document.id;
		const document = await this.loadPart(id);
		if (this.document?.id !== id) return true;
		this.document = document;
		this.applyShown(document);
		this.forgetMissing(document);
		this.revision += 1;
		this.error = 'The part changed in another tab';
		this.status = this.kernelNote();
		return true;
	}

	async warmKernel() {
		try {
			this.kernelLoad = await kernelReady();
		} catch (error) {
			this.error = (error as Error).message;
		}
	}

	async paintBody(partId: string, bodyId: string, stamp: number) {
		const current = this.document as CadDocument | null;
		if (!current || current.id !== partId || this.meshStamp !== stamp) return;
		const recipe = primitiveRecipe(current, bodyId);
		if (!recipe) return;
		try {
			const result = await buildBody(partId, bodyId, recipe);
			const mesh = result.bodies?.[0];
			if (!mesh?.indices?.length || this.meshStamp !== stamp || this.document?.id !== partId) return;
			const bodies = (this.document.bodies || []).map((body) => body.id === bodyId ? { ...body, mesh } : body);
			this.document = { ...this.document, bodies };
			this.revision += 1;
		} catch (error) {
			if (this.meshStamp === stamp) this.error = (error as Error).message;
		}
	}

	unreachable(error: unknown) {
		return typeof (error as { status?: number }).status !== 'number';
	}

	async keepLocal(error: unknown, version: number, op: { type: string; [key: string]: unknown }) {
		if (!this.unreachable(error) || !this.document) return false;
		await enqueueOp(this.document.id, version, op);
		this.document = { ...this.document, version: version + 1 };
		this.status = 'Kept on this computer. It will sync when the server is back.';
		this.scheduleSync();
		return true;
	}

	scheduleSync() {
		if (this.syncTimer) return;
		this.syncTimer = window.setInterval(() => { void this.syncQueue(); }, 2000);
	}

	stopSync() {
		clearInterval(this.syncTimer);
		this.syncTimer = 0;
	}

	/** Status-bar cue while a rebuild, file open, or file close is in flight. The viewport stays usable. */
	markWorking(label?: string) {
		this.editing += 1;
		if (this.editing === 1) this.workingSince = performance.now();
		this.workingToken += 1;
		this.working = true;
		if (label) this.workingLabel = label;
		else if (!this.workingLabel) this.workingLabel = 'Working…';
	}

	clearWorking() {
		this.editing = Math.max(0, this.editing - 1);
		if (this.editing) return;
		const token = this.workingToken;
		const wait = Math.max(0, 480 - (performance.now() - (this.workingSince || 0)));
		const finish = () => {
			if (token !== this.workingToken || this.editing) return;
			this.working = false;
			this.workingLabel = '';
			this.workingSince = 0;
		};
		if (wait > 0) window.setTimeout(finish, wait);
		else finish();
	}

	/** Show the working cue around opening, closing, saving, or creating a file. */
	trackFile<T>(label: string, work: () => Promise<T>): Promise<T> {
		this.markWorking(label);
		return Promise.resolve().then(work).finally(() => this.clearWorking());
	}

	/** Show rebuild cost in the status bar after a geometry edit; optional console profile with localStorage.cad-profile = 1. */
	noteRebuildTiming() {
		const note = formatGeometryTimings();
		if (!note) return;
		this.status = note;
		try {
			if (typeof localStorage !== 'undefined' && localStorage.getItem('cad-profile') === '1') {
				console.debug('[cad-profile]', note, geometryTimings());
			}
		} catch {
			/* private browsing can block localStorage */
		}
	}

	enqueueEdit<T>(work: () => Promise<T>, quiet = false): Promise<T> {
		if (!quiet) {
			this.touchPart();
			resetGeometryAsked();
		}
		this.markWorking();
		const run = this.editChain.then(work, work).finally(() => {
			this.clearWorking();
			if (!quiet) this.noteRebuildTiming();
			if (!this.editing) void this.catchLive();
		});
		this.editChain = run.then(() => undefined, () => undefined);
		return run;
	}

	takeServer(id: string, remote: CadDocument, full = false) {
		if (this.document?.id !== id) return;
		let next = adoptEdit(this.document, remote, full);
		if (this.pendingParameters) next = { ...next, parameters: { ...next.parameters, ...this.pendingParameters } };
		if (this.pendingPlacement) {
			let bodies = next.bodies || [];
			let instances = next.instances || [];
			for (const sent of Object.values(this.pendingPlacement) as { body?: string; instance?: string; x: number; y: number; z: number; rx?: number; ry?: number; rz?: number }[]) {
				const placement = { x: sent.x, y: sent.y, z: sent.z, rx: sent.rx || 0, ry: sent.ry || 0, rz: sent.rz || 0 };
				if (sent.instance) instances = instances.map((item) => item.id === sent.instance ? { ...item, placement: { ...item.placement, ...placement } } : item);
				else bodies = bodies.map((body) => body.id === sent.body ? { ...body, placement: { ...body.placement, ...placement } } : body);
			}
			next = { ...next, bodies, instances };
		}
		const offsets = this.pendingOffset ? Object.values(this.pendingOffset) as { featureId: string; x: number; y: number; z: number; rx?: number; ry?: number; rz?: number; px?: number; py?: number; pz?: number }[] : [];
		const waiting = this.pendingPose ? Object.values(this.pendingPose) as { featureId: string; x: number; y: number; z: number; rx?: number; ry?: number; rz?: number; px?: number; py?: number; pz?: number }[] : [];
		if (offsets.length || waiting.length) {
			const meshes = new Map<string, MeshData | null | undefined>((this.document.bodies || []).map((body) => [body.id, body.mesh]));
			for (const pose of offsets) {
				const pivot = Number.isFinite(pose.px) && Number.isFinite(pose.py) && Number.isFinite(pose.pz) ? { x: pose.px as number, y: pose.py as number, z: pose.pz as number } : null;
				next = posedDocument(next, pose.featureId, pose.x, pose.y, pose.z, { rx: pose.rx, ry: pose.ry, rz: pose.rz }, pivot);
			}
			for (const pose of waiting) {
				const pivot = Number.isFinite(pose.px) && Number.isFinite(pose.py) && Number.isFinite(pose.pz) ? { x: pose.px as number, y: pose.py as number, z: pose.pz as number } : null;
				next = posedDocument(next, pose.featureId, pose.x, pose.y, pose.z, { rx: pose.rx, ry: pose.ry, rz: pose.rz }, pivot);
			}
			next = {
				...next,
				bodies: (next.bodies || []).map((body) => {
					const mesh = meshes.get(body.id);
					return mesh?.indices?.length ? { ...body, mesh } : body;
				}),
			};
		}
		this.document = next;
		if (this.shownDirty || this.shownFlight) {
			const revealed = [...(this.revealed || [])];
			const concealed = [...(this.concealed || [])];
			const folded = [...(this.folded || [])];
			this.revealed = revealed;
			this.concealed = concealed;
			this.folded = folded;
			this.document = { ...this.document, revealed, concealed, folded };
		} else if (Array.isArray(next.revealed) || Array.isArray(next.concealed) || Array.isArray(next.folded)) {
			this.revealed = [...(next.revealed || [])];
			this.concealed = [...(next.concealed || [])];
			this.folded = [...(next.folded || [])];
		}
		const tab = (this.tabs || []).find((item: { id: string; name: string }) => item.id === id);
		if (next.name && tab && tab.name !== next.name) {
			this.tabs = (this.tabs || []).map((item: { id: string; name: string }) => item.id === id ? { id, name: next.name } : item);
			this.documents = (this.documents || []).map((item: { id: string; name: string }) => item.id === id ? { ...item, name: next.name } : item);
			this.recent = rememberRecent(id, next.name);
		}
		this.error = '';
		this.revision += 1;
		this.forgetMissing(next);
		void this.refreshShares();
	}

	async refreshShares() {
		const id = this.document?.id;
		if (!id) {
			this.people = [];
			this.partOwner = false;
			return;
		}
		try {
			const found = await api('/document/' + id + '/share');
			if (this.document?.id !== id) return;
			this.people = found.people || [];
			this.partOwner = !!found.owner;
		} catch {
			if (this.document?.id === id) {
				this.people = [];
				this.partOwner = false;
			}
		}
	}

	watchLive() {
		const id = this.document?.id || '';
		if (!id || !apiConfigured() || !cloud() || knownHome(id) === 'computer' || knownHome(id) === 'drive') {
			this.stopLive();
			return;
		}
		if (this.liveDocument === id && this.liveStop) return;
		this.stopLive();
		const stop = new AbortController();
		this.liveStop = stop;
		this.liveDocument = id;
		void this.readLive(id, stop);
	}

	stopLive() {
		this.liveStop?.abort();
		this.liveStop = null;
		this.liveDocument = '';
		this.liveId = '';
		this.sentCursor = '';
		if (this.liveTimer) window.clearTimeout(this.liveTimer);
		this.liveTimer = 0;
		if ((this.company || []).length) this.company = [];
	}

	async readLive(id: string, stop: AbortController) {
		let buffer = '';
		try {
			const response = await apiEvents('/document/' + id + '/live', stop.signal);
			if (stop.signal.aborted || this.liveStop !== stop) return;
			if (!response.ok || !response.body) {
				if (response.status === 401 || response.status === 403 || response.status === 404) return;
				throw new Error('Live connection failed');
			}
			const reader = response.body.getReader();
			const decoder = new TextDecoder();
			while (this.liveStop === stop && this.document?.id === id) {
				const step = await reader.read();
				if (step.done) break;
				buffer += decoder.decode(step.value, { stream: true });
				const frames = buffer.split('\n\n');
				buffer = frames.pop() || '';
				for (const frame of frames) this.takeLiveFrame(id, frame);
			}
		} catch {
			if (stop.signal.aborted) return;
		}
		if (this.liveStop !== stop || this.document?.id !== id) return;
		this.liveTimer = window.setTimeout(() => {
			if (this.liveStop !== stop || this.document?.id !== id) return;
			this.liveStop = null;
			this.watchLive();
		}, 1500);
	}

	takeLiveFrame(id: string, frame: string) {
		if (!frame || frame.startsWith(':')) return;
		let event = 'message';
		const dataLines: string[] = [];
		for (const line of frame.split('\n')) {
			if (line.startsWith('event:')) event = line.slice(6).trim();
			else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
		}
		if (!dataLines.length || this.document?.id !== id) return;
		let data: { you?: string; people?: LiveSeat[]; id?: string; name?: string; colour?: string; cursor?: { x: number; y: number; z: number } | null; version?: number };
		try {
			data = JSON.parse(dataLines.join('\n'));
		} catch {
			return;
		}
		if (event === 'here') {
			this.liveId = data.you || '';
			this.rememberCompany(data.people || []);
			if (this.heldCursor) void this.sendCursor();
			return;
		}
		if (event === 'cursor' && data.id) {
			const person = { id: data.id, name: data.name || 'Someone', colour: data.colour || '#e6a15c', cursor: data.cursor || null };
			const people = [...(this.company || [])];
			const index = people.findIndex((item: LiveSeat) => item.id === person.id);
			if (index >= 0) people[index] = person;
			else people.push(person);
			this.rememberCompany(people);
			return;
		}
		if (event === 'leave' && data.id) {
			this.rememberCompany((this.company || []).filter((item: LiveSeat) => item.id !== data.id));
			return;
		}
		if (event === 'edit' && Number.isFinite(data.version)) void this.pullLive(id, Number(data.version));
	}

	rememberCompany(people: LiveSeat[]) {
		const before = (this.company || []).map((person: LiveSeat) => person.id).sort().join();
		this.company = people;
		const after = people.map((person) => person.id).sort().join();
		if (before === after) return;
		const names = people.map((person) => person.name).filter(Boolean);
		this.status = names.length ? `${names.join(', ')} ${names.length > 1 ? 'are' : 'is'} in this part.` : this.kernelNote();
	}

	holdCursor(cursor: { x: number; y: number; z: number } | null) {
		this.heldCursor = cursor;
		if (this.cursorTimer) return;
		this.cursorTimer = window.setTimeout(() => {
			this.cursorTimer = 0;
			void this.sendCursor();
		}, 80);
	}

	async sendCursor() {
		const id = this.document?.id;
		const seat = this.liveId;
		if (!id || !seat) return;
		const cursor = this.heldCursor;
		const key = cursor ? `${cursor.x},${cursor.y},${cursor.z}` : 'clear';
		if (key === this.sentCursor) return;
		this.sentCursor = key;
		try {
			await api('/document/' + id + '/live', {
				method: 'POST',
				body: cursor ? { id: seat, x: cursor.x, y: cursor.y, z: cursor.z } : { id: seat, clear: true },
			});
		} catch {
			this.sentCursor = '';
		}
	}

	async pullLive(id: string, version: number) {
		if (!this.document || this.document.id !== id) return;
		if (this.document.version >= version) {
			this.liveBehind = 0;
			return;
		}
		if (this.playing || this.editing || this.pendingParameters || this.pendingPlacement || this.pendingOffset || this.pendingPose || this.poseTimer) {
			this.liveBehind = Math.max(this.liveBehind || 0, version);
			return;
		}
		const queued = await queuedOps(id);
		if (!this.document || this.document.id !== id || this.document.version >= version) return;
		if (queued.length || this.editing) {
			this.liveBehind = Math.max(this.liveBehind || 0, version);
			return;
		}
		try {
			const remote = await this.loadPart(id);
			if (!this.document || this.document.id !== id || this.document.version >= remote.version) return;
			this.takeServer(id, remote, true);
			this.liveBehind = 0;
			this.status = 'Updated from the other account';
		} catch (error) {
			this.error = (error as Error).message;
		}
	}

	async catchLive() {
		const version = this.liveBehind || 0;
		const id = this.document?.id;
		if (!version || !id) return;
		await this.pullLive(id, version);
	}

	async sharePart(email: string, remove = false) {
		const address = email.trim().toLowerCase();
		const id = this.document?.id;
		if (!id || !address) return;
		try {
			const found = await api('/document/' + id + '/share', { method: 'POST', body: { email: address, remove } });
			if (this.document?.id !== id) return;
			this.people = found.people || [];
			this.partOwner = !!found.owner;
			this.error = '';
			this.status = remove ? `${address} can no longer open this part.` : `${address} can open this part.`;
		} catch (error) {
			this.error = (error as Error).message;
		}
	}

	forgetMissing(document: CadDocument) {
		const known = new Set<string>([
			...(document.features || []).map((feature) => feature.id),
			...(document.bodies || []).map((body) => body.id),
			...(document.folders || []).map((folder) => folder.id),
			...(document.features || []).flatMap((feature) => (feature.items || []).map((item) => itemRef(feature.id, item.id))),
			...(document.features || []).flatMap((feature) => (feature.constraints || []).flatMap((constraint) => constraint.id ? [`${feature.id}#${constraint.id}`] : [])),
			...(document.constraints || []).map((tie) => tie.id),
			...(document.instances || []).flatMap((instance) => {
				const prefix = `${instance.id}:`;
				const features = instance.features || [];
				return [
					instance.id,
					...(instance.folders || []).map((folder) => `${prefix}${folder.id}`),
					...(instance.bodies || []).flatMap((body) => [`${prefix}${body.id}`, ...(body.features || []).map((featureId) => `${prefix}${featureId}`)]),
					...features.map((feature) => `${prefix}${feature.id}`),
					...features.flatMap((feature) => (feature.items || []).map((item) => `${prefix}${itemRef(feature.id, item.id)}`)),
					...features.flatMap((feature) => (feature.constraints || []).flatMap((constraint) => constraint.id ? [`${prefix}${feature.id}#${constraint.id}`] : [])),
				];
			}),
			...(document.joints || []).map((joint) => joint.id),
		]);
		const kept = (list: string[] | undefined) => {
			const next = (list || []).filter((id) => known.has(id));
			return next.length === (list || []).length ? list : next;
		};
		if (this.selected && !known.has(this.selected)) this.selected = '';
		if (this.moveId && !known.has(this.moveId)) this.stopMove();
		if (this.sketchId && !known.has(this.sketchId)) {
			this.sketchId = '';
			if (this.sketching) this.finishSketch();
		}
		const carried = this.carried as CarriedCopy | null;
		const fromAnotherPart = !!carried?.sourceId && carried.sourceId !== document.id;
		if (!fromAnotherPart) {
			this.clips = ((this.clips || []) as string[]).filter((id) => known.has(id));
			this.clip = this.clips[0] || (this.clip && known.has(this.clip) ? this.clip : '');
			if (!this.clip) this.carried = null;
		}
		this.picked = kept(this.picked);
		this.revealed = kept(this.revealed);
		this.concealed = kept(this.concealed);
		this.folded = kept(this.folded);
		if (this.previewId && !known.has(this.previewId)) this.previewId = '';
		const ghosts = (this.ghosts || []).filter((ghost: { id: string }) => known.has(ghost.id));
		if (ghosts.length !== (this.ghosts || []).length) this.ghosts = ghosts;
		const shownParts = (this.shownParts || []).filter((part: { id: string }) => known.has(part.id));
		if (shownParts.length !== (this.shownParts || []).length) this.shownParts = shownParts;
		const partials = (this.partials || []).filter((partial: { bodyId: string }) => known.has(partial.bodyId));
		if (partials.length !== (this.partials || []).length) this.partials = partials;
	}

	async syncQueue() {
		if (!apiConfigured() || this.user?.guest || isGuest()) return;
		return this.enqueueEdit(() => this.runSync(), true);
	}

	async runSync() {
		try {
			await apiNetwork('/session');
			setOnline(true);
			this.offline = false;
		} catch (error) {
			if (networkError(error)) {
				setOnline(false);
				this.offline = true;
				return;
			}
			const status = (error as { status?: number }).status;
			if (status === 401 || status === 403) {
				this.status = 'Sign in to sync this part. Your copy is still on this computer.';
				return;
			}
			if (status && status >= 500) return;
		}
		const { uploadBornParts } = await import('@/service/localApi');
		const moved = await uploadBornParts((path, options) => apiNetwork(path, options));
		for (const item of moved) {
			this.tabs = (this.tabs || []).map((tab: { id: string; name: string }) => tab.id === item.from ? { id: item.to, name: item.document.name } : tab);
			if (this.document?.id === item.from) this.adopt(item.document as CadDocument);
		}
		if (moved.length) await this.refreshDocuments();
		for (const id of await queuedDocumentIds()) {
			if (this.conflict) return;
			await this.drainDocument(id);
		}
	}

	async drainQueue() {
		if (!this.document || this.user?.guest) return;
		return this.drainDocument(this.document.id);
	}

	async keepConflictedCopy() {
		if (!this.document) return;
		try {
			const name = `${this.document.name} copy`;
			const created = await apiNetwork('/documents', { method: 'POST', body: { name, file: { cad: 1, name, document: this.document } } });
			await noteNetwork('/documents', 'POST', created);
			await dropDocumentOps(this.document.id);
			this.conflict = false;
			await this.refreshDocuments();
			this.adopt(created);
			this.status = `Saved your copy as ${created.name}.`;
		} catch (error) {
			this.error = (error as Error).message;
		}
	}

	async loadAccountCopy() {
		const id = this.document?.id;
		if (!id) return;
		try {
			await dropDocumentOps(id);
			const fresh = await apiNetwork('/document/' + id);
			await noteNetwork('/document/' + id, 'GET', fresh);
			this.conflict = false;
			this.document = fresh;
			this.revision += 1;
			this.error = '';
			this.status = 'Loaded the account copy.';
		} catch (error) {
			this.error = (error as Error).message;
		}
	}

	async drainDocument(id: string) {
		if (this.user?.guest) return;
		const rows = await queuedOps(id);
		if (!rows.length) {
			if (!(await queuedDocumentIds()).length) this.stopSync();
			return;
		}
		try {
			let version = rows[0].version;
			for (const row of rows) {
				if (!row.id || this.conflict) return;
				let retried = false;
				let settled = false;
				while (!settled) {
					try {
						const remote = row.op.type === '__delete'
							? await apiNetwork('/document/' + id, { method: 'DELETE' })
							: await apiNetwork('/document/' + id, { method: 'PATCH', body: { version, op: row.op } });
						await dropOp(row.id);
						await dropSyncedHistory(id, row.id);
						if (row.op.type !== '__delete') {
							await noteNetwork('/document/' + id, 'PATCH', remote);
							version = Number(remote.version) || version + 1;
							if (this.document?.id === id) {
								this.document = row.op.type === 'feature' ? remote : adoptEdit(this.document, remote, !partialOps.includes(row.op.type));
								this.revision += 1;
								this.error = '';
								this.status = this.kernelNote();
							}
						}
						settled = true;
					} catch (error) {
						const status = (error as { status?: number }).status;
						if (status === undefined) return;
						if (status === 409 && !retried && (row.op.type === 'place' || row.op.type === 'set')) {
							const fresh = await apiNetwork('/document/' + id);
							version = Number(fresh.version) || version;
							retried = true;
							continue;
						}
						if (status === 409) {
							this.conflict = true;
							this.error = 'This part changed on the account while you were away. Your copy is still on this computer.';
							return;
						}
						if (status === 401 || status === 403) {
							this.status = 'Sign in to sync this part. Your copy is still on this computer.';
							return;
						}
						if (status === 408 || status === 429 || status >= 500) return;
						await dropOp(row.id);
						this.error = (error as Error).message;
						settled = true;
					}
				}
			}
		} catch (error) {
			if (this.unreachable(error)) return;
			this.error = (error as Error).message;
		}
	}

	kernelNote() {
		const kernel = this.document?.kernel === 'opencascade' ? 'Open CASCADE' : this.document?.kernel || 'Open CASCADE';
		const notes = [`${kernel}.`];
		if (this.user?.guest) notes.unshift('On this computer.');
		else if (this.offline) notes.unshift('Offline.');
		for (const feature of this.document?.features || []) {
			if (feature.type !== 'sketch' || typeof feature.free !== 'number' || !feature.entities?.length) continue;
			const label = feature.name || feature.id;
			notes.push(feature.free === 0 ? `${label} is fully defined.` : `${label} has ${feature.free} free.`);
		}
		return notes.join(' ');
	}

	/** Exports the row that was right-clicked. A body is the part. Anything else is that object. */
	async exportClicked(kind: string, scope: string, id: string) {
		const part = this.document as CadDocument | null;
		if (!part) return;
		const format = kind === 'step' ? 'step' : 'stl';
		const spec = exportSpec(format);
		const drivePending = knownHome(part.id) === 'drive' ? beginDriveAccess() : null;
		let pending: Promise<ExportChoice> | null = null;
		let sent = false;
		try {
			if (!this.isAssembly() && scope === 'part') {
				await this.download(format);
				return;
			}
			if (this.isAssembly() && scope === 'part') {
				const instance = this.ownerOf(id)?.instance;
				if (!instance) return;
				const name = instance.name || 'part';
				const filename = `${name}.${format}`;
				if (format === 'stl') {
					const mesh = joinPlaced(instance.bodies || [], instance.placement);
					if (!mesh?.indices?.length) {
						this.status = 'That has no solid to export.';
						return;
					}
					if (drivePending) await this.deliverDriveExport(filename, meshToStl(name, mesh), spec.mime, drivePending);
					else {
						pending = beginExport(instance.source || '', filename, spec, part.id);
						await this.deliverExport(filename, meshToStl(name, mesh), spec.mime, pending);
					}
				} else if (drivePending) {
					await this.deliverDriveExport(filename, await this.documentText(instance.source, 'step'), spec.mime, drivePending);
				} else {
					pending = beginExport(instance.source || '', filename, spec, part.id);
					await this.deliverExport(filename, await this.documentText(instance.source, 'step'), spec.mime, pending);
				}
				sent = true;
				return;
			}
			const name = this.stlName(scope, id);
			const source = this.ownerOf(id)?.instance.source || '';
			const filename = `${name}.${format}`;
			if (!drivePending) pending = beginExport(source, filename, spec, part.id);
			if (format === 'stl') {
				const mesh = await this.meshForStl(scope, id);
				if (!mesh?.indices?.length) {
					if (pending) await this.cancelExport(pending);
					pending = null;
					this.status = 'That has no solid to export.';
					return;
				}
				if (drivePending) await this.deliverDriveExport(filename, meshToStl(name, mesh), spec.mime, drivePending);
				else if (pending) await this.deliverExport(filename, meshToStl(name, mesh), spec.mime, pending);
			} else {
				const step = await this.stepFor(id);
				if (!step) {
					if (pending) await this.cancelExport(pending);
					pending = null;
					this.status = 'That has no solid to export.';
					return;
				}
				if (drivePending) await this.deliverDriveExport(filename, step, spec.mime, drivePending);
				else if (pending) await this.deliverExport(filename, step, spec.mime, pending);
			}
			sent = true;
		} catch (error) {
			if (pending && !sent) await this.cancelExport(pending);
			this.error = (error as Error).message;
		}
	}

	async documentText(id: string, kind: string): Promise<string> {
		if (!cloud() || !apiConfigured() || knownHome(id) === 'computer' || knownHome(id) === 'drive') {
			const { localText } = await import('@/service/localApi');
			return localText(id, kind, this.user?.guest || knownHome(id) === 'computer' || knownHome(id) === 'drive' ? 'guest' : 'account');
		}
		return apiText('/document/' + id + '/' + kind);
	}

	/** STEP for the object that was clicked, rebuilt from that object alone. */
	async stepFor(id: string): Promise<string> {
		const document = this.document as CadDocument | null;
		if (!document) return '';
		const owned = this.ownerOf(id);
		const view = owned ? this.partView(owned.instance) : document;
		const local = owned?.local || id;
		const features = view.features || [];
		const bodies = view.bodies || [];
		const folder = (view.folders || []).some((item) => item.id === local);
		const parents = featureParents(features, bodies);
		const ids = folder
			? bodies.filter((body) => bodyFolder(body, features) === local).flatMap((body) => body.features.filter((featureId) => {
				const feature = features.find((item) => item.id === featureId);
				return !!feature && feature.type !== 'sketch' && !parents.has(featureId);
			}))
			: [local];
		const recipes = ids.flatMap((featureId) => {
			const recipe = ghostRecipe(view, featureId);
			return recipe ? [{ id: featureId, recipe }] : [];
		});
		if (!recipes.length) return '';
		if (recipes.length === 1) {
			const built = await buildBody(view.id || 'part', recipes[0].id, recipes[0].recipe, true);
			return built.step || '';
		}
		return fuseStep(view.id || 'part', recipes);
	}

	stlName(scope: string, id: string): string {
		const document = this.document as CadDocument | null;
		if (!document) return 'part';
		if (scope === 'assembly') return document.name || 'assembly';
		const owned = this.ownerOf(id);
		if (scope === 'part') return owned?.instance.name || document.name || 'part';
		if (owned?.local) {
			const feature = (owned.instance.features || []).find((item) => item.id === owned.local);
			const body = (owned.instance.bodies || []).find((item) => item.id === owned.local);
			const folder = (owned.instance.folders || []).find((item) => item.id === owned.local);
			return feature?.name || body?.name || folder?.name || owned.local;
		}
		const feature = document.features.find((item) => item.id === id);
		const body = (document.bodies || []).find((item) => item.id === id);
		return feature?.name || body?.name || id || document.name || 'part';
	}

	async meshForStl(scope: string, id: string): Promise<{ positions: number[]; indices: number[] } | null> {
		const document = this.document as CadDocument | null;
		if (!document) return null;
		if (this.isAssembly() && (scope === 'part' || scope === 'this')) {
			const owned = this.ownerOf(id) || (scope === 'part' ? { instance: this.linkedInstance() as Instance, local: '' } : null);
			const instance = owned?.instance;
			if (!instance) return null;
			if (scope === 'part' || !owned?.local) return joinPlaced(instance.bodies || [], instance.placement);
			const features = instance.features || [];
			const bodies = instance.bodies || [];
			if ((instance.folders || []).some((folder) => folder.id === owned.local)) {
				const grouped = bodies.filter((body) => bodyFolder(body, features) === owned.local);
				return joinPlaced(grouped, instance.placement);
			}
			const body = bodyHolding(features, bodies, owned.local);
			const pose = composePlacements(instance.placement, body?.placement || { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 });
			if (body?.id === owned.local && body.mesh) return placeMesh(body.mesh, pose);
			const mesh = await this.featureSolid(this.partView(instance), owned.local, body);
			return mesh ? placeMesh(mesh, pose) : null;
		}
		if (scope === 'this') {
			if ((document.folders || []).some((folder) => folder.id === id)) {
				const grouped = (document.bodies || []).filter((body) => bodyFolder(body, document.features || []) === id);
				return joinPlaced(grouped, { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 });
			}
			const body = bodyHolding(document.features || [], document.bodies || [], id);
			if (body?.id === id && body.mesh) return placeMesh(body.mesh, body.placement);
			const mesh = await this.featureSolid(document, id, body);
			return mesh ? placeMesh(mesh, body?.placement || { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 }) : null;
		}
		return null;
	}

	/** Triangles for one feature. Uses the stored mesh, then rebuilds a joined piece such as a bolt. */
	async featureSolid(document: CadDocument, id: string, body?: Body): Promise<{ positions: ArrayLike<number>; indices: ArrayLike<number> } | null> {
		if (body?.mesh) {
			const ranged = partRangeMesh(body.mesh, id);
			if (ranged?.indices?.length) return ranged;
			const sliced = featureMesh(body.mesh, coveredFeatureIds(document.features || [], document.bodies || [], id));
			if (sliced?.indices?.length) return sliced;
		}
		const recipe = ghostRecipe(document, id);
		if (!recipe) return null;
		const result = await buildBody(document.id || 'part', id, recipe, false);
		const built = result.bodies?.[0];
		return built?.indices?.length ? built : null;
	}

	async deliverExport(filename: string, data: BlobPart, mime: string, pending: Promise<ExportChoice>) {
		const saved = await finishExport(filename, data, mime, await pending);
		if (saved === 'cancel') return;
		this.error = '';
		this.status = saved === 'download' ? `Downloaded ${filename}.` : `Exported ${filename}.`;
	}

	async deliverDriveExport(filename: string, data: BlobPart, mime: string, pending: Promise<string | 'cancel'>) {
		const access = await pending;
		if (access === 'cancel') return;
		const folder = driveFolderFor(this.document?.id || '');
		await writeDriveBytes(folder, filename, data, mime);
		this.error = '';
		this.status = `Exported ${filename} to ${this.driveWhere(folder)}.`;
	}

	async cancelExport(pending: Promise<ExportChoice>) {
		await dropExport(await pending);
	}

	async download(kind: string) {
		if (!this.document) return;
		const spec = exportSpec(kind);
		const filename = `${this.document.name || 'Part'}${spec.extension}`;
		if (knownHome(this.document.id) === 'drive') {
			const pending = beginDriveAccess();
			try {
				const text = await this.documentText(this.document.id, kind);
				await this.deliverDriveExport(filename, text, spec.mime, pending);
			} catch (error) {
				this.error = (error as Error).message;
			}
			return;
		}
		const pending = beginExport(this.document.id, filename, spec);
		try {
			const text = await this.documentText(this.document.id, kind);
			await this.deliverExport(filename, text, spec.mime, pending);
		} catch (error) {
			await this.cancelExport(pending);
			this.error = (error as Error).message;
		}
	}
}

function exportSpec(kind: string): ExportKind {
	if (kind === 'stl') return { description: 'STL', mime: 'model/stl', extension: '.stl' };
	if (kind === 'step') return { description: 'STEP', mime: 'model/step', extension: '.step' };
	return { description: 'Text', mime: 'text/plain', extension: '.txt' };
}

const featureParameterFields = ['distance', 'radius', 'width', 'depth', 'height', 'inner', 'sides', 'pitch', 'x', 'y', 'z', 'rx', 'ry', 'rz', 'thickness', 'spacing', 'wall'] as const;
const featureReferenceFields = ['edge', 'face', 'until', 'sketch', 'guide', 'profile', 'feature', 'target', 'tool', 'folder'] as const;

function prefixToken(instanceId: string, value?: string): string | undefined {
	if (!value) return value;
	const prefix = `${instanceId}:`;
	return value.startsWith(prefix) ? value : `${prefix}${value}`;
}

/** A copy of one inserted feature whose ids match the solids drawn in the assembly. */
function prefixFeature(feature: Feature, instanceId: string): Feature {
	const next: Feature = { ...feature, id: prefixToken(instanceId, feature.id) || feature.id };
	for (const key of featureParameterFields) {
		const value = next[key];
		if (typeof value === 'string') next[key] = prefixToken(instanceId, value);
	}
	for (const key of featureReferenceFields) {
		const value = next[key];
		if (typeof value === 'string') next[key] = prefixToken(instanceId, value);
	}
	if (next.tools) next.tools = next.tools.map((id) => prefixToken(instanceId, id) || id);
	if (next.sketches) next.sketches = next.sketches.map((id) => prefixToken(instanceId, id) || id);
	if (next.edges) next.edges = next.edges.map((edge) => ({ ...edge, amount: prefixToken(instanceId, edge.amount) || edge.amount }));
	if (next.bends) next.bends = next.bends.map((bend) => ({
		...bend,
		at: prefixToken(instanceId, bend.at) || bend.at,
		angle: prefixToken(instanceId, bend.angle) || bend.angle,
		radius: prefixToken(instanceId, bend.radius) || bend.radius,
	}));
	return next;
}

function prefixMesh(mesh: Body['mesh'], instanceId: string): Body['mesh'] {
	if (!mesh) return mesh;
	const mark = (id: string) => !id || id.startsWith(`${instanceId}:`) ? id : `${instanceId}:${id}`;
	return {
		...mesh,
		groups: mesh.groups?.map((group) => ({ ...group, id: mark(String(group.id || '')) })),
		parts: mesh.parts?.map((part) => ({ ...part, id: mark(String(part.id || '')) })),
	};
}

function nextPartLabel(assembly: CadDocument): string {
	const names = new Set((assembly.instances || []).map((item) => (item.name || '').trim().toLowerCase()));
	const taken = (label: string) => names.has(label.toLowerCase()) || names.has(`${assembly.name} - ${label}`.trim().toLowerCase());
	if (!taken('Part')) return 'Part';
	let number = 2;
	while (taken(`Part ${number}`)) number += 1;
	return `Part ${number}`;
}

function bodyHolding(features: Feature[], bodies: Body[], id: string): Body | undefined {
	const direct = bodies.find((item) => item.id === id || (item.features || []).includes(id));
	if (direct) return direct;
	const parents = featureParents(features, bodies);
	const seen = new Set<string>();
	let cursor = id;
	while (cursor && !seen.has(cursor)) {
		seen.add(cursor);
		const owner = bodies.find((item) => (item.features || []).includes(cursor));
		if (owner) return owner;
		cursor = parents.get(cursor) || '';
	}
	return undefined;
}

function coveredFeatureIds(features: Feature[], bodies: Body[], id: string): string[] {
	const tree = partTree({ features, bodies });
	const out: string[] = [];
	const walk = (node: string) => {
		if (!node || out.includes(node)) return;
		out.push(node);
		for (const child of tree.children.get(node) || []) walk(child);
	};
	walk(id);
	return out;
}

function featureMesh(mesh: NonNullable<Body['mesh']>, ids: string[]) {
	return groupGhost(mesh, ids, {});
}

function placeMesh(mesh: { positions: ArrayLike<number>; indices: ArrayLike<number> }, placement: { x: number; y: number; z: number; rx: number; ry: number; rz: number }) {
	const matrix = placementMatrix(placement);
	const positions = Array.from(mesh.positions);
	for (let index = 0; index < positions.length; index += 3) {
		const x = positions[index];
		const y = positions[index + 1];
		const z = positions[index + 2];
		positions[index] = matrix[0] * x + matrix[1] * y + matrix[2] * z + matrix[3];
		positions[index + 1] = matrix[4] * x + matrix[5] * y + matrix[6] * z + matrix[7];
		positions[index + 2] = matrix[8] * x + matrix[9] * y + matrix[10] * z + matrix[11];
	}
	return { positions, indices: Array.from(mesh.indices) };
}

function joinPlaced(bodies: Body[], placement: { x: number; y: number; z: number; rx: number; ry: number; rz: number }) {
	const positions: number[] = [];
	const indices: number[] = [];
	for (const body of bodies) {
		if (!body.mesh?.indices?.length) continue;
		const placed = placeMesh(body.mesh, composePlacements(placement, body.placement));
		const offset = positions.length / 3;
		positions.push(...placed.positions);
		for (const index of placed.indices) indices.push(index + offset);
	}
	return indices.length ? { positions, indices } : null;
}

function meshToStl(name: string, mesh: { positions: number[]; indices: number[] }): string {
	const solid = name.replace(/[^A-Za-z0-9_-]/g, '') || 'part';
	const lines = [`solid ${solid}`];
	const { positions, indices } = mesh;
	for (let index = 0; index < indices.length; index += 3) {
		const a = indices[index] * 3;
		const b = indices[index + 1] * 3;
		const c = indices[index + 2] * 3;
		const ux = positions[b] - positions[a];
		const uy = positions[b + 1] - positions[a + 1];
		const uz = positions[b + 2] - positions[a + 2];
		const vx = positions[c] - positions[a];
		const vy = positions[c + 1] - positions[a + 1];
		const vz = positions[c + 2] - positions[a + 2];
		let nx = uy * vz - uz * vy;
		let ny = uz * vx - ux * vz;
		let nz = ux * vy - uy * vx;
		const length = Math.hypot(nx, ny, nz) || 1;
		nx /= length;
		ny /= length;
		nz /= length;
		lines.push(`  facet normal ${nx} ${ny} ${nz}`);
		lines.push('    outer loop');
		lines.push(`      vertex ${positions[a]} ${positions[a + 1]} ${positions[a + 2]}`);
		lines.push(`      vertex ${positions[b]} ${positions[b + 1]} ${positions[b + 2]}`);
		lines.push(`      vertex ${positions[c]} ${positions[c + 1]} ${positions[c + 2]}`);
		lines.push('    endloop');
		lines.push('  endfacet');
	}
	lines.push(`endsolid ${solid}`);
	return lines.join('\n');
}

/**
 * A full reply carries every body, so a body or feature it lacks was deleted.
 * A partial reply (parameter, sketch, or placement edits) only carries the bodies that changed.
 */
function adoptEdit(local: CadDocument, remote: CadDocument, full = false): CadDocument {
	const remoteBodies = remote.bodies || [];
	const localById = new Map((local.bodies || []).map((body) => [body.id, body]));
	const withMesh = (incoming: Body) => {
		const previous = localById.get(incoming.id);
		if (incoming.mesh?.indices?.length || !previous?.mesh?.indices?.length) return incoming;
		if (full && incoming.hash && previous.hash && incoming.hash !== previous.hash) return incoming;
		return { ...incoming, mesh: previous.mesh, hash: incoming.hash || previous.hash };
	};
	if (full) {
		return withoutOmitted(remote, {
			...local,
			...remote,
			parameters: remote.parameters || local.parameters,
			features: remote.features || [],
			bodies: remoteBodies.map(withMesh),
			instances: keepInstances(local, remote),
			mesh: remote.mesh?.indices?.length ? remote.mesh : (local.mesh?.indices?.length ? local.mesh : remote.mesh || { positions: [], indices: [], groups: [] }),
		});
	}
	const remoteById = new Map(remoteBodies.map((body) => [body.id, body]));
	const liveFeatures = new Set((remote.features || local.features || []).map((feature) => feature.id));
	const seen = new Set<string>();
	const bodies: Body[] = [];
	for (const previous of local.bodies || []) {
		seen.add(previous.id);
		const incoming = remoteById.get(previous.id);
		if (incoming) bodies.push(withMesh(incoming));
		else if (!previous.features.length || previous.features.some((id) => liveFeatures.has(id))) bodies.push(previous);
	}
	for (const incoming of remoteBodies) {
		if (!seen.has(incoming.id)) bodies.push(incoming);
	}
	return withoutOmitted(remote, {
		...local,
		...remote,
		parameters: remote.parameters || local.parameters,
		features: remote.features || local.features,
		bodies,
		instances: keepInstances(local, remote),
		mesh: remote.mesh?.indices?.length ? remote.mesh : local.mesh,
	});
}

/** A reply can list an inserted part with an empty mesh. Keep the triangles already on screen. */
function keepInstances(local: CadDocument, remote: CadDocument) {
	if (!remote.instances) return local.instances;
	const previousById = new Map((local.instances || []).map((instance) => [instance.id, instance]));
	return remote.instances.map((incoming) => {
		const previous = previousById.get(incoming.id);
		const previousBodies = new Map((previous?.bodies || []).map((body) => [body.id, body]));
		return {
			...incoming,
			bodies: (incoming.bodies || []).map((body) => {
				if (body.mesh?.indices?.length) return body;
				const kept = previousBodies.get(body.id);
				return kept?.mesh?.indices?.length ? { ...body, mesh: kept.mesh } : body;
			}),
		};
	});
}

/** A cleared rollback or the last solid constraint is deleted, so the response leaves the key out. Spreading the local document would keep the old mark. */
function withoutOmitted(remote: CadDocument, merged: CadDocument): CadDocument {
	const next = { ...merged };
	if (remote.rollback === undefined) delete next.rollback;
	if (remote.constraints === undefined) delete next.constraints;
	return next;
}

function named<T extends { name?: string }>(item: T, name: string): T {
	const next = { ...item };
	if (name) next.name = name;
	else delete next.name;
	return next;
}

function namedFolder(feature: Feature, folder: string): Feature {
	const next = { ...feature };
	if (folder) next.folder = folder;
	else delete next.folder;
	return next;
}

function configurationRows(document: CadDocument): ConfigurationRow[] {
	return (document.configurations?.rows || []).map((row) => ({ id: row.id, name: row.name, values: { ...row.values } }));
}

function nextConfigurationId(rows: ConfigurationRow[]): string {
	let number = rows.length + 1;
	while (rows.some((row) => row.id === `config-${number}`)) number += 1;
	return `config-${number}`;
}

function posedDocument(document: CadDocument, featureId: string, x: number, y: number, z: number, spin: { rx?: number; ry?: number; rz?: number }, pivot?: { x: number; y: number; z: number } | null): CadDocument {
	const feature = document.features.find((item) => item.id === featureId);
	if (feature && isGroupFeature(feature)) return moveGroup(document, featureId, { x, y, z, rx: spin.rx, ry: spin.ry, rz: spin.rz }, pivot);
	const read = (axis: 'x' | 'y' | 'z' | 'rx' | 'ry' | 'rz') => Number(document.parameters[`${featureId}.${axis}`]) || 0;
	const current = { x: read('x'), y: read('y'), z: read('z'), rx: read('rx'), ry: read('ry'), rz: read('rz') };
	const pose = settledPose(current, {
		x,
		y,
		z,
		rx: Number.isFinite(spin.rx) ? spin.rx : current.rx,
		ry: Number.isFinite(spin.ry) ? spin.ry : current.ry,
		rz: Number.isFinite(spin.rz) ? spin.rz : current.rz,
	}, pivot);
	const turned = (['rx', 'ry', 'rz'] as const).filter((axis) => Number.isFinite(spin[axis]));
	const features = document.features.map((item) => {
		if (item.id === featureId) return {
			...item,
			x: `${item.id}.x`,
			y: `${item.id}.y`,
			z: `${item.id}.z`,
			...Object.fromEntries(turned.map((axis) => [axis, `${item.id}.${axis}`])),
		};
		if ((item.type === 'fillet' || item.type === 'chamfer') && item.edges) return { ...item, edges: item.edges.map((edge) => ({ ...edge, at: [...edge.at] as [number, number, number], along: [...edge.along] as [number, number, number] })) };
		return item;
	});
	followTrims(features, [featureId], {
		x: pose.x - current.x,
		y: pose.y - current.y,
		z: pose.z - current.z,
		rx: pose.rx - current.rx,
		ry: pose.ry - current.ry,
		rz: pose.rz - current.rz,
	}, pivot);
	const parameters = {
		...document.parameters,
		[`${featureId}.x`]: roundMeasure(pose.x),
		[`${featureId}.y`]: roundMeasure(pose.y),
		[`${featureId}.z`]: roundMeasure(pose.z),
		...Object.fromEntries(turned.map((axis) => [`${featureId}.${axis}`, roundMeasure(pose[axis])])),
	};
	return { ...document, features, parameters };
}

/** Read a .cad.json body. An empty or broken file is not a part. */
function cadFileJson(text: string): { name?: string; document?: { name?: string } } {
	try {
		return JSON.parse(text);
	} catch {
		throw new Error('That file is not a Cad part.');
	}
}

function openTabsKey(userId: string) {
	return `cad-open-tabs:${userId || 'guest'}`;
}

function readOpenTabs(userId: string): { tabs: { id: string; name: string }[]; active: string } | null {
	try {
		const raw = localStorage.getItem(openTabsKey(userId));
		if (raw == null) return null;
		const parsed = JSON.parse(raw);
		if (!parsed || !Array.isArray(parsed.tabs)) return { tabs: [], active: '' };
		const tabs = parsed.tabs
			.filter((tab: { id?: unknown; name?: unknown }) => tab && typeof tab.id === 'string' && tab.id)
			.map((tab: { id: string; name?: unknown }) => ({ id: tab.id, name: typeof tab.name === 'string' && tab.name ? tab.name : 'Part' }));
		const active = typeof parsed.active === 'string' && tabs.some((tab: { id: string }) => tab.id === parsed.active) ? parsed.active : '';
		return { tabs, active };
	} catch {
		return { tabs: [], active: '' };
	}
}

function writeOpenTabs(userId: string, tabs: { id: string; name: string }[], active: string) {
	try {
		localStorage.setItem(openTabsKey(userId), JSON.stringify({ tabs, active }));
	} catch {
		// A private window can refuse storage. The parts stay open for this visit.
	}
}

/** True until this browser has been asked to keep the welcome hidden. */
function welcomeShown(): boolean {
	try {
		return localStorage.getItem('cad-welcome') !== 'off';
	} catch {
		return true;
	}
}

function readRecent(): { id: string; name: string }[] {
	try {
		const parsed = JSON.parse(localStorage.getItem('cad-recent') || '[]');
		if (!Array.isArray(parsed)) return [];
		return parsed.filter((item) => item && typeof item.id === 'string' && typeof item.name === 'string').slice(0, 10);
	} catch {
		return [];
	}
}

function rememberRecent(id: string, name: string): { id: string; name: string }[] {
	const next = [{ id, name }, ...readRecent().filter((item) => item.id !== id)].slice(0, 10);
	localStorage.setItem('cad-recent', JSON.stringify(next));
	return next;
}

function forgetRecent(id: string): { id: string; name: string }[] {
	const next = readRecent().filter((item) => item.id !== id);
	localStorage.setItem('cad-recent', JSON.stringify(next));
	return next;
}

const partialOps = ['set', 'sketch', 'pull', 'place'];

const dockItems = ['parts', 'orientation', 'properties', 'section', 'help'];
const panelNames: Record<string, string> = { parts: 'parts', orientation: 'orientation', properties: 'properties', section: 'section', help: 'help' };
const dockBase = { left: 240, right: 280 };
const viewFloor = 560;

type Layout = { left: string[]; right: string[]; hidden: string[]; leftWidth: number; rightWidth: number; heights: Record<string, number> };

function dockWidth(width: number, side: 'left' | 'right'): number {
	const base = dockBase[side];
	return Math.round(Math.min(Math.max(width, base), base * 2));
}

const PANEL_MIN = 64;
const PANEL_MAX = 4000;

function flexPanel(id: string): boolean {
	return id === 'parts' || id === 'properties' || id === 'help';
}

function clampPanelHeight(height: number): number {
	if (!Number.isFinite(height)) return PANEL_MIN;
	return Math.round(Math.min(Math.max(height, PANEL_MIN), PANEL_MAX));
}

function readPanelHeights(saved: unknown): Record<string, number> {
	const heights: Record<string, number> = {};
	if (!saved || typeof saved !== 'object') return heights;
	for (const id of dockItems) {
		const value = Number((saved as Record<string, unknown>)[id]);
		if (!Number.isFinite(value) || value <= 0) continue;
		heights[id] = clampPanelHeight(value);
	}
	return heights;
}

/** Parts, properties, and help use leftover space until a height is set. The bottom one keeps filling the column. */
function panelFills(id: string, visible: string[], heights: Record<string, number>): boolean {
	if (!flexPanel(id)) return false;
	if (!Number(heights[id])) return true;
	return visible[visible.length - 1] === id;
}

function shownPanelHeight(id: string, visible: string[], heights: Record<string, number>): number {
	const height = Number(heights[id]) || 0;
	if (!height || panelFills(id, visible, heights)) return 0;
	return height;
}

function openPanelLimit(dock: HTMLElement, panel: HTMLElement, visible: string[], heights: Record<string, number>): number {
	const panels = [...dock.querySelectorAll(':scope > .panel')] as HTMLElement[];
	let reserved = dock.querySelectorAll(':scope > .splitter').length;
	for (const item of panels) {
		if (item === panel) continue;
		const itemId = item.dataset.panel || '';
		reserved += panelFills(itemId, visible, heights) ? PANEL_MIN : item.offsetHeight;
	}
	return Math.max(PANEL_MIN, Math.floor(dock.clientHeight - reserved));
}

function paintPanel(panel: HTMLElement, height: number) {
	panel.classList.add('set');
	panel.style.setProperty('--panel-height', `${Math.round(height)}px`);
}

function handleCursor(handle: HTMLElement): string {
	return handle.classList.contains('splitter') ? 'row-resize' : 'col-resize';
}

function readLayout(): Layout {
	const fallback: Layout = { left: ['parts'], right: ['orientation', 'properties', 'section', 'help'], hidden: ['section', 'help'], leftWidth: dockBase.left, rightWidth: dockBase.right, heights: {} };
	try {
		const saved = JSON.parse(localStorage.getItem('cad-layout') || 'null');
		if (!saved || !Array.isArray(saved.left) || !Array.isArray(saved.right)) return fallback;
		const left = saved.left.filter((id: unknown) => typeof id === 'string' && dockItems.includes(id));
		const right = saved.right.filter((id: unknown) => typeof id === 'string' && dockItems.includes(id) && !left.includes(id));
		const hidden = Array.isArray(saved.hidden) ? saved.hidden.filter((id: unknown) => typeof id === 'string' && ['left', 'right', 'messages', ...dockItems].includes(id)) : [];
		const placed = new Set([...left, ...right]);
		for (const id of dockItems) {
			if (placed.has(id)) continue;
			if (id === 'parts') left.push(id);
			else if (id === 'orientation') right.unshift(id);
			else right.push(id);
			if (id === 'section' || id === 'help') hidden.push(id);
		}
		return {
			left,
			right,
			hidden,
			leftWidth: dockWidth(Number(saved.leftWidth) || fallback.leftWidth, 'left'),
			rightWidth: dockWidth(Number(saved.rightWidth) || fallback.rightWidth, 'right'),
			heights: readPanelHeights(saved.heights),
		};
	} catch {
		return fallback;
	}
}

function writeLayout(layout: Layout) {
	localStorage.setItem('cad-layout', JSON.stringify(layout));
}

const toolbarIds = new Set(toolbarItemIds());

type ToolbarPrefs = { order: string[]; usage: Record<string, number>; frequent: boolean };

/** Puts a group the saved order has not seen yet where it sits in the default order. */
function tidyToolOrder(order: unknown): string[] {
	const labels = toolbarLabels();
	const given = Array.isArray(order) ? order.filter((label) => typeof label === 'string' && labels.includes(label)) : [];
	labels.forEach((label, index) => {

		if (given.includes(label)) return;

		const earlier = labels.slice(0, index).reverse().find((item) => given.includes(item));
		const at = earlier ? given.indexOf(earlier) + 1 : 0;
		given.splice(at, 0, label);
	});
	return given;
}

function readToolbar(): ToolbarPrefs {
	const fallback: ToolbarPrefs = { order: toolbarLabels(), usage: {}, frequent: false };
	try {
		const saved = JSON.parse(localStorage.getItem('cad-toolbar') || 'null');
		if (!saved || typeof saved !== 'object') return fallback;
		const usage: Record<string, number> = {};
		if (saved.usage && typeof saved.usage === 'object') {
			Object.entries(saved.usage).forEach(([id, count]) => {
				if (toolbarIds.has(id) && typeof count === 'number' && count > 0) usage[id] = Math.round(count);
			});
		}
		const frequent = !!saved.frequent;
		let order = tidyToolOrder(saved.order);
		if (saved.layout !== 1) {
			order = settledOrder(order);
			writeToolbar({ order, usage, frequent });
		}
		if (order.join() === 'Sketch,Constraints,Solids,Modify,Compound,Tools') {
			order = toolbarLabels();
			writeToolbar({ order, usage, frequent });
		}
		return { order, usage, frequent };
	} catch {
		return fallback;
	}
}

/** The default order, when the saved one is that order with a newer group left on the end. */
function settledOrder(order: string[]): string[] {
	const labels = toolbarLabels();
	const last = order[order.length - 1];
	const rest = order.slice(0, -1).join();
	const without = labels.filter((label) => label !== last).join();

	if (rest !== without) return order;

	return labels;
}

function writeToolbar(prefs: ToolbarPrefs) {
	localStorage.setItem('cad-toolbar', JSON.stringify({ order: tidyToolOrder(prefs.order), usage: prefs.usage, frequent: !!prefs.frequent, layout: 1 }));
}

const panelIcons = {
	up: html`<svg viewBox="0 0 16 16"><path d="M8 12V4M4.5 7.5 8 4l3.5 3.5"/></svg>`,
	down: html`<svg viewBox="0 0 16 16"><path d="M8 4v8M4.5 8.5 8 12l3.5-3.5"/></svg>`,
	left: html`<svg viewBox="0 0 16 16"><path d="M10 3.5 5.5 8 10 12.5"/></svg>`,
	right: html`<svg viewBox="0 0 16 16"><path d="M6 3.5 10.5 8 6 12.5"/></svg>`,
	other: html`<svg viewBox="0 0 16 16"><path d="M2.5 5.5h10M10 3l2.5 2.5L10 8M13.5 10.5h-10M6 8l-2.5 2.5L6 13"/></svg>`,
	hide: html`<svg viewBox="0 0 16 16"><path d="M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8 12.1 12.5 8 12.5 1.5 8 1.5 8Z"/><circle cx="8" cy="8" r="2"/><path d="M2.5 13.5l11-11"/></svg>`,
};

function nameTaken(document: CadDocument, target: 'feature' | 'body' | 'folder' | 'instance', id: string, name: string): boolean {
	const wanted = name.trim().toLowerCase();
	if (!wanted) return false;
	const rows = [
		...document.features.map((feature) => ({ kind: 'feature' as const, id: feature.id, label: (feature.name || feature.id).trim() })),
		...(document.bodies || []).map((body) => ({ kind: 'body' as const, id: body.id, label: (body.name || body.id).trim() })),
		...(document.instances || []).map((instance) => ({ kind: 'instance' as const, id: instance.id, label: (instance.name || instance.id).trim() })),
		...(document.folders || []).map((folder) => ({ kind: 'folder' as const, id: folder.id, label: (folder.name || folder.id).trim() })),
	];
	return rows.some((row) => (row.kind !== target || row.id !== id) && row.label.toLowerCase() === wanted);
}

function dragBy(move: { axis?: string; dx?: number; dy?: number; dz?: number; turn?: number }): string {
	const signed = (value: number) => `${value > 0 ? '+' : ''}${value}`;
	if (move.axis === 'rx' || move.axis === 'rz') return Number.isFinite(move.turn) ? ` Dragged ${signed(move.turn as number)}°.` : '';
	const parts = [];
	if (Number.isFinite(move.dx) || Number.isFinite(move.dy)) parts.push(`${signed(move.dx || 0)}, ${signed(move.dy || 0)}`);
	if (Number.isFinite(move.dz) && move.dz) parts.push(`${signed(move.dz as number)} up`);
	return parts.length ? ` Dragged ${parts.join(', ')}.` : '';
}

function sketchGhost(sketch: Feature) {
	const base = sketch.plane === 'face' && sketch.frame ? sketch.frame : namedSketchFrame(sketch.plane);
	const origin = base.origin || [0, 0, 0];
	const map = (u: number, v: number) => [
		base.x[0] * u + base.y[0] * v,
		base.x[1] * u + base.y[1] * v,
		base.x[2] * u + base.y[2] * v,
	];
	const positions: number[] = [];
	const push = (a: number[], b: number[]) => { positions.push(...a, ...b); };
	const point = (id?: string) => sketch.points?.find((item) => item.id === id) || { x: 0, y: 0 };
	for (const entity of sketch.entities || []) {
		if (entity.type === 'line') push(map(point(entity.a).x, point(entity.a).y), map(point(entity.b).x, point(entity.b).y));
		if (entity.type === 'curve') {
			const samples = curveSamples((entity.points || []).map((id) => point(id)), 24);
			for (let index = 1; index < samples.length; index++) push(map(samples[index - 1].x, samples[index - 1].y), map(samples[index].x, samples[index].y));
		}
		if (entity.type === 'arc') {
			const samples = arcPath(point(entity.a), point(entity.b), entity.sagitta || 0, 32, entity.bias || 0);
			for (let index = 1; index < samples.length; index++) push(map(samples[index - 1].x, samples[index - 1].y), map(samples[index].x, samples[index].y));
		}
		if (entity.type === 'circle') {
			const center = point(entity.center);
			let previous: number[] | null = null;
			for (let step = 0; step <= 48; step++) {
				const angle = (Math.PI * 2 * step) / 48;
				const next = map(center.x + Math.cos(angle) * (entity.radius || 0), center.y + Math.sin(angle) * (entity.radius || 0));
				if (previous) push(previous, next);
				previous = next;
			}
		}
	}
	if (!positions.length) {
		push(map(-2, 0), map(2, 0));
		push(map(0, -2), map(0, 2));
	}
	return { positions, pivot: { x: origin[0] || 0, y: origin[1] || 0, z: origin[2] || 0 } };
}

function libraryFolders(folders: { id: string; name: string; parent?: string }[]): { id: string; name: string; parent: string; depth: number }[] {
	const known = new Set(folders.map((folder) => folder.id));
	const groups = new Map<string, { id: string; name: string; parent?: string }[]>();
	for (const folder of folders) {
		const parent = folder.parent && known.has(folder.parent) ? folder.parent : '';
		const list = groups.get(parent) || [];
		list.push(folder);
		groups.set(parent, list);
	}
	for (const list of groups.values()) list.sort((a, b) => a.name.localeCompare(b.name));
	const rows: { id: string; name: string; parent: string; depth: number }[] = [];
	const walk = (parent: string, depth: number) => {
		for (const folder of groups.get(parent) || []) {
			rows.push({ id: folder.id, name: folder.name, parent, depth });
			walk(folder.id, depth + 1);
		}
	};
	walk('', 0);
	return rows;
}

/** A mesh payload that did not restore any inserted solid should not hide the stored document. */
function assemblySolids(document: CadDocument): boolean {
	if (document?.kind !== 'assembly') return true;
	const instances = document.instances || [];
	const needed = instances.some((instance) => (instance.bodies || []).some((body) => (body.features || []).length > 0));
	if (!needed) return true;
	return instances.some((instance) => (instance.bodies || []).some((body) => !!body.mesh?.indices?.length));
}

function formatBytes(bytes?: number): string {
	if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return '';
	const text = (value: number) => value < 10 ? value.toFixed(1).replace(/\.0$/, '') : String(Math.round(value));
	if (bytes < 1024) return `${Math.round(bytes)} B`;
	const kb = bytes / 1024;
	if (kb < 1024) return `${text(kb)} KB`;
	return `${text(kb / 1024)} MB`;
}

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

function typingTarget(event: KeyboardEvent): boolean {
	return event.composedPath().some((node) => {
		if (!(node instanceof HTMLElement)) return false;
		const tag = node.tagName;
		return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || node.isContentEditable;
	});
}

function angleBetween(sketch: Feature, a: { a?: string; b?: string }, b: { a?: string; b?: string }) {
	const vector = (line: { a?: string; b?: string }) => {
		const start = sketch.points?.find((point) => point.id === line.a);
		const end = sketch.points?.find((point) => point.id === line.b);
		return { x: (end?.x || 0) - (start?.x || 0), y: (end?.y || 0) - (start?.y || 0) };
	};
	const first = vector(a);
	const second = vector(b);
	const degrees = Math.atan2(first.x * second.y - first.y * second.x, first.x * second.x + first.y * second.y) * (180 / Math.PI);
	return Math.abs(degrees);
}

if (!customElements.get('cad-workspace')) customElements.define('cad-workspace', CadWorkspace);
