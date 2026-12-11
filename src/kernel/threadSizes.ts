import { roundMeasure } from '@/kernel/measure';

/**
 * Fixed screw sizes. Custom pitch stays available; choosing one of these fills the major radius, pitch, and cut depth.
 * Metric is ISO coarse. UNC and UNF are the American unified coarse and fine series. Cut depth is the 60° basic height.
 */

const metricCoarse = [
	['M1', 1, 0.25],
	['M1.6', 1.6, 0.35],
	['M2', 2, 0.4],
	['M2.5', 2.5, 0.45],
	['M3', 3, 0.5],
	['M3.5', 3.5, 0.6],
	['M4', 4, 0.7],
	['M5', 5, 0.8],
	['M6', 6, 1],
	['M8', 8, 1.25],
	['M10', 10, 1.5],
	['M12', 12, 1.75],
	['M16', 16, 2],
	['M20', 20, 2.5],
	['M24', 24, 3],
];

// Major diameter in inches, then threads per inch. Numbered sizes use the standard basic major diameter.
const unc = [
	['#2-56', 0.086, 56],
	['#4-40', 0.112, 40],
	['#6-32', 0.138, 32],
	['#8-32', 0.164, 32],
	['#10-24', 0.19, 24],
	['#12-24', 0.216, 24],
	['1/4-20', 0.25, 20],
	['5/16-18', 0.3125, 18],
	['3/8-16', 0.375, 16],
	['7/16-14', 0.4375, 14],
	['1/2-13', 0.5, 13],
	['9/16-12', 0.5625, 12],
	['5/8-11', 0.625, 11],
	['3/4-10', 0.75, 10],
	['7/8-9', 0.875, 9],
	['1-8', 1, 8],
];

const unf = [
	['#2-64', 0.086, 64],
	['#4-48', 0.112, 48],
	['#6-40', 0.138, 40],
	['#8-36', 0.164, 36],
	['#10-32', 0.19, 32],
	['#12-28', 0.216, 28],
	['1/4-28', 0.25, 28],
	['5/16-24', 0.3125, 24],
	['3/8-24', 0.375, 24],
	['7/16-20', 0.4375, 20],
	['1/2-20', 0.5, 20],
	['9/16-18', 0.5625, 18],
	['5/8-18', 0.625, 18],
	['3/4-16', 0.75, 16],
	['7/8-14', 0.875, 14],
	['1-12', 1, 12],
];

function cutDepth(radius, pitch) {
	const basic = roundMeasure(pitch * 0.6134);
	return Math.min(roundMeasure(radius * 0.45), Math.max(0.08, basic));
}

function metricSize(name, major, pitch) {
	const radius = roundMeasure(major / 2);
	return { id: `metric:${name}`, name, series: 'metric', radius, pitch, depth: cutDepth(radius, pitch) };
}

function inchSize(series, name, majorIn, threadsPerInch) {
	const pitch = roundMeasure(25.4 / threadsPerInch);
	const radius = roundMeasure((majorIn * 25.4) / 2);
	return { id: `${series}:${name}`, name, series, radius, pitch, depth: cutDepth(radius, pitch) };
}

export const threadSizes = [
	...metricCoarse.map(([name, major, pitch]) => metricSize(name, major, pitch)),
	...unc.map(([name, major, threads]) => inchSize('unc', name, major, threads)),
	...unf.map(([name, major, threads]) => inchSize('unf', name, major, threads)),
];

export function threadSize(id) {
	return threadSizes.find((size) => size.id === id);
}

/** The fixed size whose major radius and pitch match, or none when the numbers were typed. */
export function matchThreadSize(radius, pitch) {
	const major = roundMeasure(Number(radius) || 0);
	const lead = roundMeasure(Number(pitch) || 0);
	return threadSizes.find((size) => size.radius === major && size.pitch === lead);
}
