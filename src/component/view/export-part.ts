import CustomHTMLElement from 'custom-web-component';
import { html } from 'lit-html';
import { apiText } from '@/service/Api';
import { beginDriveAccess, driveFolderFor, writeDriveBytes } from '@/service/drive';
import { beginExport, dropExport, finishExport, type ExportChoice } from '@/service/files';
import { apiConfigured, cloud, knownHome } from '@/service/mode';
import { buildBody, fuseStep } from '@/library/Kernel';
import { bodyFolder, featureParents, ghostRecipe, partRangeMesh } from '@/library/localShape';
import { composePlacements } from '@/kernel/placementMath';
import { Body, CadDocument, Instance } from '@/types/document';
import { exportSpec, bodyHolding, coveredFeatureIds, featureMesh, placeMesh, joinPlaced, meshToStl } from './workspace-lib';

/**
 * @view @component CadViewExport
 *
 * STL and STEP export.
 */
export class CadExport extends CustomHTMLElement {
	constructor() {
		super();
		this.setAttribute('data-component', 'CadViewExport');
		this.page = null;
	}

	static template() {
		return html`<style>:host { display: none; }</style>`;
	}

	async exportClicked(kind: string, scope: string, id: string) {
		const part = this.page.document as CadDocument | null;
		if (!part) return;
		const format = kind === 'step' ? 'step' : 'stl';
		const spec = exportSpec(format);
		const drivePending = knownHome(part.id) === 'drive' ? beginDriveAccess() : null;
		let pending: Promise<ExportChoice> | null = null;
		let sent = false;
		try {
			if (!this.page.isAssembly() && scope === 'part') {
				await this.page.download(format);
				return;
			}
			if (this.page.isAssembly() && scope === 'part') {
				const instance = this.page.ownerOf(id)?.instance;
				if (!instance) return;
				const name = instance.name || 'part';
				const filename = `${name}.${format}`;
				if (format === 'stl') {
					const mesh = joinPlaced(instance.bodies || [], instance.placement);
					if (!mesh?.indices?.length) {
						this.page.status = 'That has no solid to export.';
						return;
					}
					if (drivePending) await this.page.deliverDriveExport(filename, meshToStl(name, mesh), spec.mime, drivePending);
					else {
						pending = beginExport(instance.source || '', filename, spec, part.id);
						await this.page.deliverExport(filename, meshToStl(name, mesh), spec.mime, pending);
					}
				} else if (drivePending) {
					await this.page.deliverDriveExport(filename, await this.page.documentText(instance.source, 'step'), spec.mime, drivePending);
				} else {
					pending = beginExport(instance.source || '', filename, spec, part.id);
					await this.page.deliverExport(filename, await this.page.documentText(instance.source, 'step'), spec.mime, pending);
				}
				sent = true;
				return;
			}
			const name = this.page.stlName(scope, id);
			const source = this.page.ownerOf(id)?.instance.source || '';
			const filename = `${name}.${format}`;
			if (!drivePending) pending = beginExport(source, filename, spec, part.id);
			if (format === 'stl') {
				const mesh = await this.page.meshForStl(scope, id);
				if (!mesh?.indices?.length) {
					if (pending) await this.page.cancelExport(pending);
					pending = null;
					this.page.status = 'That has no solid to export.';
					return;
				}
				if (drivePending) await this.page.deliverDriveExport(filename, meshToStl(name, mesh), spec.mime, drivePending);
				else if (pending) await this.page.deliverExport(filename, meshToStl(name, mesh), spec.mime, pending);
			} else {
				const step = await this.page.stepFor(id);
				if (!step) {
					if (pending) await this.page.cancelExport(pending);
					pending = null;
					this.page.status = 'That has no solid to export.';
					return;
				}
				if (drivePending) await this.page.deliverDriveExport(filename, step, spec.mime, drivePending);
				else if (pending) await this.page.deliverExport(filename, step, spec.mime, pending);
			}
			sent = true;
		} catch (error) {
			if (pending && !sent) await this.page.cancelExport(pending);
			this.page.error = (error as Error).message;
		}
	}

	async documentText(id: string, kind: string): Promise<string> {
		if (!cloud() || !apiConfigured() || knownHome(id) === 'computer' || knownHome(id) === 'drive') {
			const { localText } = await import('@/service/localApi');
			return localText(id, kind, this.page.user?.guest || knownHome(id) === 'computer' || knownHome(id) === 'drive' ? 'guest' : 'account');
		}
		return apiText('/document/' + id + '/' + kind);
	}

	async stepFor(id: string): Promise<string> {
		const document = this.page.document as CadDocument | null;
		if (!document) return '';
		const owned = this.page.ownerOf(id);
		const view = owned ? this.page.partView(owned.instance) : document;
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
		const document = this.page.document as CadDocument | null;
		if (!document) return 'part';
		if (scope === 'assembly') return document.name || 'assembly';
		const owned = this.page.ownerOf(id);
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
		const document = this.page.document as CadDocument | null;
		if (!document) return null;
		if (this.page.isAssembly() && (scope === 'part' || scope === 'this')) {
			const owned = this.page.ownerOf(id) || (scope === 'part' ? { instance: this.page.linkedInstance() as Instance, local: '' } : null);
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
			const mesh = await this.page.featureSolid(this.page.partView(instance), owned.local, body);
			return mesh ? placeMesh(mesh, pose) : null;
		}
		if (scope === 'this') {
			if ((document.folders || []).some((folder) => folder.id === id)) {
				const grouped = (document.bodies || []).filter((body) => bodyFolder(body, document.features || []) === id);
				return joinPlaced(grouped, { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 });
			}
			const body = bodyHolding(document.features || [], document.bodies || [], id);
			if (body?.id === id && body.mesh) return placeMesh(body.mesh, body.placement);
			const mesh = await this.page.featureSolid(document, id, body);
			return mesh ? placeMesh(mesh, body?.placement || { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 }) : null;
		}
		return null;
	}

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
		this.page.error = '';
		this.page.status = saved === 'download' ? `Downloaded ${filename}.` : `Exported ${filename}.`;
	}

	async deliverDriveExport(filename: string, data: BlobPart, mime: string, pending: Promise<string | 'cancel'>) {
		const access = await pending;
		if (access === 'cancel') return;
		const folder = driveFolderFor(this.page.document?.id || '');
		await writeDriveBytes(folder, filename, data, mime);
		this.page.error = '';
		this.page.status = `Exported ${filename} to ${this.page.driveWhere(folder)}.`;
	}

	async cancelExport(pending: Promise<ExportChoice>) {
		await dropExport(await pending);
	}

	async download(kind: string) {
		if (!this.page.document) return;
		const spec = exportSpec(kind);
		const filename = `${this.page.document.name || 'Part'}${spec.extension}`;
		if (knownHome(this.page.document.id) === 'drive') {
			const pending = beginDriveAccess();
			try {
				const text = await this.page.documentText(this.page.document.id, kind);
				await this.page.deliverDriveExport(filename, text, spec.mime, pending);
			} catch (error) {
				this.page.error = (error as Error).message;
			}
			return;
		}
		const pending = beginExport(this.page.document.id, filename, spec);
		try {
			const text = await this.page.documentText(this.page.document.id, kind);
			await this.page.deliverExport(filename, text, spec.mime, pending);
		} catch (error) {
			await this.page.cancelExport(pending);
			this.page.error = (error as Error).message;
		}
	}
}

if (!customElements.get('cad-export')) customElements.define('cad-export', CadExport);
