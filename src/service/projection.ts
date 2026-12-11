export type ProjectionName = 'perspective' | 'parallel';

const STORAGE_KEY = 'cad-projection';

/** Perspective is the stored default. Parallel keeps equal sizes equal. */
export function projectionName(): ProjectionName {
	try {
		return localStorage.getItem(STORAGE_KEY) === 'parallel' ? 'parallel' : 'perspective';
	} catch {
		return 'perspective';
	}
}

/** Stores the model view and tells the viewport to swap cameras. */
export function applyProjection(name: ProjectionName): void {
	try {
		localStorage.setItem(STORAGE_KEY, name);
	} catch {
		// A private window can refuse storage. The view still switches for this visit.
	}
	window.dispatchEvent(new CustomEvent('cad-projection'));
}
