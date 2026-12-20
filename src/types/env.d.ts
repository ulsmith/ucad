interface ImportMetaEnv {
	readonly VITE_PORT: string;
	readonly VITE_API_URL: string;
	readonly VITE_APP_VERSION: string;
	readonly VITE_GOOGLE_CLIENT_ID: string;
	readonly VITE_GOOGLE_API_KEY: string;
	readonly VITE_GOOGLE_APP_ID: string;
}

interface ImportMeta {
	readonly env: ImportMetaEnv;
}
