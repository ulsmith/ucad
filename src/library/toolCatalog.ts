export type ToolItem = { id: string; label: string; kind: string; tip: string };
export type ToolGroup = { label: string; items: ToolItem[] };

/** Sketch tools, constraints, placed solids, modify commands, compounds, and measure. */
export const toolGroups: ToolGroup[] = [
	{
		label: 'Sketch',
		items: [
			{ id: 'sketch', label: 'Start sketch', kind: 'sketch', tip: 'Start a sketch on a plane, or on the selected sketch' },
			{ id: 'line', label: 'Line', kind: 'tool', tip: 'Line' },
			{ id: 'curve', label: 'Curve', kind: 'tool', tip: 'Curve. Click the start and the end, then click the curve to add handles and drag them to bend it' },
			{ id: 'arc', label: 'Arc', kind: 'tool', tip: 'Arc' },
			{ id: 'center-arc', label: 'Centre arc', kind: 'tool', tip: 'Centre arc. Click the centre, the radius, then where it stops' },
			{ id: 'circle', label: 'Circle', kind: 'tool', tip: 'Circle' },
			{ id: 'rectangle', label: 'Rectangle', kind: 'tool', tip: 'Rectangle' },
			{ id: 'polygon', label: 'Polygon', kind: 'tool', tip: 'Polygon with 6 sides. Change the sides in Properties' },
			{ id: 'text', label: 'Text', kind: 'tool', tip: 'Letters on the sketch. Extrude them, then diff that solid to cut them into a shape' },
			{ id: 'trim', label: 'Trim', kind: 'tool', tip: 'Cut away the piece of a line between two crossings' },
		],
	},
	{
		label: 'Solids',
		items: [
			{ id: 'cube', label: 'Cube', kind: 'command', tip: 'Cube' },
			{ id: 'cylinder', label: 'Cylinder', kind: 'command', tip: 'Cylinder' },
			{ id: 'tube', label: 'Tube', kind: 'command', tip: 'Tube' },
			{ id: 'cone', label: 'Cone', kind: 'command', tip: 'Cone' },
			{ id: 'sphere', label: 'Sphere', kind: 'command', tip: 'Sphere' },
			{ id: 'torus', label: 'Torus', kind: 'command', tip: 'Torus' },
			{ id: 'prism', label: 'Polygon prism', kind: 'command', tip: 'Polygon prism with 6 sides. Change the sides and radius in Properties' },
			{ id: 'pyramid', label: 'Pyramid', kind: 'command', tip: 'Pyramid with 4 sides. Change the sides, radius, and height in Properties' },
			{ id: 'thread', label: 'Thread', kind: 'command', tip: 'A screw. Pick a type and a cut depth, then diff it into a shape to cut a thread' },
		],
	},
	{
		label: 'Constraints',
		items: [
			{ id: 'coincident', label: 'Coincident', kind: 'sketch-constraint', tip: 'Coincident. Click two points' },
			{ id: 'horizontal', label: 'Horizontal', kind: 'sketch-constraint', tip: 'Horizontal. Click a line' },
			{ id: 'vertical', label: 'Vertical', kind: 'sketch-constraint', tip: 'Vertical. Click a line' },
			{ id: 'tangent', label: 'Tangent', kind: 'sketch-constraint', tip: 'Tangent. Click a line and a circle, or two circles' },
			{ id: 'equal', label: 'Equal', kind: 'sketch-constraint', tip: 'Equal. Click two lines or two circles' },
			{ id: 'distance', label: 'Distance', kind: 'sketch-constraint', tip: 'Distance. Click two points or a line' },
			{ id: 'diameter', label: 'Diameter', kind: 'sketch-constraint', tip: 'Diameter. Click a circle' },
			{ id: 'angle', label: 'Angle', kind: 'sketch-constraint', tip: 'Angle. Click two lines' },
			{ id: 'parallel', label: 'Parallel', kind: 'sketch-constraint', tip: 'Parallel. Click two lines' },
			{ id: 'perpendicular', label: 'Perpendicular', kind: 'sketch-constraint', tip: 'Perpendicular. Click two lines' },
			{ id: 'concentric', label: 'Concentric', kind: 'sketch-constraint', tip: 'Concentric. Click two circles or arcs' },
			{ id: 'lock', label: 'Lock', kind: 'sketch-constraint', tip: 'Lock. Click a point, a line, or a circle' },
			{ id: 'flush', label: 'Flush', kind: 'solid-constraint', tip: 'Flush. Pick two solids. The first stays' },
			{ id: 'centre', label: 'Centre', kind: 'solid-constraint', tip: 'Centre. Pick two solids. The first stays' },
			{ id: 'gap', label: 'Offset', kind: 'solid-constraint', tip: 'Offset. Pick two solids. The first stays' },
			{ id: 'coaxial', label: 'Concentric', kind: 'solid-constraint', tip: 'Concentric. Pick two round solids. The first stays' },
			{ id: 'pin', label: 'Lock position', kind: 'solid-constraint', tip: 'Lock position. Pick a solid' },
		],
	},
	{
		label: 'Modify',
		items: [
			{ id: 'extrude', label: 'Extrude', kind: 'command', tip: 'Extrude the sketch. Draft on the extrude leans the sides' },
			{ id: 'cut', label: 'Cut', kind: 'command', tip: 'Cut a circle from the solid' },
			{ id: 'new', label: 'Extrude as new', kind: 'command', tip: 'Extrude the sketch as its own solid' },
			{ id: 'both', label: 'Extrude both ways', kind: 'command', tip: 'Extrude the sketch on both sides' },
			{ id: 'until', label: 'Extrude to face', kind: 'command', tip: 'Extrude until the picked face' },
			{ id: 'revolve', label: 'Revolve', kind: 'command', tip: 'Revolve the sketch' },
			{ id: 'sweep', label: 'Sweep', kind: 'command', tip: 'Sweep a closed profile along a path. A path on its own sweeps a circle' },
			{ id: 'loft', label: 'Loft', kind: 'command', tip: 'Loft between sketches. Pick two or more closed profiles. An open sketch in the selection is the guide rail' },
			{ id: 'fillet', label: 'Round', kind: 'command', tip: 'Round an edge' },
			{ id: 'chamfer', label: 'Chamfer', kind: 'command', tip: 'Chamfer an edge' },
			{ id: 'shell', label: 'Shell', kind: 'command', tip: 'Hollow a solid. Opens the top, or the bottom if that face is picked, and leaves a wall' },
			{ id: 'slice', label: 'Slice', kind: 'command', tip: 'Cut a wedge out of a solid. Start and end are degrees around X, Y, or Z. Pivot moves the axis off the middle. Slice again to cut another' },
			{ id: 'sheet', label: 'Sheet', kind: 'command', tip: 'Thicken the closed sketch into a sheet' },
			{ id: 'bend', label: 'Bend', kind: 'command', tip: 'Fold the sheet across its middle. Change where, the angle, and the radius in Properties' },
			{ id: 'flat', label: 'Flat pattern', kind: 'command', tip: 'Show the sheet as a flat blank, or fold it again' },
			{ id: 'pattern', label: 'Pattern', kind: 'command', tip: 'Repeat in a line' },
			{ id: 'circular', label: 'Circular pattern', kind: 'command', tip: 'Repeat around Z' },
			{ id: 'mirror', label: 'Mirror', kind: 'command', tip: 'Mirror across a plane' },
		],
	},
	{
		label: 'Compound',
		items: [
			{ id: 'merge', label: 'Merge', kind: 'command', tip: 'Fuse the selected parts. The first one stays.' },
			{ id: 'diff', label: 'Diff', kind: 'command', tip: 'Subtract the other shift-clicked parts from the first.' },
			{ id: 'intersect', label: 'Intersect', kind: 'command', tip: 'Keep only the volume shared by the shift-clicked parts.' },
		],
	},
	{
		label: 'Tools',
		items: [
			{ id: 'measure', label: 'Measure', kind: 'measure', tip: 'Measure two points. Snaps to an edge, or pick two faces for the gap between them.' },
			{ id: 'drawing', label: 'Drawing', kind: 'command', tip: 'A third-angle sheet of the part. Front, top, and right, one at a time, with sizes that follow the model' },
		],
	},
];

/** Group names on the toolbar, in bar order. */
export function toolbarLabels(): string[] {
	return toolGroups.map((group) => group.label);
}

/** Every toolbar command id, in group order. */
export function toolbarItemIds(): string[] {
	return toolGroups.flatMap((group) => group.items.map((item) => item.id));
}

/** Menu rows for one group, as id and label pairs. */
export function menuTools(label: string, kind?: string): [string, string][] {
	const group = toolGroups.find((item) => item.label === label);
	if (!group) return [];
	return group.items.filter((item) => !kind || item.kind === kind).map((item) => [item.id, item.label]);
}
