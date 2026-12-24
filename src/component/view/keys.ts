import CustomHTMLElement from 'custom-web-component';
import { html } from 'lit-html';

import { typingTarget } from './workspace-lib';

/**
 * @view @component CadViewKeys
 *
 * Keyboard shortcuts for the CAD page.
 */
export class CadKeys extends CustomHTMLElement {
	constructor() {
		super();
		this.setAttribute('data-component', 'CadViewKeys');
		this.page = null;
	}

	static template() {
		return html`<style>:host { display: none; }</style>`;
	}

	/** Mark an arrow key as held while a number field is stepping. */
	hold(event: KeyboardEvent) {
		if ((event.key === 'ArrowUp' || event.key === 'ArrowDown') && typingTarget(event)) this.page.nudgeHeld = true;
	}

	nudge(event: KeyboardEvent) {
		this.hold(event);
		const chord = event.ctrlKey || event.metaKey;
		const key = event.key.toLowerCase();
		if (chord && key === 's') {
			event.preventDefault();
			if (event.shiftKey) this.page.beginSaveAs();
			else void this.page.saveFile();
			return;
		}
		if (this.page.chooser && !typingTarget(event)) {
			if (event.key === 'Enter' && this.page.libraryPick) {
				event.preventDefault();
				this.page.browserActivate();
				return;
			}
			if (event.key === 'Enter' && this.page.libraryFolder) {
				event.preventDefault();
				this.page.browseLibrary(String(this.page.libraryFolder));
				return;
			}
			if (event.key === 'Backspace' && this.page.shelf && !event.repeat) {
				event.preventDefault();
				this.page.upDirectory();
				return;
			}
		}
		if (!typingTarget(event)) {
			const key = event.key.toLowerCase();
			const chord = event.ctrlKey || event.metaKey;
			if (chord && key === 'z' && !event.shiftKey) {
				event.preventDefault();
				if (!event.repeat) {
					if (this.page.moveId) this.page.stopMove();
					void this.page.undo();
				}
				return;
			}
			if (chord && key === 'z' && event.shiftKey) {
				event.preventDefault();
				if (!event.repeat) {
					if (this.page.moveId) this.page.stopMove();
					void this.page.redo();
				}
				return;
			}
			if (chord && key === 'y') {
				event.preventDefault();
				if (!event.repeat) {
					if (this.page.moveId) this.page.stopMove();
					void this.page.redo();
				}
				return;
			}
			if (chord && key === 'h' && this.page.selected) {
				event.preventDefault();
				if (!event.repeat) this.page.toggleReveal(String(this.page.selected));
				return;
			}
			if (chord && key === 'c' && this.page.copySelection()) {
				event.preventDefault();
				return;
			}
			if (chord && key === 'v' && this.page.clip) {
				event.preventDefault();
				this.page.pasteSelection();
				return;
			}
			if (!chord && event.key === 'Delete' && this.page.selected && !event.repeat) {
				event.preventDefault();
				this.page.deleteSelection();
				return;
			}
		}
		if (event.key !== 'Escape') return;
		if (this.page.welcome) {
			event.preventDefault();
			this.page.dismissWelcome();

			return;
		}
		if (this.page.compoundPick) {
			event.preventDefault();
			this.page.endMode();

			return;
		}
		if (this.page.closeAsk) {
			event.preventDefault();
			if (typeof this.page.dismissCloseAsk === 'function') this.page.dismissCloseAsk();
			else this.page.closeAsk = '';
			return;
		}
		if (this.page.edgePick && !this.page.sketching) {
			event.preventDefault();
			this.page.stopEdge();
			this.page.status = this.page.kernelNote();
			return;
		}
		if (this.page.panelSheet) {
			event.preventDefault();
			this.page.panelSheet = '';
			return;
		}
		if (this.page.fileAsk) {
			event.preventDefault();
			this.page.fileAsk = '';
			this.page.inserting = false;
			this.page.importInsert = false;
			return;
		}
		if (this.page.chooser || this.page.naming) {
			event.preventDefault();
			if (this.page.chooser && this.page.libraryMenu) {
				this.page.libraryMenu = null;
				return;
			}
			if (this.page.chooser && this.page.libraryMode) {
				this.page.libraryMode = '';
				return;
			}
			this.page.chooser = false;
			this.page.naming = false;
			return;
		}
		if (this.page.drawer) {
			event.preventDefault();
			this.page.drawer = '';
			return;
		}
		if (this.page.measuring) {
			event.preventDefault();
			this.page.measuring = false;
			this.page.measurePoints = [];
			this.page.measureText = '';
			this.page.live = '';
			this.page.status = this.page.kernelNote();
			return;
		}
		if (this.page.moveId) {
			event.preventDefault();
			this.page.stopMove();
			this.page.status = this.page.kernelNote();
			return;
		}
		if (this.page.constraint) {
			event.preventDefault();
			this.page.constraint = '';
			this.page.tool = 'select';
			this.page.live = '';
			this.page.status = this.page.sketching ? this.page.sketchHint() : this.page.kernelNote();
			return;
		}
		if (this.page.tool && this.page.tool !== 'select') {
			event.preventDefault();
			this.page.setTool('select');
			return;
		}
		if (this.page.sketching) {
			event.preventDefault();
			this.page.finishSketch();
			return;
		}
		if (this.page.menu) {
			event.preventDefault();
			this.page.menu = '';
		}
	}

	/** After an arrow key is released, wait a moment and then commit the waiting move. */
	release(event: KeyboardEvent) {
		if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
		this.page.nudgeHeld = false;
		if (this.page.pendingPose) {
			clearTimeout(this.page.poseTimer);
			this.page.poseTimer = setTimeout(() => { void this.page.flushPose(); }, 500);
		}
		if (this.page.pendingPlacement) {
			clearTimeout(this.page.placementTimer);
			this.page.placementTimer = setTimeout(() => { void this.page.flushPlacement(); }, 500);
		}
	}
}

if (!customElements.get('cad-keys')) customElements.define('cad-keys', CadKeys);
