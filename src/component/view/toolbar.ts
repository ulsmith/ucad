import CustomHTMLElement from 'custom-web-component';
import { html, nothing, svg } from 'lit-html';
import { hideTip, showTip } from '@/library/tip';

/**
 * @view @component CadViewToolbar
 *
 * Sketch tools, constraints, placed solids, the commands that modify solids, and compounds, in groups.
 */
const icons = {
	sketch: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 20.5h17"/><path d="M6 17l1-4 9-9 3 3-9 9z"/><path d="M14 6l3 3"/></svg>`,
	finish: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 20.5h17"/><path d="M6 11.5l4 4 8-9"/></svg>`,
	line: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M6 18 L18 6"/></svg>`,
	curve: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M5 16c2.2 0 3-8 7-8s4.6 8 7 8"/><circle cx="12" cy="8" r="1.15" fill="currentColor" stroke="none"/></svg>`,
	arc: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M5 17a8 8 0 0 1 14-6"/></svg>`,
	'center-arc': svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M15.7 13.9A8 8 0 0 1 4.6 8.8"/><path d="M8 16 15.7 13.9"/><path d="M8 16 4.6 8.8"/><circle cx="8" cy="16" r="1.05" fill="currentColor" stroke="none"/></svg>`,
	circle: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="12" cy="12" r="6.5"/></svg>`,
	rectangle: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="4.5" y="6.5" width="15" height="11"/></svg>`,
	polygon: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M12 4.5 18.5 8.25v7.5L12 19.5l-6.5-3.75v-7.5z"/></svg>`,
	text: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M6 5.5h12M12 5.5v13"/></svg>`,
	trim: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M4 17 L10 11"/><path d="M14 7 L20 13"/></svg>`,
	cube: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M12 3.5 20 8v8l-8 4.5L4 16V8zM12 12.2 20 8M12 12.2 4 8M12 12.2V20.5"/></svg>`,
	cylinder: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7"><ellipse cx="12" cy="7" rx="6" ry="2.4"/><path d="M6 7v10M18 7v10"/><ellipse cx="12" cy="17" rx="6" ry="2.4"/></svg>`,
	tube: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7"><ellipse cx="12" cy="7" rx="6.5" ry="2.5"/><ellipse cx="12" cy="7" rx="2.6" ry="1.1"/><path d="M5.5 7v10M18.5 7v10"/><ellipse cx="12" cy="17" rx="6.5" ry="2.5"/></svg>`,
	cone: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M12 4 19 17H5z"/><ellipse cx="12" cy="17" rx="7" ry="2.3"/></svg>`,
	sphere: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="12" cy="12" r="7"/><path d="M12 5c2.4 2.2 3.6 4.5 3.6 7s-1.2 4.8-3.6 7c-2.4-2.2-3.6-4.5-3.6-7s1.2-4.8 3.6-7z"/><path d="M5.2 12h13.6"/></svg>`,
	torus: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7"><ellipse cx="12" cy="12" rx="8" ry="3.2"/><ellipse cx="12" cy="12" rx="3.2" ry="1.3"/></svg>`,
	prism: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M8 4h8l4 3-4 3H8L4 7z"/><path d="M4 7v10l4 3h8l4-3V7M8 10v10M16 10v10"/></svg>`,
	pyramid: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M12 3.5 20.5 18.5 12 21.5 3.5 18.5z"/><path d="M12 3.5v18M3.5 18.5h17"/></svg>`,
	thread: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M9 3.5h6M9 20.5h6"/><path d="M9 3.5v17M15 3.5v17"/><path d="M9 6.5l6 3.2M9 11.2l6 3.2M9 15.9l6 3.2"/></svg>`,
	extrude: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 11V4M9 6.5 12 4l3 2.5"/><rect x="6.5" y="11" width="11" height="8"/></svg>`,
	cut: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="12" cy="12" r="6.5"/><path d="M8.5 12h7"/></svg>`,
	diff: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M2 3h13v13H2z"/><path d="M8 8h13v13H8z" stroke-dasharray="2 1.3"/><path d="M9 12h5" stroke-width="2.2"/></svg>`,
	merge: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M3 4.5h10.5V9H21v10.5H10.5V15H3z"/></svg>`,
	intersect: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M2 3h13v13H2z" opacity="0.35"/><path d="M8 8h13v13H8z" opacity="0.35"/><path d="M8 8h7v8H8z" fill="currentColor" stroke="none"/></svg>`,
	revolve: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M12 4v16M12 8h5l-2 4 2 4h-5"/><path d="M8 7a7 7 0 0 0 0 10"/></svg>`,
	sweep: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="7" cy="16" r="2.2"/><path d="M9 15c2-1 4-5 8-6"/><circle cx="17" cy="8" r="2.2"/></svg>`,
	loft: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7"><ellipse cx="12" cy="7" rx="6" ry="2.2"/><ellipse cx="12" cy="17" rx="3.2" ry="1.4"/><path d="M6 7c0 4 2.2 8 2.8 10M18 7c0 4-2.2 8-2.8 10"/></svg>`,
	fillet: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M6 18V10a4 4 0 0 1 4-4h8"/></svg>`,
	chamfer: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M6 18V9l3-3h9v12z"/></svg>`,
	shell: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M4.5 9h15v10.5h-15zM7.5 9v3h9V9"/></svg>`,
	slice: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M12 12V5.3"/><path d="M12 12h6.7"/><path d="M12 5.3a6.7 6.7 0 1 0 6.7 6.7"/></svg>`,
	sheet: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"><path d="M4 15h8l6-7"/><path d="M4 18h8.2a3 3 0 0 0 2.4-1.2L20 9"/></svg>`,
	bend: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"><path d="M4 16h7"/><path d="M11 16l7-8"/><path d="M11 8v10"/></svg>`,
	flat: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M4 7h16v10H4z"/><path d="M12 7v10" stroke-dasharray="2 1.6"/></svg>`,
	drawing: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M6 3.5h9l4 4V20.5H6z"/><path d="M15 3.5V8h4"/><path d="M8.5 13h7M8.5 16.5h4.5"/></svg>`,
	pattern: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="3.5" y="8" width="5" height="8"/><rect x="9.5" y="8" width="5" height="8"/><rect x="15.5" y="8" width="5" height="8"/></svg>`,
	circular: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="12" cy="12" r="6.5"/><circle cx="12" cy="5.5" r="1.2" fill="currentColor"/><circle cx="17.6" cy="15.2" r="1.2" fill="currentColor"/><circle cx="6.4" cy="15.2" r="1.2" fill="currentColor"/></svg>`,
	mirror: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M12 4v16M5 8l5 4-5 4zM19 8l-5 4 5 4z"/></svg>`,
	measure: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M4 15h16"/><path d="M4 11v8M20 11v8"/><circle cx="4" cy="15" r="1.3" fill="currentColor" stroke="none"/><circle cx="20" cy="15" r="1.3" fill="currentColor" stroke="none"/></svg>`,
	coincident: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="9" cy="12" r="3.2"/><circle cx="15" cy="12" r="3.2"/></svg>`,
	horizontal: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M4 12h16"/></svg>`,
	vertical: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M12 4v16"/></svg>`,
	tangent: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="14" cy="12" r="5"/><path d="M4 17 L20 7"/></svg>`,
	equal: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M5 9h14M5 15h14"/></svg>`,
	distance: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M5 12h14"/><path d="M5 8v8M19 8v8"/></svg>`,
	diameter: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="12" cy="12" r="6.5"/><path d="M7 12h10"/></svg>`,
	angle: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M5 18 L12 6 L19 18"/><path d="M8.2 14.5a5 5 0 0 0 7.6 0"/></svg>`,
	parallel: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M6 18 L12 6"/><path d="M12 18 L18 6"/></svg>`,
	perpendicular: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M6 18 V6 H18"/></svg>`,
	concentric: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="3.2"/></svg>`,
	lock: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="6" y="11" width="12" height="8" rx="1.2"/><path d="M9 11 V8.5 a3 3 0 0 1 6 0 V11"/></svg>`,
	flush: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M4 6h7v12H4z"/><path d="M13 6h7v12h-7z"/></svg>`,
	centre: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="4" y="7" width="7" height="10"/><rect x="13" y="5" width="7" height="14"/><path d="M7.5 12h9"/></svg>`,
	gap: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M4 6h6v12H4z"/><path d="M14 6h6v12h-6z"/><path d="M10 12h4"/></svg>`,
	coaxial: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7"><ellipse cx="12" cy="7" rx="5" ry="2"/><path d="M7 7v10M17 7v10"/><ellipse cx="12" cy="17" rx="5" ry="2"/></svg>`,
	pin: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M12 21 V11"/><circle cx="12" cy="8" r="3.2"/><path d="M8 21h8"/></svg>`,
	new: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 11V4M9 6.5 12 4l3 2.5"/><rect x="6.5" y="11" width="11" height="8"/><path d="M17 3.5h3.5V7"/></svg>`,
	both: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v4M9.5 6.5 12 4l2.5 2.5"/><rect x="6.5" y="8" width="11" height="8"/><path d="M12 16v4M9.5 17.5 12 20l2.5-2.5"/></svg>`,
	until: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4.5h14"/><path d="M12 16V7M9.5 9.5 12 7l2.5 2.5"/><rect x="6.5" y="16" width="11" height="4.5"/></svg>`,
	more: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M7 10l5 5 5-5"/></svg>`,
} as Record<string, ReturnType<typeof svg>>;

type ToolItem = { id: string; label: string; kind: string; tip: string };
type ToolGroup = { label: string; items: ToolItem[] };

const groups: { label: string; items: ToolItem[] }[] = [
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

export function toolbarLabels(): string[] {
	return groups.map((group) => group.label);
}

export function toolbarItemIds(): string[] {
	return groups.flatMap((group) => group.items.map((item) => item.id));
}

/** Icons kept on the bar before a group folds into its menu. Zero leaves the name and the arrow. */
const shownFloor = 0;

function fullest(listed: ToolGroup[]): number {
	return listed.reduce((max, group) => Math.max(max, group.items.length), shownFloor);
}

/** The same count for every group. A shorter group shows everything it has. */
function shownCounts(listed: ToolGroup[], count: number): number[] {
	return listed.map((group) => Math.min(count, group.items.length));
}

function barWidth(listed: ToolGroup[], caps: number[]): number {
	let total = 32;
	listed.forEach((group, index) => {
		if (index) total += 10;
		total += 10;
		if (group.label) total += 16 + group.label.length * 7;
		total += caps[index] * 36;
		if (group.items.length > caps[index]) total += 32;
	});
	return total;
}

/** One more icon on every group that still has one hidden. The last icon replaces that group's menu button. */
function stepCost(listed: ToolGroup[], count: number, icon: number, gap: number): number {
	let cost = 0;
	listed.forEach((group) => {
		if (group.items.length <= count) return;
		cost += icon + gap;
		if (count + 1 === group.items.length) cost -= icon + gap;
	});
	return cost;
}

function widthAt(listed: ToolGroup[], from: number, to: number, used: number, icon: number, gap: number): number {
	let width = used;
	if (to >= from) {
		for (let count = from; count < to; count += 1) width += stepCost(listed, count, icon, gap);
		return width;
	}
	for (let count = from; count > to; count -= 1) width -= stepCost(listed, count - 1, icon, gap);
	return width;
}

class CadToolbar extends CustomHTMLElement {
	constructor() {
		super();
		this.setAttribute('data-component', 'CadViewToolbar');
		this.tool = 'select';
		this.sketching = false;
		this.measuring = false;
		this.assembly = false;
		this.constraint = '';
		this.more = '';
		this.order = [];
		this.usage = {};
		this.frequent = false;
		this.guide = '';
		const listed = this.orderedGroups();
		this.caps = shownCounts(listed, fullest(listed));
		this.capKey = '';
	}

	static get observedProperties() {
		return ['tool', 'sketching', 'measuring', 'assembly', 'constraint', 'order', 'usage', 'frequent', 'guide'];
	}

	static template(this: CadToolbar) {
		const count = this.sharedCount();
		const listed = this.orderedGroups();
		return html`
			<style>
				:host { position: relative; display: flex; flex-wrap: nowrap; gap: 10px; align-items: center; min-width: 0; padding: 8px 12px; border-bottom: 1px solid var(--cad-line); background: var(--cad-panel); overflow-x: auto; overflow-y: hidden; scrollbar-width: thin; scrollbar-color: var(--cad-border) transparent; }
				button.backdrop { position: fixed; inset: 0; z-index: 6; margin: 0; padding: 0; border: 0; background: transparent; cursor: default; }
				.group { position: relative; display: flex; flex: none; align-items: center; gap: 4px; padding: 3px; background: var(--cad-inset); border: 1px solid var(--cad-line); border-radius: 8px; }
				.group.ghost { z-index: 8; opacity: 0.92; background: var(--cad-wash); box-shadow: 0 8px 18px var(--cad-overlay), inset 0 0 0 1px var(--cad-accent); }
				.group span.name { padding: 0 6px; color: var(--cad-muted); font-size: 10px; letter-spacing: 0.05em; text-transform: uppercase; cursor: grab; user-select: none; touch-action: none; }
				.group.ghost span.name { cursor: grabbing; }
				button.icon {
					position: relative;
					display: grid;
					place-items: center;
					width: 32px;
					height: 32px;
					padding: 0;
					background: transparent;
					color: var(--cad-text);
					border: 1px solid transparent;
					border-radius: 6px;
					cursor: pointer;
				}
				button.icon:hover:not(:disabled), button.row:hover:not(:disabled) { background: var(--cad-hover); }
				button.icon.active { color: var(--cad-accent); background: var(--cad-wash); border-color: var(--cad-accent); }
				button.icon:disabled, button.row:disabled { opacity: 0.35; cursor: default; }
				button.icon.guide, button.row.guide { box-shadow: inset 0 0 0 2px var(--cad-accent); }
				button.icon.guide:disabled, button.row.guide:disabled { opacity: 1; color: var(--cad-accent); }
				.popup {
					position: fixed;
					z-index: 8;
					display: grid;
					min-width: 180px;
					max-height: min(320px, 60vh);
					overflow: auto;
					padding: 6px;
					background: var(--cad-panel);
					border: 1px solid var(--cad-border);
					border-radius: 6px;
					box-shadow: 0 8px 24px var(--cad-overlay);
				}
				button.row {
					display: flex;
					align-items: center;
					gap: 8px;
					width: 100%;
					padding: 6px 8px;
					background: transparent;
					color: var(--cad-text);
					border: 0;
					border-radius: 4px;
					font: inherit;
					text-align: left;
					cursor: pointer;
				}
				button.row svg { width: 18px; height: 18px; flex: none; }
			</style>
			${this.more ? html`<button class="backdrop" type="button" aria-label="Close toolbar menu" @click=${() => this.closeMore()}></button>` : ''}
			${listed.map((group) => {
				const shown = group.items.slice(0, Math.min(count, group.items.length));
				const rest = group.items.slice(shown.length);
				const open = this.more === group.label;
				return html`
					<div class="group" data-group=${group.label}>
						<span class="name" @pointerenter=${(event: PointerEvent) => showTip(event.currentTarget as HTMLElement, 'Press and hold to move this group')} @pointerleave=${() => hideTip()} @pointerdown=${(event: PointerEvent) => { hideTip(); this.grabGroup(event, group.label); }}>${group.label}</span>
						${shown.map((item) => {
							const look = this.look(item);
							const rung = this.guide === item.id;
							return html`
								<button class=${`${look.active ? 'icon active' : 'icon'}${rung ? ' guide' : ''}`} type="button" data-tool=${item.id} aria-label=${look.label} aria-pressed=${item.kind === 'sketch' || item.kind === 'measure' ? String(look.active) : nothing} ?disabled=${look.disabled} @pointerenter=${(event: PointerEvent) => showTip(event.currentTarget as HTMLElement, look.tip)} @pointerleave=${() => hideTip()} @click=${() => this.press(item)}>
									${look.icon}
								</button>
							`;
						})}
						${rest.length ? html`
							<button class="icon" type="button" aria-label=${`More ${group.label}`} aria-expanded=${open ? 'true' : 'false'} @click=${(event: Event) => this.toggleMore(group.label, event)}>
								${icons.more}
							</button>
							${open ? html`
								<div class="popup">
									${rest.map((item) => {
										const look = this.look(item);
										const rung = this.guide === item.id;
										return html`
											<button class=${rung ? 'row guide' : 'row'} type="button" data-tool=${item.id} aria-label=${look.label} ?disabled=${look.disabled} @click=${() => this.press(item)}>
												${look.icon || icons.extrude}
												<span>${look.label}</span>
											</button>
										`;
									})}
								</div>
							` : ''}
						` : ''}
					</div>
				`;
			})}
		`;
	}

	propertyChanged() {
		this.parkGuide();
		this.updateTemplate();
	}

	/** Closes an open group menu when the bar scrolls. */
	connected() {
		this.onBarScroll = () => {
			if (this.more) this.closeMore();
		};
		this.addEventListener('scroll', this.onBarScroll);
	}

	templateUpdated() {
		if (!this.observer) {
			this.observer = new ResizeObserver(() => this.fit());
			this.observer.observe(this);
		}
		this.fit();
		this.placeMore();
		const place = this.guidePlace();
		if (place && !place.shown && this.more !== place.group) {
			this.more = place.group;
			this.updateTemplate();
		}
	}

	/** Pins the open group menu to its button, above the scrolling bar. */
	placeMore() {
		const popup = this.shadowRoot?.querySelector('.popup') as HTMLElement | null;
		const button = this.shadowRoot?.querySelector(`button[aria-label="More ${this.more}"]`) as HTMLElement | null;
		if (!popup || !button) return;
		const box = button.getBoundingClientRect();
		const width = Math.max(popup.offsetWidth, 180);
		let left = box.right - width;
		if (left < 8) left = 8;
		if (left + width > window.innerWidth - 8) left = Math.max(8, window.innerWidth - 8 - width);
		popup.style.top = `${box.bottom + 6}px`;
		popup.style.left = `${left}px`;
	}

	parkGuide() {
		const place = this.guidePlace();
		if (place && !place.shown) this.more = place.group;
	}

	guidePlace(): { group: string; shown: boolean } | null {
		const id = String(this.guide || '');
		if (!id) return null;
		const count = this.sharedCount();
		for (const group of this.orderedGroups()) {
			const index = group.items.findIndex((item) => item.id === id);
			if (index < 0) continue;
			return { group: group.label, shown: index < Math.min(count, group.items.length) };
		}
		return null;
	}

	disconnected() {
		this.releaseGroup();
		this.observer?.disconnect();
		this.observer = null;
		if (this.onBarScroll) this.removeEventListener('scroll', this.onBarScroll);
	}

	fit() {

		if (this.pressLabel) return;

		const width = this.clientWidth;
		if (!width) return;
		const listed = this.orderedGroups();
		const room = fullest(listed);
		if (Math.abs(width - (this.fitWidth || 0)) > 0.5) {
			this.fitWidth = width;
			this.fitCeiling = room;
		}
		const rendered = this.sharedCount();
		const used = this.usedWidth();
		const step = this.iconStep();
		let count = rendered;
		if (used && step) {
			if (used > width + 0.5) this.fitCeiling = Math.min(this.fitCeiling ?? room, rendered - 1);
			const ceiling = Math.max(shownFloor, Math.min(room, this.fitCeiling ?? room));
			if (used > width + 0.5) {
				while (count > shownFloor && widthAt(listed, rendered, count, used, step.icon, step.gap) > width + 0.5) count -= 1;
			} else {
				while (count < ceiling && widthAt(listed, rendered, count + 1, used, step.icon, step.gap) <= width + 0.5) count += 1;
			}
			count = Math.max(shownFloor, Math.min(count, ceiling));
		} else {
			count = room;
			let guessed = shownCounts(listed, count);
			while (count > shownFloor && barWidth(listed, guessed) > width) {
				count -= 1;
				guessed = shownCounts(listed, count);
			}
		}
		const caps = shownCounts(listed, count);
		const key = caps.join(',');
		if (key === this.capKey) return;
		this.capKey = key;
		this.caps = caps;
		this.updateTemplate();
	}

	sharedCount(): number {
		const listed = this.orderedGroups();
		const caps: number[] = this.caps || shownCounts(listed, fullest(listed));
		return caps.reduce((max, count) => Math.max(max, count), shownFloor);
	}

	usedWidth(): number {
		const groupsOnBar = this.shadowRoot?.querySelectorAll('.group');
		if (!groupsOnBar?.length) return 0;
		const style = getComputedStyle(this);
		const gap = parseFloat(style.columnGap || style.gap) || 0;
		const pad = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
		let total = pad;
		groupsOnBar.forEach((group, index) => {
			if (index) total += gap;
			total += group.getBoundingClientRect().width;
		});
		return total;
	}

	iconStep(): { icon: number; gap: number } | null {
		const group = this.shadowRoot?.querySelector('.group');
		const icon = group?.querySelector('button.icon') as HTMLElement | null;
		if (!group || !icon) return null;
		const gap = parseFloat(getComputedStyle(group).columnGap || getComputedStyle(group).gap) || 0;
		const size = icon.getBoundingClientRect().width;
		if (!size) return null;
		return { icon: size, gap };
	}

	orderedGroups(): { label: string; items: ToolItem[] }[] {
		const byLabel = new Map(groups.map((group) => [group.label, group]));
		return this.groupOrder().map((label) => {
			const group = byLabel.get(label);
			return { label, items: group ? this.orderedItems(group.items) : [] };
		});
	}

	groupOrder(): string[] {
		const known = groups.map((group) => group.label);
		const given = Array.isArray(this.order) ? this.order.filter((label: string) => known.includes(label)) : [];
		known.forEach((label) => {
			if (!given.includes(label)) given.push(label);
		});
		return given;
	}

	orderedItems(items: ToolItem[]): ToolItem[] {
		const ready = items.filter((item) => {
			if (item.kind === 'tool' || item.kind === 'sketch-constraint') return !!this.sketching;
			if (item.kind === 'solid-constraint') return !this.sketching;
			return true;
		});
		if (!this.frequent) return ready;
		const pinned = ready.filter((item) => item.kind === 'sketch');
		const usage = this.usage || {};
		const sorted = ready
			.filter((item) => item.kind !== 'sketch')
			.map((item, index) => ({ item, index, count: Number(usage[item.id]) || 0 }))
			.sort((a, b) => b.count - a.count || a.index - b.index)
			.map((row) => row.item);
		return [...pinned, ...sorted];
	}

	/** A still hold can reorder the group. Movement before the hold is a scroll. */
	grabGroup(event: PointerEvent, label: string) {

		if (event.button !== 0 || this.pressLabel) return;

		const group = (event.currentTarget as HTMLElement).closest('.group') as HTMLElement | null;

		if (!group) return;

		event.preventDefault();
		const box = group.getBoundingClientRect();
		this.pressLabel = label;
		this.pressX = event.clientX;
		this.pressY = event.clientY;
		this.pointerId = event.pointerId;
		this.dragOffsetX = event.clientX - box.left;
		this.dragTop = box.top;
		this.dragWidth = box.width;
		this.dragArmed = false;
		this.dragOrder = null;
		this.lastX = event.clientX;
		this.onGroupMove = (next: PointerEvent) => this.moveGroup(next);
		this.onGroupEnd = (next: PointerEvent) => this.endGroup(next);
		this.onGroupTouch = (next: TouchEvent) => { if (this.pressLabel) next.preventDefault(); };
		window.addEventListener('pointermove', this.onGroupMove);
		window.addEventListener('pointerup', this.onGroupEnd);
		window.addEventListener('pointercancel', this.onGroupEnd);
		window.addEventListener('touchmove', this.onGroupTouch, { passive: false });
		this.armGroupHold();
	}

	/** The group stays put until the finger has been still for a second. */
	armGroupHold() {
		this.disarmGroupHold();
		this.holdTimer = window.setTimeout(() => {
			this.holdTimer = 0;

			if (this.pressLabel) this.liftGroup();
		}, 1000);
	}

	/** Forgets a hold that has not lifted the group yet. */
	disarmGroupHold() {

		if (this.holdTimer) window.clearTimeout(this.holdTimer);

		this.holdTimer = 0;
	}

	/** A swipe before the hold scrolls the bar. After the hold, the finger moves the ghost and the bar stays put. */
	moveGroup(event: PointerEvent) {

		if (event.pointerId !== this.pointerId || !this.pressLabel) return;

		if (!this.dragArmed) {
			this.scrollLeft += this.lastX - event.clientX;
			this.lastX = event.clientX;
			const dx = event.clientX - this.pressX;
			const dy = event.clientY - this.pressY;

			if (dx * dx + dy * dy > 100) this.disarmGroupHold();

			return;
		}
		event.preventDefault();
		this.parkGroup(event.clientX);
	}

	/** Lifts the group out of the row and opens a gap where it will land. */
	liftGroup() {
		const group = this.groupNode(this.pressLabel);

		if (!group) return;

		this.dragArmed = true;
		this.style.overflowX = 'hidden';
		group.classList.add('ghost');
		group.style.position = 'fixed';
		group.style.top = `${this.dragTop}px`;
		group.style.width = `${this.dragWidth}px`;
		group.style.left = `${this.pressX - this.dragOffsetX}px`;
		group.style.pointerEvents = 'none';
		try { this.setPointerCapture(this.pointerId); } catch { /* The pointer may already be gone. */ }
		this.parkGroup(this.pressX);
	}

	/**
	 * The held group is out of the row, so the place it will land is the slot under the pointer.
	 * A margin shows that slot without moving the edges the pointer is measured against.
	 */
	parkGroup(clientX: number) {
		const group = this.groupNode(this.pressLabel);
		const flow = this.groupFlow();

		if (!group) return;

		group.style.left = `${clientX - this.dragOffsetX}px`;
		for (const node of flow) {
			node.style.marginLeft = '';
			node.style.marginRight = '';
		}
		let index = flow.length;
		for (let i = 0; i < flow.length; i += 1) {
			const spot = flow[i].getBoundingClientRect();
			if (clientX < spot.left + spot.width / 2) {
				index = i;
				break;
			}
		}
		const hole = `${this.dragWidth + 10}px`;
		if (flow[index]) flow[index].style.marginLeft = hole;
		else if (flow.length) flow[flow.length - 1].style.marginRight = hole;
		const labels = flow.map((node) => node.getAttribute('data-group') || '').filter(Boolean);
		this.dragOrder = [...labels.slice(0, index), this.pressLabel, ...labels.slice(index)];
	}

	/** Drops the group into the gap it was tracking. A swipe that never held leaves the order alone. */
	endGroup(event: PointerEvent) {

		if (event.pointerId !== this.pointerId) return;

		const order = this.dragArmed && Array.isArray(this.dragOrder) ? this.dragOrder as string[] : null;
		const same = !order || order.join(',') === this.groupOrder().join(',');
		this.releaseGroup();

		if (!order || same) return;

		this.order = order;
		this.dispatchEvent(new CustomEvent('arrange', { detail: { order: this.groupOrder() }, bubbles: true }));
	}

	/** Puts the groups back in the row and drops the hold. */
	releaseGroup() {
		this.disarmGroupHold();
		if (this.onGroupMove) window.removeEventListener('pointermove', this.onGroupMove);
		if (this.onGroupEnd) {
			window.removeEventListener('pointerup', this.onGroupEnd);
			window.removeEventListener('pointercancel', this.onGroupEnd);
		}
		if (this.onGroupTouch) window.removeEventListener('touchmove', this.onGroupTouch);
		this.style.overflowX = '';
		if (this.pointerId) {
			try { this.releasePointerCapture(this.pointerId); } catch { /* Capture was not set. */ }
		}
		for (const node of this.shadowRoot?.querySelectorAll('.group') || []) {

			if (!(node instanceof HTMLElement)) continue;

			node.classList.remove('ghost');
			node.style.position = '';
			node.style.left = '';
			node.style.top = '';
			node.style.width = '';
			node.style.pointerEvents = '';
			node.style.marginLeft = '';
			node.style.marginRight = '';
		}
		this.pressLabel = '';
		this.dragArmed = false;
		this.dragOrder = null;
		this.pointerId = 0;
	}

	/** The group being held, still in the shadow tree while it floats. */
	groupNode(label: string) {
		const node = this.shadowRoot?.querySelector(`.group[data-group="${CSS.escape(label)}"]`);
		return node instanceof HTMLElement ? node : null;
	}

	/** Groups still in the row. The ghost is left out, so the gap cannot sit on top of it. */
	groupFlow() {
		const nodes = [...(this.shadowRoot?.querySelectorAll('.group') || [])] as HTMLElement[];
		return nodes.filter((node) => node.getAttribute('data-group') !== this.pressLabel);
	}

	toggleMore(label: string, event: Event) {
		event.preventDefault();
		event.stopPropagation();
		this.more = this.more === label ? '' : label;
		this.updateTemplate();
	}

	closeMore() {
		this.more = '';
		this.updateTemplate();
	}

	/** Label, tip, and whether a toolbar item can be pressed. */
	look(item: ToolItem) {
		if (item.kind === 'sketch') {
			const on = !!this.sketching;
			return { label: on ? 'Finish sketch' : 'Start sketch', tip: on ? 'Finish the sketch and free the view' : item.tip, icon: on ? icons.finish : icons.sketch, active: on, disabled: false };
		}
		if (item.kind === 'measure') {
			const on = !!this.measuring;
			return { label: on ? 'Stop measuring' : item.label, tip: item.tip, icon: icons.measure, active: on, disabled: false };
		}
		if (item.kind === 'sketch-constraint') {
			const disabled = !this.sketching;
			return { label: item.label, tip: disabled ? `${item.tip}. Start a sketch first.` : item.tip, icon: icons[item.id], active: this.constraint === item.id, disabled };
		}
		if (item.kind === 'solid-constraint') {
			const disabled = !!this.sketching || !!this.assembly;
			const reason = this.assembly ? 'Open a part first.' : 'Finish the sketch first.';
			return { label: item.label, tip: disabled ? `${item.tip}. ${reason}` : item.tip, icon: icons[item.id], active: this.constraint === item.id, disabled };
		}
		const disabled = item.kind === 'tool' && !this.sketching;
		return { label: item.label, tip: disabled ? `${item.tip}. Start a sketch first.` : item.tip, icon: icons[item.id], active: item.kind === 'tool' && this.tool === item.id, disabled };
	}

	/** Sends the toolbar item that was pressed. */
	press(item: ToolItem) {
		this.more = '';
		hideTip();
		if (item.kind === 'sketch') this.dispatchEvent(new CustomEvent('sketch', { bubbles: true }));
		else if (item.kind === 'measure') this.dispatchEvent(new CustomEvent('measure', { bubbles: true }));
		else if (item.kind === 'tool') this.dispatchEvent(new CustomEvent('tool', { detail: { tool: item.id }, bubbles: true }));
		else if (item.kind === 'sketch-constraint' || item.kind === 'solid-constraint') this.dispatchEvent(new CustomEvent('constraint', { detail: { type: item.id }, bubbles: true }));
		else this.dispatchEvent(new CustomEvent('command', { detail: { command: item.id }, bubbles: true }));
	}
}

if (!customElements.get('cad-toolbar')) customElements.define('cad-toolbar', CadToolbar);
