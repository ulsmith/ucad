declare module 'replicad-opencascadejs' {
	const initOpenCascade: (options?: { locateFile?: (file: string) => string; print?: (line: string) => void }) => Promise<{ HEAP8?: { length: number } }>;
	export default initOpenCascade;
}
