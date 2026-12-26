/** @jest-environment jsdom */
import { expect, test } from '@jest/globals';
import {
	adoptEdit,
	angleBetween,
	assemblySolids,
	attachMeshes,
	bodyHolding,
	cadFileJson,
	clampPanelHeight,
	configurationRows,
	coveredFeatureIds,
	dockWidth,
	dragBy,
	exportSpec,
	featureMesh,
	flexPanel,
	forgetRecent,
	formatBytes,
	handleCursor,
	instanceGhost,
	joinPlaced,
	keepInstances,
	libraryFolders,
	meshToStl,
	nameTaken,
	named,
	namedFolder,
	nextConfigurationId,
	nextJointId,
	nextPartLabel,
	openPanelLimit,
	paintPanel,
	panelFills,
	partWhen,
	placeMesh,
	posedDocument,
	prefixFeature,
	prefixMesh,
	prefixToken,
	readLayout,
	readOpenTabs,
	readPanelHeights,
	readRecent,
	readToolbar,
	rememberRecent,
	settledOrder,
	sketchGhost,
	sketchRole,
	tidyToolOrder,
	typingTarget,
	welcomeShown,
	withoutOmitted,
	writeLayout,
	writeOpenTabs,
	writeToolbar,
} from '@/component/view/workspace-lib';

const mesh = { positions: [0, 0, 0, 10, 0, 0, 0, 10, 0], indices: [0, 1, 2], groups: [{ id: 'cube-1' }], parts: [{ id: 'cube-1' }] };

test('workspace helpers pack meshes, tabs, layout, and sketch ghosts', () => {
	expect(instanceGhost({})).toBeNull();
	expect(instanceGhost({ bodies: [{ mesh, placement: { x: 2, y: 0, z: 0, rx: 0, ry: 0, rz: 0 } }] })?.indices.length).toBe(3);
	expect(nextJointId([{ id: 'joint-2' }, { id: 'other' }])).toBe('joint-3');
	expect(sketchRole(undefined)).toBe('empty');
	expect(sketchRole({ id: 's', type: 'sketch', items: [{ id: 'c', kind: 'circle' }] } as never)).toBe('closed');
	expect(sketchRole({ id: 's', type: 'sketch', profiles: [{ role: 'outer', entities: ['a', 'b', 'c'] }] } as never)).toBe('closed');
	expect(sketchRole({ id: 's', type: 'sketch', items: [{ id: 'l', kind: 'line' }] } as never)).toBe('open');
	expect(sketchRole({ id: 's', type: 'sketch', entities: [{ id: 'a', type: 'arc' }] } as never)).toBe('open');
	const part = {
		id: 'part-1',
		name: 'Part',
		parameters: {},
		features: [{ id: 'cube-1', type: 'cube' }, { id: 'cut-1', type: 'cut', target: 'cube-1' }],
		bodies: [{ id: 'body-1', features: ['cube-1', 'cut-1'], mesh }],
		instances: [{ id: 'inst-1', bodies: [{ id: 'body-1', features: ['cube-1'] }] }],
	};
	attachMeshes(part as never, [{ id: '__part__', mesh }, { id: 'body-1', mesh }, { id: 'inst-1:body-1', mesh }] as never);
	expect(part.mesh).toBe(mesh);
	expect(exportSpec('stl').extension).toBe('.stl');
	expect(exportSpec('step').extension).toBe('.step');
	expect(exportSpec('txt').extension).toBe('.txt');
	expect(bodyHolding(part.features as never, part.bodies as never, 'cut-1')?.id).toBe('body-1');
	expect(bodyHolding(part.features as never, part.bodies as never, 'missing')).toBeUndefined();
	const kept = keepInstances(
		{ instances: [{ id: 'inst-1', bodies: [{ id: 'body-1', mesh }] }] } as never,
		{ instances: [{ id: 'inst-1', bodies: [{ id: 'body-1' }] }] } as never,
	);
	expect(kept?.[0].bodies?.[0].mesh).toBe(mesh);
	expect(() => cadFileJson('{')).toThrow(/Cad part/);
	localStorage.setItem('cad-open-tabs:guest', '{');
	expect(readOpenTabs('guest')).toEqual({ tabs: [], active: '' });
	writeOpenTabs('guest', [{ id: 'part-1', name: 'Part' }], 'part-1');
	expect(readOpenTabs('guest')?.tabs[0].id).toBe('part-1');
	expect(welcomeShown()).toBe(true);
	localStorage.setItem('cad-recent', '{');
	expect(readRecent()).toEqual([]);
	expect(readPanelHeights({ cube: 10, parts: 80, properties: -1 })).toEqual({ parts: 80 });
	expect(panelFills('orientation', ['orientation'], {})).toBe(false);
	expect(panelFills('parts', ['parts'], { parts: 80 })).toBe(true);
	localStorage.setItem('cad-layout', '{');
	expect(readLayout().left).toEqual(['parts']);
	localStorage.setItem('cad-layout', JSON.stringify({ left: ['parts'], right: ['properties'] }));
	expect(readLayout().right.includes('orientation')).toBe(true);
	expect(readLayout().float).toBe(true);
	expect(readLayout().glass).toBe(80);
	expect(readLayout().blur).toBe(14);
	expect(readLayout().fade).toBe(42);
	expect(readLayout().bar).toBe('top');
	localStorage.setItem('cad-layout', JSON.stringify({ left: ['parts'], right: ['properties'], float: false, glass: 55, blur: 6, fade: false, bar: 'left' }));
	expect(readLayout().float).toBe(false);
	expect(readLayout().glass).toBe(55);
	expect(readLayout().blur).toBe(6);
	expect(readLayout().fade).toBe(100);
	expect(readLayout().bar).toBe('left');
	localStorage.setItem('cad-layout', JSON.stringify({ left: ['parts'], right: ['properties'], bar: 'right' }));
	expect(readLayout().bar).toBe('right');
	localStorage.setItem('cad-layout', JSON.stringify({ left: ['parts'], right: ['properties'], glass: 12, blur: 40, bar: 'side' }));
	expect(readLayout().glass).toBe(40);
	expect(readLayout().blur).toBe(24);
	expect(readLayout().bar).toBe('top');
	localStorage.setItem('cad-layout', JSON.stringify({ left: ['parts'], right: ['properties'], fade: 12 }));
	expect(readLayout().fade).toBe(40);
	localStorage.setItem('cad-layout', JSON.stringify({ left: ['parts'], right: ['properties'], fade: 120 }));
	expect(readLayout().fade).toBe(100);
	localStorage.setItem('cad-layout', JSON.stringify({ left: ['parts'], right: ['properties'], fade: true }));
	expect(readLayout().fade).toBe(42);
	localStorage.setItem('cad-toolbar', '{');
	expect(readToolbar().frequent).toBe(false);
	const ghost = sketchGhost({
		id: 'sketch-1',
		type: 'sketch',
		plane: 'xy',
		points: [{ id: 'a', x: 0, y: 0 }, { id: 'b', x: 10, y: 0 }, { id: 'c', x: 10, y: 6 }, { id: 'd', x: 4, y: 4 }],
		entities: [
			{ id: 'l', type: 'line', a: 'a', b: 'b' },
			{ id: 'cv', type: 'curve', points: ['a', 'd', 'b'] },
			{ id: 'ar', type: 'arc', a: 'b', b: 'c', sagitta: 2 },
			{ id: 'ci', type: 'circle', center: 'd', radius: 3 },
		],
	} as never);
	expect(ghost.positions.length).toBeGreaterThan(8);
	expect(sketchGhost({ id: 'empty', type: 'sketch', plane: 'xy' } as never).positions.length).toBeGreaterThan(0);
	expect(libraryFolders([{ id: 'b', name: 'Beta', parent: 'a' }, { id: 'a', name: 'Alpha' }, { id: 'c', name: 'Lost', parent: 'missing' }]).map((row) => row.id)).toEqual(['a', 'b', 'c']);
	expect(assemblySolids({ kind: 'part' } as never)).toBe(true);
	expect(assemblySolids({ kind: 'assembly', instances: [{ bodies: [{ features: [] }] }] } as never)).toBe(true);
	expect(assemblySolids({ kind: 'assembly', instances: [{ bodies: [{ features: ['cube-1'] }] }] } as never)).toBe(false);
	expect(assemblySolids({ kind: 'assembly', instances: [{ bodies: [{ features: ['cube-1'], mesh }] }] } as never)).toBe(true);
	expect(formatBytes(undefined)).toBe('');
	expect(formatBytes(512)).toBe('512 B');
	expect(formatBytes(2048)).toMatch(/KB/);
	expect(formatBytes(2 * 1024 * 1024)).toMatch(/MB/);
	expect(partWhen('')).toBe('');
	expect(partWhen('not-a-date')).toBe('');
	expect(partWhen(new Date().toISOString())).toMatch(/Today/);
	const yesterday = new Date();
	yesterday.setDate(yesterday.getDate() - 1);
	expect(partWhen(yesterday.toISOString())).toMatch(/Yesterday/);
	expect(partWhen('2020-01-02T03:04:05.000Z')).toMatch(/2020/);
	const input = document.createElement('input');
	document.body.appendChild(input);
	const event = new KeyboardEvent('keydown', { bubbles: true });
	Object.defineProperty(event, 'composedPath', { value: () => [input] });
	expect(typingTarget(event)).toBe(true);
	input.remove();
	expect(angleBetween({ points: [{ id: 'a', x: 0, y: 0 }, { id: 'b', x: 10, y: 0 }, { id: 'c', x: 0, y: 0 }, { id: 'd', x: 0, y: 10 }] } as never, { a: 'a', b: 'b' }, { a: 'c', b: 'd' })).toBe(90);
	expect(prefixToken('inst-1', '')).toBe('');
	expect(prefixToken('inst-1', 'cube-1')).toBe('inst-1:cube-1');
	expect(prefixFeature({ id: 'cube-1', type: 'cube', width: 'cube-1.width', face: 'cube-1.end', tools: ['a'], sketches: ['b'], edges: [{ amount: 'r' }], bends: [{ at: 'l', angle: 'a', radius: 'r' }] } as never, 'inst-1').id).toBe('inst-1:cube-1');
	expect(prefixMesh(mesh, 'inst-1')?.groups?.[0].id).toBe('inst-1:cube-1');
	expect(prefixMesh(undefined, 'inst-1')).toBeUndefined();
	expect(nextPartLabel({ name: 'Asm', instances: [{ name: 'Part' }] } as never)).toBe('Part 2');
	expect(coveredFeatureIds(part.features as never, part.bodies as never, 'cube-1').includes('cube-1')).toBe(true);
	expect(featureMesh(mesh as never, ['cube-1'])).toBeTruthy();
	expect(placeMesh(mesh, { x: 1, y: 0, z: 0, rx: 0, ry: 0, rz: 0 }).positions[0]).toBe(1);
	expect(joinPlaced([{ mesh, placement: { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 } } as never], { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 })?.indices.length).toBe(3);
	expect(meshToStl('Part', mesh)).toMatch(/solid Part/);
	expect(adoptEdit(part as never, { ...part, name: 'Next' } as never).name).toBe('Next');
	expect(adoptEdit(part as never, { ...part, features: part.features, bodies: part.bodies } as never, true).name).toBe('Part');
	expect(withoutOmitted({} as never, { rollback: 1, constraints: [] } as never).rollback).toBeUndefined();
	expect(named({ id: 'a', name: 'Old' }, 'New').name).toBe('New');
	expect(named({ id: 'a', name: 'Old' }, '').name).toBeUndefined();
	expect(namedFolder({ id: 'a', type: 'cube', folder: 'f' } as never, '').folder).toBeUndefined();
	expect(configurationRows({ configurations: { rows: [{ id: 'config-1', name: 'A', values: { w: 1 } }] } } as never)[0].id).toBe('config-1');
	expect(nextConfigurationId([{ id: 'config-1', name: 'A', values: {} }])).toBe('config-2');
	expect(posedDocument({ id: 'p', name: 'P', parameters: { 'cube-1.x': 0, 'cube-1.y': 0, 'cube-1.z': 0 }, features: [{ id: 'cube-1', type: 'cube' }], bodies: [] } as never, 'cube-1', 4, 0, 0, {}).parameters['cube-1.x']).toBe(4);
	expect(cadFileJson('{"name":"A"}').name).toBe('A');
	expect(rememberRecent('part-1', 'Part')[0].id).toBe('part-1');
	expect(forgetRecent('part-1')).toEqual([]);
	expect(dockWidth(10, 'left')).toBe(240);
	expect(flexPanel('help')).toBe(true);
	expect(clampPanelHeight(Number.NaN)).toBe(64);
	const dock = document.createElement('div');
	const panel = document.createElement('div');
	panel.className = 'panel';
	panel.dataset.panel = 'parts';
	dock.appendChild(panel);
	expect(openPanelLimit(dock, panel, ['parts'], {})).toBeGreaterThan(0);
	paintPanel(panel, 90);
	expect(panel.classList.contains('set')).toBe(true);
	const splitter = document.createElement('div');
	splitter.classList.add('splitter');
	expect(handleCursor(splitter)).toBe('row-resize');
	writeLayout(readLayout());
	expect(tidyToolOrder(['Tools']).includes('Sketch')).toBe(true);
	expect(settledOrder(['Sketch', 'Tools']).length).toBeGreaterThan(1);
	writeToolbar({ order: ['Sketch'], usage: { sketch: 2 }, frequent: true });
	expect(readToolbar().frequent).toBe(true);
	expect(nameTaken({ features: [{ id: 'a', name: 'Cube' }], bodies: [], instances: [], folders: [] } as never, 'feature', 'b', 'Cube')).toBe(true);
	expect(dragBy({ axis: 'rx', turn: 15 })).toMatch(/15/);
	expect(dragBy({ dx: 1, dy: 2, dz: 3 })).toMatch(/Dragged/);
});

test('joining a large placed mesh keeps every vertex', () => {
	const positions = Array.from({ length: 180000 }, (_, index) => index);
	const joined = joinPlaced(
		[{ mesh: { positions, indices: [0, 1, 2] }, placement: { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 } } as never],
		{ x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 },
	);
	expect(joined?.positions.length).toBe(180000);
	expect(joined?.positions[179999]).toBe(179999);
	expect(joined?.indices).toEqual([0, 1, 2]);
});
