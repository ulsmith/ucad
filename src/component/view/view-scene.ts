import * as THREE from 'three';
import { acceleratedRaycast, computeBoundsTree, disposeBoundsTree } from 'three-mesh-bvh';
import { roundMeasure } from '@/kernel/measure';
import { sceneColors } from '@/library/theme';

export const geometryPrototype = THREE.BufferGeometry.prototype as THREE.BufferGeometry & {
	computeBoundsTree?: (options?: { indirect?: boolean }) => void;
	disposeBoundsTree?: () => void;
};
geometryPrototype.computeBoundsTree = computeBoundsTree;
geometryPrototype.disposeBoundsTree = disposeBoundsTree;
THREE.Mesh.prototype.raycast = acceleratedRaycast;

export const lodGeometry = new THREE.BoxGeometry(1, 1, 1);
lodGeometry.userData.keep = true;
export const lodMaterial = new THREE.MeshBasicMaterial({ color: sceneColors().solid });
lodMaterial.userData.keep = true;
export const scratchMatrix = new THREE.Matrix4();
export const scratchWorld = new THREE.Matrix4();
export const scratchPoint = new THREE.Vector3();
export const compassOffset = new THREE.Vector3();
export const compassClear = new THREE.Color();
export const compassBox = 154;
export const compassDistance = 3.18;
export const turnStep = (15 * Math.PI) / 180;
export const nudgeStep = 48;
export const scratchSphere = new THREE.Sphere();
export const gridPoint = new THREE.Vector3();
export const gridBox = new THREE.Box3();
export const gridMatrix = new THREE.Matrix4();
export const gridWorld = new THREE.Matrix4();
export const hiddenMatrix = new THREE.Matrix4().makeScale(0, 0, 0);

export function meshGeometry(mesh) {
	const positions = Float32Array.from(mesh.positions);
	const indices = Uint32Array.from(mesh.indices);
	const geometry = new THREE.BufferGeometry();
	geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
	geometry.setIndex(new THREE.BufferAttribute(indices, 1));
	geometry.computeVertexNormals();
	geometry.computeBoundingSphere();
	const withTree = geometry as THREE.BufferGeometry & { computeBoundsTree?: (options?: { indirect?: boolean }) => void };
	try {
		// Indirect keeps the triangle order, so a hit still lands in the face group it was built with.
		withTree.computeBoundsTree?.({ indirect: true });
	} catch {
		// A mesh without a tree still raycasts triangle by triangle.
	}
	return geometry;
}

/** Free an object's own geometry and materials. Borrowed geometry stays with the solid it came from. */
export function disposeObject(object) {
	object.traverse((child) => {
		if (!child.userData?.borrow) releaseGeometry(child.geometry);
		const materials = Array.isArray(child.material) ? child.material : child.material ? [child.material] : [];
		for (const material of materials) {
			if (material.userData?.company && material.map) material.map.dispose();
			if (!material.userData?.keep) material.dispose();
		}
	});
}

/** The outline of a solid, built once and kept with that geometry. */
export function outlineGeometry(geometry) {

	if (!geometry) return null;

	if (!geometry.userData.outline) geometry.userData.outline = new THREE.EdgesGeometry(geometry, 20);

	return geometry.userData.outline;
}

/** Dispose a geometry and the outline kept with it, unless the geometry is marked to keep. */
export function releaseGeometry(geometry) {

	if (!geometry || geometry.userData?.keep) return;

	if (geometry.userData?.outline) {
		geometry.userData.outline.dispose();
		delete geometry.userData.outline;
	}
	geometry.disposeBoundsTree?.();
	geometry.dispose();
}

export function round(value) {
	return roundMeasure(value);
}

export function snapTo(value, step) {
	return Math.round(value / step) * step;
}
