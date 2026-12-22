import './style.css';
import './library/theme';
import './component/template/index';

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
	navigator.serviceWorker.register('/sw.js');
}
