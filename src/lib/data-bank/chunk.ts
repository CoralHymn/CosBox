export interface ChunkOptions {
	maxChars?: number;
	overlap?: number;
}

const BOUNDARY = /(?:\r?\n\r?\n|\r?\n|[。！？!?；;])/g;

function positiveInteger(value: number | undefined, fallback: number): number {
	return value !== undefined && Number.isInteger(value) && value > 0 ? value : fallback;
}

/** 按字符确定性分块，优先在段落、换行和句子标点处收尾。 */
export function chunkText(text: string, options: ChunkOptions = {}): string[] {
	if (!text.trim()) return [];
	const maxChars = positiveInteger(options.maxChars, 1000);
	const overlap =
		options.overlap !== undefined && Number.isInteger(options.overlap) && options.overlap >= 0
			? Math.min(options.overlap, maxChars - 1)
			: Math.min(120, maxChars - 1);
	if (overlap >= maxChars) throw new Error('overlap 必须小于 maxChars');

	const chunks: string[] = [];
	let start = 0;
	while (start < text.length) {
		let end = Math.min(start + maxChars, text.length);
		if (end < text.length) {
			BOUNDARY.lastIndex = start;
			let boundary = -1;
			let match: RegExpExecArray | null;
			while ((match = BOUNDARY.exec(text)) && match.index < end) {
				if (match.index + match[0].length > start + maxChars / 2) {
					boundary = match.index + match[0].length;
				}
			}
			if (boundary > start) end = boundary;
		}

		const chunk = text.slice(start, end).trim();
		if (chunk) chunks.push(chunk);
		if (end >= text.length) break;
		start = Math.max(start + 1, end - overlap);
	}
	return chunks;
}
