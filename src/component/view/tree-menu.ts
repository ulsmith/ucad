import CustomHTMLElement from 'custom-web-component';
import { html } from 'lit-html';
import { isMovableSolid, parentChain } from '@/library/localShape';
import { Body, Feature, Instance, Joint } from '@/types/document';
import { ContextItem, selectChoices } from '../common/context-menu';
import { Menu, Row, fastenedAlready } from './tree-lib';

/**
 * @view @component CadViewTreeMenu
 *
 * Rename, context menu, and tree actions.
 */
export class CadTreeMenu extends CustomHTMLElement {
	constructor() {
		super();
		this.setAttribute('data-component', 'CadViewTreeMenu');
		this.page = null;
	}

	static template() {
		return html`<style>:host { display: none; }</style>`;
	}

	beginRename(event: Event, row: Row) {
		event.preventDefault();
		event.stopPropagation();
		if (row.kind === 'item' || row.kind === 'constraint' || row.kind === 'member' || row.kind === 'joint') return;
		if (((this.page.instances || []) as Instance[]).some((item) => row.id.startsWith(`${item.id}:`))) return;
		this.page.editing = row.id;
		this.page.editKind = row.kind;
		this.page.menu = null;
		this.page.updateTemplate();
	}

	onNameKey(event: KeyboardEvent) {
		if (event.key === 'Enter') {
			event.preventDefault();
			(event.target as HTMLInputElement).blur();
		}
		if (event.key === 'Escape') {
			this.page.editing = '';
			this.page.updateTemplate();
		}
	}

	commitName(event: FocusEvent) {
		const id = this.page.editing;
		const kind = this.page.editKind;
		if (!id) return;
		this.page.editing = '';
		const name = (event.target as HTMLInputElement).value.trim();
		this.page.dispatchEvent(new CustomEvent('rename', { detail: { kind, id, name }, bubbles: true }));
	}

	openMenu(event: MouseEvent, kind: string, id: string) {
		event.preventDefault();
		event.stopPropagation();
		if (id) {
			const keep = (this.page.picked || []).includes(id);
			if (!keep) this.page.picked = [id];
			this.page.dispatchEvent(new CustomEvent('select', { detail: { id, keep }, bubbles: true }));
		}
		this.page.menu = { x: event.clientX, y: event.clientY, kind, id } as Menu;
		this.page.updateTemplate();
	}

	shutMenu() {
		this.page.menu = null;
		this.page.updateTemplate();
	}

	menuItems(): ContextItem[] {
		const menu = this.page.menu as Menu | null;
		if (!menu) return [];
		const paste = { id: 'paste', label: 'Paste', hint: 'Ctrl+V', disabled: !this.page.clip };
		const hidden = (id: string): ContextItem => ({ id: 'hide', label: this.page.rowEyeHidden(id) ? 'Show' : 'Hide', hint: 'Ctrl+H', disabled: this.page.rowLocked(id) });
		const nested = ((this.page.instances || []) as Instance[]).find((item) => menu.id.startsWith(`${item.id}:`));
		if (nested) return [hidden(menu.id), { id: 'open-source', label: 'Open part' }];
		const compound: ContextItem[] = [
			{ id: 'merge', label: 'Merge', disabled: this.page.combineIds().length < 1 },
			{ id: 'diff', label: 'Diff', disabled: this.page.combineIds().length < 1 },
			{ id: 'intersect', label: 'Intersect', disabled: this.page.combineIds().length < 1 },
		];
		if (menu.kind === 'feature') {
			const feature = this.page.featureAt(menu.id);
			const selects = this.page.selectItems(menu.id);
			const items: ContextItem[] = [...selects, { id: 'rename', label: 'Rename' }, { id: 'copy', label: 'Copy', hint: 'Ctrl+C' }, { id: 'save-part', label: 'Save as part' }, { ...paste }, ...compound];
		if (feature?.type === 'sketch') {
			items.splice(selects.length, 0, { id: 'sketch-start', label: 'Sketch start' }, { id: 'drag', label: 'Move', disabled: this.page.rowHidden(feature.id) });
			items.push(
				{ id: 'extrude', label: 'Extrude' },
				{ id: 'both', label: 'Extrude both ways' },
				{ id: 'until', label: 'Extrude to face' },
				{ id: 'loft', label: 'Loft' },
			);
		}
			if (feature && isMovableSolid(feature.type)) items.push({ id: 'drag', label: 'Move', disabled: this.page.rowHidden(feature.id) });
			items.push(
				{ id: 'mute', label: ((this.page.muted || []) as string[]).includes(menu.id) ? 'Unmute' : 'Mute' },
				{ id: 'rollback', label: 'Roll back to here', disabled: this.page.rollback === menu.id },
			);
			if (this.page.rollback) items.push({ id: 'rollend', label: 'Roll to the end' });
			items.push(hidden(menu.id), { id: 'delete', label: 'Delete', hint: 'Del' });
			for (const folder of this.page.foldersAt(menu.id)) items.push({ id: `move:${folder.id}`, label: `Move to ${folder.name}` });
			if (feature?.folder) items.push({ id: 'move:', label: 'Move to top' });
			items.push(...this.page.exportChoices());
			return items;
		}
		if (menu.kind === 'item') return [...compound, hidden(menu.id), { id: 'delete', label: 'Delete', hint: 'Del' }];
		if (menu.kind === 'constraint') return [{ id: 'delete', label: 'Delete', hint: 'Del' }];
		if (menu.kind === 'folder') return [{ id: 'rename', label: 'Rename' }, paste, hidden(menu.id), { id: 'delete', label: 'Delete', hint: 'Del' }, ...this.page.exportChoices()];
		if (menu.kind === 'body') {
			const shape = this.page.movableShape(menu.id);
			const items: ContextItem[] = [...this.page.selectItems(menu.id), { id: 'rename', label: 'Rename' }, { id: 'copy', label: 'Copy', hint: 'Ctrl+C' }, { id: 'save-part', label: 'Save as part' }, { ...paste }, ...compound];
			if (shape) items.push({ id: 'drag', label: 'Move', disabled: this.page.rowHidden(shape) });
			items.push(hidden(menu.id), { id: 'delete', label: 'Delete', hint: 'Del' }, ...this.page.exportChoices());
			return items;
		}
		if (menu.kind === 'member') return [];
		if (menu.kind === 'joint') return [{ id: 'unfasten', label: 'Delete', hint: 'Del' }];
		if (menu.kind === 'instance') {
			const instances = (this.page.instances || []) as Instance[];
			const joints = (this.page.joints || []) as Joint[];
			const instance = instances.find((item) => item.id === menu.id);
			const known = Number((this.page.sources || {})[instance?.source || ''] || 0);
			const stale = !!instance && known > 0 && known !== instance.version;
			const picked = ((this.page.picked || []) as string[]).filter((id) => instances.some((item) => item.id === id));
			const other = picked.find((id) => id !== menu.id);
			const held = (id: string) => fastenedAlready(joints, menu.id, id);
			const fasten = other && !held(other)
				? [{ id: 'fasten', label: `Fasten to ${instances.find((item) => item.id === other)?.name || other}` }]
				: instances.filter((item) => item.id !== menu.id && !held(item.id)).map((item) => ({ id: `fasten:${item.id}`, label: `Fasten to ${item.name || item.id}` }));
			return [
				{ id: 'open-source', label: 'Open part' },
				{ id: 'update', label: 'Update', disabled: !stale },
				{ id: 'drag', label: 'Move' },
				...fasten,
				{ id: 'rename', label: 'Rename' },
				hidden(menu.id),
				{ id: 'delete', label: 'Delete', hint: 'Del' },
				...this.page.exportChoices(),
			];
		}
		if (this.page.assembly) return [{ id: 'new-part', label: 'New part' }, { id: 'insert', label: 'Insert part' }];
		const end = this.page.rollback ? [{ id: 'rollend', label: 'Roll to the end' }] : [];
		return [{ id: 'body', label: 'New body' }, ...end, paste];
	}

	exportChoices(): ContextItem[] {
		return [{
			id: 'export',
			label: 'Export',
			children: [
				{ id: 'export:stl', label: 'STL' },
				{ id: 'export:step', label: 'STEP' },
			],
		}];
	}

	act(action: string) {
		const menu = this.page.menu as Menu | null;
		this.page.menu = null;
		if (!menu) return;
		if (action.startsWith('select:')) {
			this.page.dispatchEvent(new CustomEvent('select', { detail: { id: action.slice(7) }, bubbles: true }));
		}
		if (action === 'rename') {
			this.page.editing = menu.id;
			this.page.editKind = menu.kind;
			this.page.updateTemplate();
			return;
		}
		if (action === 'copy') this.page.dispatchEvent(new CustomEvent('copy', { detail: { id: menu.id }, bubbles: true }));
		if (action === 'save-part') this.page.dispatchEvent(new CustomEvent('savepart', { detail: { id: menu.id }, bubbles: true }));
		if (action === 'drag') {
			const id = menu.kind === 'body' ? this.page.movableShape(menu.id) : menu.id;
			if (id) this.page.dispatchEvent(new CustomEvent('drag', { detail: { id }, bubbles: true }));
		}
		if (action === 'merge' || action === 'diff' || action === 'intersect') this.page.dispatchEvent(new CustomEvent('compound', { detail: { command: action }, bubbles: true }));
		if (action === 'sketch-start') this.page.dispatchEvent(new CustomEvent('sketchstart', { detail: { id: menu.id }, bubbles: true }));
		if (action === 'extrude' || action === 'both' || action === 'until' || action === 'loft') this.page.dispatchEvent(new CustomEvent('command', { detail: { command: action }, bubbles: true }));
		if (action === 'hide') this.page.dispatchEvent(new CustomEvent('reveal', { detail: { id: menu.id }, bubbles: true }));
		if (action === 'mute') this.page.dispatchEvent(new CustomEvent('mute', { detail: { id: menu.id }, bubbles: true }));
		if (action === 'rollback' || action === 'rollend') this.page.dispatchEvent(new CustomEvent('rollback', { detail: { id: action === 'rollend' ? '' : menu.id }, bubbles: true }));
		if (action === 'fasten' || action.startsWith('fasten:')) {
			const other = action === 'fasten'
				? ((this.page.picked || []) as string[]).find((id) => id !== menu.id && ((this.page.instances || []) as Instance[]).some((item) => item.id === id))
				: action.slice(7);
			if (other) this.page.dispatchEvent(new CustomEvent('fasten', { detail: { a: menu.id, b: other }, bubbles: true }));
		}
		if (action === 'unfasten') this.page.dispatchEvent(new CustomEvent('unfasten', { detail: { id: menu.id }, bubbles: true }));
		if (action === 'delete') {
			if (menu.kind === 'folder') this.page.dispatchEvent(new CustomEvent('remove', { detail: { target: 'folder', id: menu.id }, bubbles: true }));
			else if (menu.kind === 'instance') this.page.dispatchEvent(new CustomEvent('remove', { detail: { target: 'instance', id: menu.id }, bubbles: true }));
			else if (menu.kind === 'constraint') this.page.dispatchEvent(new CustomEvent('remove', { detail: { target: 'constraint', id: menu.id }, bubbles: true }));
			else this.page.dispatchEvent(new CustomEvent('remove', { detail: { target: menu.kind === 'body' ? 'body' : 'feature', id: menu.id }, bubbles: true }));
		}
		if (action === 'paste') {
			const into = menu.kind === 'body' || menu.kind === 'feature' ? menu.id : '';
			const folder = menu.kind === 'folder' ? menu.id : '';
			this.page.dispatchEvent(new CustomEvent('paste', { detail: { folder, into }, bubbles: true }));
		}
		if (action === 'body') this.page.dispatchEvent(new CustomEvent('newbody', { bubbles: true }));
		if (action === 'insert') this.page.dispatchEvent(new CustomEvent('insert', { bubbles: true }));
		if (action === 'new-part') this.page.dispatchEvent(new CustomEvent('newpart', { bubbles: true }));
		if (action === 'export:stl' || action === 'export:step') {
			const scope = menu.kind === 'body' || menu.kind === 'instance' ? 'part' : 'this';
			this.page.dispatchEvent(new CustomEvent('exportstl', { detail: { kind: action.slice(7), scope, id: menu.id }, bubbles: true }));
		}
		if (action === 'update') this.page.dispatchEvent(new CustomEvent('update', { detail: { id: menu.id }, bubbles: true }));
		if (action === 'open-source') {
			const instances = (this.page.instances || []) as Instance[];
			const instance = instances.find((item) => item.id === menu.id) || instances.find((item) => menu.id.startsWith(`${item.id}:`));
			if (instance) this.page.dispatchEvent(new CustomEvent('open', { detail: { id: instance.source }, bubbles: true }));
		}
		if (action.startsWith('move:')) this.page.dispatchEvent(new CustomEvent('file', { detail: { feature: menu.id, folder: action.slice(5) }, bubbles: true }));
		this.page.updateTemplate();
	}

	selectItems(id: string): ContextItem[] {
		const chain = parentChain((this.page.features || []) as Feature[], (this.page.bodies || []) as Body[], id);
		return selectChoices(chain, false);
	}
}

if (!customElements.get('cad-tree-menu')) customElements.define('cad-tree-menu', CadTreeMenu);
