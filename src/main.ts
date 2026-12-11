import './style.css';
import './library/theme';
import './component/template/workspace/index';

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
	navigator.serviceWorker.register('/sw.js');
}
