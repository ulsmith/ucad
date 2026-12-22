/** @jest-environment jsdom */
import { expect, test } from '@jest/globals';
import * as THREE from 'three';
import { compassAxis, compassLabel, compassScene } from '@/component/view/view-camera-lib';

/** jsdom has no canvas painter. The compass only needs the calls to succeed. */
function stubCanvas() {
	HTMLCanvasElement.prototype.getContext = (() => {
		const context = new Proxy(
			{},
			{
				get() {
					return () => undefined;
				},
				set() {
					return true;
				},
			},
		);
		return context;
	}) as unknown as typeof HTMLCanvasElement.prototype.getContext;
}

test('the compass marks CAD X, Y, and Z on the positive axes', () => {
	stubCanvas();
	const scene = compassScene();
	const labels = new Map<string, THREE.Sprite>();
	const shafts = new Map<string, THREE.Mesh>();
	scene.traverse((child) => {
		if (child instanceof THREE.Sprite) labels.set(child.name, child);
		if (child instanceof THREE.Mesh && child.geometry instanceof THREE.CylinderGeometry) {
			shafts.set(child.parent?.children.find((item) => item instanceof THREE.Sprite)?.name || '', child);
		}
	});
	expect([...labels.keys()].sort()).toEqual(['X', 'Y', 'Z']);
	expect(labels.get('X')?.position.toArray()).toEqual([0.66, 0, 0]);
	expect(labels.get('Y')?.position.toArray()).toEqual([0, 0, -0.66]);
	expect(labels.get('Z')?.position.toArray()).toEqual([0, 0.66, 0]);
	expect(shafts.get('X')?.position.x).toBeCloseTo(0.09);
	expect(shafts.get('Y')?.position.z).toBeCloseTo(-0.09);
	expect(shafts.get('Z')?.position.y).toBeCloseTo(0.09);
	expect((scene.children.find((child) => child instanceof THREE.Mesh) as THREE.Mesh).geometry).toBeInstanceOf(THREE.BoxGeometry);
	expect(((scene.children.find((child) => child instanceof THREE.Mesh) as THREE.Mesh).geometry as THREE.BoxGeometry).parameters.width).toBe(0.88);
});

test('a compass axis keeps its letter at the positive tip', () => {
	stubCanvas();
	const axis = compassAxis(new THREE.Vector3(0, 1, 0), 0x6f8fbf, 'Z');
	const label = axis.children.find((child) => child instanceof THREE.Sprite) as THREE.Sprite;
	expect(label.name).toBe('Z');
	expect(label.position.y).toBeCloseTo(0.66);
	const drawn = compassLabel('X', new THREE.Vector3(1, 0, 0));
	expect(drawn.position.x).toBe(1);
	expect(drawn.scale.x).toBe(0.32);
});
