import * as THREE from 'three';
import { gridPoint } from './view-scene';

/** One document's camera, so a refresh opens on the view you left. */
export type WorkspaceView = {
	position: [number, number, number];
	target: [number, number, number];
	up: [number, number, number];
	zoom: number;
	height: number;
};

export const viewStorageKey = 'cad-views';
export const viewKeep = 40;

export type ViewEntry = { id: string; view: WorkspaceView };

export function viewVec(value: unknown): [number, number, number] | null {
	if (!Array.isArray(value) || value.length !== 3) return null;
	const numbers = value.map(Number);

	if (numbers.some((n) => !Number.isFinite(n) || Math.abs(n) > 1e6)) return null;

	return [numbers[0], numbers[1], numbers[2]];
}

export function storedCamera(value: unknown): WorkspaceView | null {
	if (!value || typeof value !== 'object') return null;
	const raw = value as Partial<WorkspaceView>;
	const position = viewVec(raw.position);
	const target = viewVec(raw.target);
	const up = viewVec(raw.up);
	const zoom = Number(raw.zoom);
	const height = Number(raw.height);

	if (!position || !target || !up) return null;

	if (!Number.isFinite(zoom) || zoom < 1e-3 || zoom > 1e4) return null;

	if (!Number.isFinite(height) || height < 0 || height > 1e6) return null;

	const span = Math.hypot(position[0] - target[0], position[1] - target[1], position[2] - target[2]);

	if (span < 1e-4) return null;

	return { position, target, up, zoom, height };
}

export function readStoredViews(): ViewEntry[] {
	try {
		const parsed = JSON.parse(localStorage.getItem(viewStorageKey) || '[]');

		if (!Array.isArray(parsed)) return [];

		return parsed.flatMap((entry) => {
			if (!entry || typeof entry.id !== 'string' || !entry.id) return [];
			const view = storedCamera(entry.view);
			return view ? [{ id: entry.id, view }] : [];
		});
	} catch {
		return [];
	}
}

/** The view saved for this document, or null when it has never been framed. */
export function storedView(id: string): WorkspaceView | null {
	if (!id) return null;
	return readStoredViews().find((entry) => entry.id === id)?.view || null;
}

/** Remembers this document's view and drops the oldest ones past the cap. */
export function storeView(id: string, view: WorkspaceView): void {
	const clean = storedCamera(view);

	if (!id || !clean) return;

	const next = readStoredViews().filter((entry) => entry.id !== id);
	next.push({ id, view: clean });
	while (next.length > viewKeep) next.shift();
	try {
		localStorage.setItem(viewStorageKey, JSON.stringify(next));
	} catch {
		// A private window can refuse storage. The view still holds for this visit.
	}
}

export function trackpadPan(event) {
	if (event.deltaMode !== 0) return false;
	if (event.deltaX !== 0) return true;
	return Math.abs(event.deltaY) < 50;
}

export function groundReach(reach, box, matrix) {
	const xs = [box.min.x, box.max.x];
	const ys = [box.min.y, box.max.y];
	const zs = [box.min.z, box.max.z];
	for (const x of xs) {
		for (const y of ys) {
			for (const z of zs) {
				gridPoint.set(x, y, z).applyMatrix4(matrix);
				reach = Math.max(reach, Math.abs(gridPoint.x), Math.abs(gridPoint.z));
			}
		}
	}
	return reach;
}

export function viewOffset(name, distance) {
	const tilt = 0.001;
	const facing = {
		Front: [0, Math.PI / 2],
		Back: [Math.PI, Math.PI / 2],
		Right: [Math.PI / 2, Math.PI / 2],
		Left: [-Math.PI / 2, Math.PI / 2],
		Top: [0, tilt],
		Bottom: [0, Math.PI - tilt],
	};
	const angles = facing[name];
	if (!angles) return null;
	const [theta, phi] = angles;
	return new THREE.Vector3(
		distance * Math.sin(phi) * Math.sin(theta),
		distance * Math.cos(phi),
		distance * Math.sin(phi) * Math.cos(theta),
	);
}

/** The orientation cube, with CAD X, Y, and Z on the positive axes. */
export function compassScene() {
	const scene = new THREE.Scene();
	const cube = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.88, 0.88), [
		faceMaterial('Right', 'v'),
		faceMaterial('Left', 'v'),
		faceMaterial('Top', 'v'),
		faceMaterial('Bottom', 'h'),
		faceMaterial('Front', 'v'),
		faceMaterial('Back', 'v'),
	]);
	const edges = new THREE.LineSegments(new THREE.EdgesGeometry(cube.geometry), new THREE.LineBasicMaterial({ color: 0xf4f7fb }));
	edges.renderOrder = 2;
	scene.add(cube);
	scene.add(edges);
	// CAD (x, y, z) sits in the view as (x, z, -y), matching projectLocal.
	scene.add(compassAxis(new THREE.Vector3(1, 0, 0), 0xc45c4a, 'X'));
	scene.add(compassAxis(new THREE.Vector3(0, 0, -1), 0x7dcea0, 'Y'));
	scene.add(compassAxis(new THREE.Vector3(0, 1, 0), 0x6f8fbf, 'Z'));
	return scene;
}

/** One coloured CAD axis through the cube, with its letter at the positive tip. */
export function compassAxis(direction, color, name) {
	const group = new THREE.Group();
	const from = -0.52;
	const to = 0.7;
	const shaft = new THREE.Mesh(
		new THREE.CylinderGeometry(0.032, 0.032, to - from, 10),
		new THREE.MeshBasicMaterial({ color, depthTest: false }),
	);
	shaft.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.clone().normalize());
	shaft.position.copy(direction).multiplyScalar((from + to) / 2);
	shaft.renderOrder = 1;
	group.add(shaft);
	group.add(compassLabel(name, direction.clone().multiplyScalar(0.66)));
	return group;
}

/** A camera-facing letter at the positive end of a compass axis. */
export function compassLabel(name, position) {
	const canvas = document.createElement('canvas');
	canvas.width = 128;
	canvas.height = 128;
	const context = canvas.getContext('2d');
	context.clearRect(0, 0, 128, 128);
	context.font = '700 92px sans-serif';
	context.textAlign = 'center';
	context.textBaseline = 'middle';
	context.lineJoin = 'round';
	context.lineWidth = 14;
	context.strokeStyle = '#14161a';
	context.strokeText(name, 64, 68);
	context.fillStyle = '#f4f7fb';
	context.fillText(name, 64, 68);
	const texture = new THREE.CanvasTexture(canvas);
	texture.colorSpace = THREE.SRGBColorSpace;
	texture.generateMipmaps = false;
	texture.minFilter = THREE.LinearFilter;
	texture.magFilter = THREE.LinearFilter;
	const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, depthTest: false, transparent: true }));
	sprite.name = name;
	sprite.position.copy(position);
	sprite.scale.set(0.32, 0.32, 1);
	sprite.renderOrder = 3;
	return sprite;
}

export function faceMaterial(name, turn) {
	const canvas = document.createElement('canvas');
	canvas.width = 128;
	canvas.height = 128;
	const context = canvas.getContext('2d');
	context.fillStyle = '#d7dee8';
	context.fillRect(0, 0, 128, 128);
	context.strokeStyle = '#8d98a6';
	context.lineWidth = 8;
	context.strokeRect(4, 4, 120, 120);
	context.fillStyle = '#1b2128';
	context.font = '600 32px sans-serif';
	context.textAlign = 'center';
	context.textBaseline = 'middle';
	context.translate(64, 64);
	if (turn === 'h') context.scale(-1, 1);
	if (turn === 'v') context.scale(1, -1);
	context.fillText(name, 0, 0);
	const texture = new THREE.CanvasTexture(canvas);
	texture.colorSpace = THREE.SRGBColorSpace;
	texture.flipY = false;
	texture.generateMipmaps = false;
	texture.minFilter = THREE.LinearFilter;
	texture.magFilter = THREE.LinearFilter;
	return new THREE.MeshBasicMaterial({ map: texture, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
}
