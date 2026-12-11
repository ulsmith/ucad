/** One hover tip for the app. It waits briefly so a passing pointer does not flash it. Near the right edge it pins to the control's right and grows left. */

const EDGE = 8;
const GAP = 6;
const PIN = 368;
const WAIT = 100;

let node: HTMLDivElement | null = null;
let timer = 0;
let shown: HTMLElement | null = null;

function ensure(): HTMLDivElement {
	if (node) return node;
	const style = document.createElement('style');
	style.id = 'cad-tip-style';
	style.textContent = `
		.cad-tip {
			position: fixed;
			z-index: 90;
			box-sizing: border-box;
			width: max-content;
			max-width: min(360px, calc(100vw - 16px));
			margin: 0;
			padding: 4px 8px;
			background: var(--cad-hover);
			color: var(--cad-text);
			border: 1px solid var(--cad-border);
			border-radius: 4px;
			font: 400 12px/1.35 sans-serif;
			letter-spacing: 0;
			text-transform: none;
			text-align: left;
			pointer-events: none;
		}
	`;
	document.head.appendChild(style);
	const tip = document.createElement('div');
	tip.className = 'cad-tip';
	tip.setAttribute('role', 'tooltip');
	tip.hidden = true;
	document.body.appendChild(tip);
	window.addEventListener('pointerdown', () => hideTip(), true);
	window.addEventListener('scroll', () => hideTip(), true);
	window.addEventListener('keydown', (event) => {
		if (event.key === 'Escape') hideTip();
	});
	node = tip;
	return tip;
}

export function showTip(anchor: HTMLElement, text: string) {
	const label = text.trim();
	if (!anchor || !label) {
		hideTip();
		return;
	}
	if (shown === anchor && node && !node.hidden && node.textContent === label) return;
	window.clearTimeout(timer);
	conceal();
	shown = null;
	timer = window.setTimeout(() => {
		timer = 0;
		if (!anchor.isConnected) return;
		placeTip(anchor, label);
		shown = anchor;
	}, WAIT);
}

export function hideTip() {
	window.clearTimeout(timer);
	timer = 0;
	shown = null;
	conceal();
}

function conceal() {
	if (!node) return;
	node.hidden = true;
	node.textContent = '';
}

function placeTip(anchor: HTMLElement, label: string) {
	const tip = ensure();
	tip.textContent = label;
	tip.hidden = false;
	tip.style.visibility = 'hidden';
	const box = anchor.getBoundingClientRect();
	const pinRight = window.innerWidth - box.left < PIN;
	if (pinRight) {
		tip.style.left = 'auto';
		tip.style.right = `${Math.max(EDGE, Math.round(window.innerWidth - box.right))}px`;
	} else {
		tip.style.right = 'auto';
		tip.style.left = `${Math.max(EDGE, Math.round(box.left))}px`;
	}
	let top = box.bottom + GAP;
	const height = tip.offsetHeight;
	if (top + height > window.innerHeight - EDGE) top = Math.max(EDGE, box.top - height - GAP);
	tip.style.top = `${Math.round(top)}px`;
	tip.style.visibility = 'visible';
}
