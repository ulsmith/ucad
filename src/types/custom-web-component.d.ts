declare module 'custom-web-component' {
	export default class CustomHTMLElement extends HTMLElement {
		[key: string]: any;
		updateTemplate(): void;
	}
}
