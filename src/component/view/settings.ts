import CustomHTMLElement from 'custom-web-component';
import { html } from 'lit-html';
import { canPickComputerDirectory, chooseComputerDirectory, computerPickFailure, requestComputerPermission, useDocumentsDirectory } from '@/service/disk';
import { driveConfigured, knownDriveHome } from '@/service/drive';
import '../common/help';
import '../common/sheet';

/**
 * @view @component CadViewSettings
 *
 * The home folder on this computer, and the Google Drive folder when Drive is set up.
 */
class CadSettings extends CustomHTMLElement {
	constructor() {
		super();
		this.setAttribute('data-component', 'CadViewSettings');
		this.computerKind = '';
		this.computerRoot = '';
		this.computerDocuments = '';
		this.computerAccess = '';
		this.pickingFolder = false;
		this.pickingDrive = false;
		this.error = '';
	}

	static get observedProperties() {
		return ['computerKind', 'computerRoot', 'computerDocuments', 'computerAccess', 'pickingFolder', 'pickingDrive', 'error'];
	}

	static template(this: CadSettings) {
		const canPick = canPickComputerDirectory();
		const disk = this.computerKind === 'disk' && !!this.computerRoot;
		const home = disk ? this.computerRoot : 'Documents';
		const documents = String(this.computerDocuments || '');
		const storageHelp = 'Save and Open use the system file window, which opens in the last folder you used. When the browser can keep a folder, this setting is the one uCad lists and writes. A browser that cannot keep it leaves Save and Open on that last folder. Cloud account is used when you are signed in and choose Cloud account.';
		const driveHome = knownDriveHome() || (driveConfigured() ? { id: 'root', name: 'My Drive' } : null);
		const driveHelp = 'Save and Open on Google Drive start in this folder. uCad can see the parts and folders it created there. Choose another folder to change where new files go.';
		return html`
			<style>
				:host { display: contents; }
				section { display: grid; gap: 6px; }
				h3 { display: flex; align-items: center; gap: 6px; margin: 0; color: var(--cad-muted); font-size: 11px; font-weight: 600; letter-spacing: 0.06em; text-transform: uppercase; }
				.setting { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 10px; background: var(--cad-inset); border: 1px solid var(--cad-border); border-radius: 6px; }
				.setting .value { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
				.setting .value small { color: var(--cad-muted); font-weight: 400; }
				p { margin: 0; color: var(--cad-muted); font-size: 13px; }
				p.problem { color: var(--cad-error); }
				.actions { display: flex; justify-content: flex-end; flex-wrap: wrap; gap: 8px; }
				.actions button { background: var(--cad-hover); color: var(--cad-text); border: 1px solid var(--cad-border); border-radius: 4px; padding: 2px 8px; min-height: 24px; font: inherit; font-size: 12px; line-height: 1.2; cursor: pointer; }
				.actions button.quiet { background: transparent; }
				.actions button:disabled { opacity: 0.45; cursor: default; }
			</style>
			<cad-sheet .label=${'Storage settings'} .kind=${'settings'} .front=${true} @close=${() => this.close()}>
				<header>Storage settings</header>
				<section>
					<h3>Home folder<cad-help .subject=${'Home folder'} .text=${storageHelp}></cad-help></h3>
					<div class="setting">
						<span class="value">${home} <small>${disk ? 'Folder on this computer' : 'On this computer'}</small></span>
						<div class="actions">
							${disk && this.computerAccess === 'prompt' ? html`<button type="button" @click=${() => { void this.allowFolder(); }}>Allow</button>` : ''}
							${canPick ? html`<button type="button" ?disabled=${!!this.pickingFolder} @click=${() => { void this.chooseFolder(); }}>${this.pickingFolder ? 'Waiting for the folder window…' : 'Change folder'}</button>` : ''}
							${disk && documents && documents !== this.computerRoot ? html`<button type="button" class="quiet" @click=${() => { void this.useDocuments(); }}>Use Documents</button>` : ''}
						</div>
					</div>
					${disk && this.computerAccess === 'denied' ? html`<p>${home} is closed to Cad. Choose it again.</p>` : ''}
					${!disk ? html`<p>This computer's folders are available when Cad is open on that computer.</p>` : ''}
				</section>
				${driveConfigured() ? html`
				<section>
					<h3>Google Drive folder<cad-help .subject=${'Google Drive folder'} .text=${driveHelp}></cad-help></h3>
					<div class="setting">
						<span class="value">${driveHome?.name || 'No folder chosen'} <small>Google Drive</small></span>
						<div class="actions">
							<button type="button" ?disabled=${!!this.pickingDrive} @click=${() => this.chooseDrive()}>${this.pickingDrive ? 'Waiting for Google Drive…' : 'Change folder'}</button>
						</div>
					</div>
				</section>` : ''}
				${this.error ? html`<p class="problem" role="alert">${this.error}</p>` : ''}
				<div class="actions"><button type="button" @click=${() => this.close()}>Close</button></div>
			</cad-sheet>
		`;
	}

	propertyChanged() {
		this.updateTemplate();
	}

	/** Ask for a folder on this computer, then tell the workspace to list it. */
	async chooseFolder() {
		this.error = '';
		this.pickingFolder = true;
		this.updateTemplate();
		const picked = await chooseComputerDirectory();
		this.pickingFolder = false;
		this.updateTemplate();
		if (picked === 'cancel') return;
		if (!picked) {
			this.problem(computerPickFailure() || 'The folder window did not open.');
			return;
		}
		localStorage.setItem('cad-computer-dir', '');
		this.dispatchEvent(new CustomEvent('folder', { bubbles: true }));
	}

	/** Ask the browser to reopen the saved folder. */
	async allowFolder() {
		this.error = '';
		const allowed = await requestComputerPermission().catch(() => false);
		if (!allowed) {
			this.problem(`Allow Cad to open ${this.computerRoot}.`);
			return;
		}
		this.dispatchEvent(new CustomEvent('folder', { bubbles: true }));
	}

	/** Use the Documents folder as home. */
	async useDocuments() {
		this.error = '';
		const opened = await useDocumentsDirectory();
		if (!opened) {
			this.problem('Documents could not be opened.');
			return;
		}
		localStorage.setItem('cad-computer-dir', '');
		this.dispatchEvent(new CustomEvent('folder', { bubbles: true }));
	}

	/** Ask the workspace to pick a Google Drive folder. */
	chooseDrive() {
		this.dispatchEvent(new CustomEvent('drive', { bubbles: true }));
	}

	/** Show a folder error on this dialog and on the workspace. */
	problem(message: string) {
		this.error = message;
		this.dispatchEvent(new CustomEvent('problem', { detail: { message }, bubbles: true }));
	}

	/** Close storage settings. */
	close() {
		this.dispatchEvent(new CustomEvent('close', { bubbles: true }));
	}
}

if (!customElements.get('cad-settings')) customElements.define('cad-settings', CadSettings);
