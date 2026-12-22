import type { CadDocument } from '@/types/document';

type Listener = () => void;

export type OpenTab = { id: string; name: string };

/**
 * The open part, the tab strip, and the current selection.
 * Tree, properties, the view, tabs, and save all read this.
 */
class DocumentStore {
	document: CadDocument | null = null;
	documents: { id: string; name: string; folder?: string; updated?: string; kind?: string; shared?: boolean }[] = [];
	tabs: OpenTab[] = [];
	selected = '';
	picked: string[] = [];
	private listeners = new Set<Listener>();

	/** Hear when the open part, the tabs, or the selection changes. */
	subscribe(listener: Listener): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	/** Show this part as the open document. */
	setDocument(document: CadDocument | null) {
		this.document = document;
		this.notify();
	}

	/** Replace the account or folder listing. */
	setDocuments(documents: DocumentStore['documents']) {
		this.documents = documents;
		this.notify();
	}

	/** Replace the open tabs. */
	setTabs(tabs: OpenTab[]) {
		this.tabs = tabs;
		this.notify();
	}

	/** Remember the tree or view selection. */
	setSelection(selected: string, picked: string[] = []) {
		this.selected = selected;
		this.picked = picked;
		this.notify();
	}

	private notify() {
		for (const listener of this.listeners) listener();
	}
}

export const cadDocument = new DocumentStore();
