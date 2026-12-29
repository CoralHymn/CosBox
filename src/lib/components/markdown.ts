export type MarkdownBlock =
	| { kind: 'paragraph'; text: string }
	| { kind: 'heading'; level: number; text: string }
	| { kind: 'list'; ordered: boolean; items: string[] }
	| { kind: 'code'; language: string; code: string }
	| { kind: 'quote'; text: string }
	| { kind: 'rule' };

export type MarkdownInline =
	| { kind: 'text'; text: string }
	| { kind: 'code'; text: string }
	| { kind: 'strong' | 'emphasis'; children: MarkdownInline[] }
	| { kind: 'link'; href: string; children: MarkdownInline[] };

function safeHref(value: string): string | null {
	const href = value.trim();
	if (/^(https?:\/\/|mailto:)/i.test(href)) return href;
	if (/^(?:\/|#|\.{1,2}\/)/.test(href)) return href;
	return null;
}

/** 解析行内 Markdown 的白名单子集，所有文本最终仍由 Svelte 转义。 */
export function parseInlineMarkdown(input: string): MarkdownInline[] {
	const tokens: MarkdownInline[] = [];
	let buffer = '';
	let index = 0;

	const flush = (): void => {
		if (buffer !== '') {
			tokens.push({ kind: 'text', text: buffer });
			buffer = '';
		}
	};

	while (index < input.length) {
		const rest = input.slice(index);
		const code = rest.match(/^`([^`\n]+)`/);
		if (code !== null) {
			flush();
			tokens.push({ kind: 'code', text: code[1]! });
			index += code[0].length;
			continue;
		}

		const link = rest.match(/^\[([^\]]+)\]\(([^)\s]+)\)/);
		if (link !== null) {
			const href = safeHref(link[2]!);
			if (href !== null) {
				flush();
				tokens.push({
					kind: 'link',
					href,
					children: parseInlineMarkdown(link[1]!)
				});
				index += link[0].length;
				continue;
			}
		}

		const strong = rest.match(/^\*\*([^*\n]+)\*\*/) ?? rest.match(/^__([^_\n]+)__/);
		if (strong !== null) {
			flush();
			tokens.push({ kind: 'strong', children: parseInlineMarkdown(strong[1]!) });
			index += strong[0].length;
			continue;
		}

		const emphasis = rest.match(/^\*([^*\n]+)\*/) ?? rest.match(/^_([^_\n]+)_/);
		if (emphasis !== null) {
			flush();
			tokens.push({ kind: 'emphasis', children: parseInlineMarkdown(emphasis[1]!) });
			index += emphasis[0].length;
			continue;
		}

		buffer += input[index]!;
		index += 1;
	}

	flush();
	return tokens;
}

/** 解析模型输出常用的块级 Markdown；未闭合代码围栏按流式内容保留到结尾。 */
export function parseMarkdown(input: string): MarkdownBlock[] {
	const lines = input.replace(/\r\n?/g, '\n').split('\n');
	const blocks: MarkdownBlock[] = [];
	let index = 0;

	while (index < lines.length) {
		const line = lines[index]!;
		if (line.trim() === '') {
			index += 1;
			continue;
		}

		const fence = line.match(/^\s*(`{3,}|~{3,})(.*)$/);
		if (fence !== null) {
			const marker = fence[1]!;
			const language = fence[2]!.trim().split(/\s+/)[0] ?? '';
			const code: string[] = [];
			index += 1;
			while (index < lines.length) {
				const candidate = lines[index]!;
				if (new RegExp(`^\\s*${marker[0]}{${marker.length},}\\s*$`).test(candidate)) {
					index += 1;
					break;
				}
				code.push(candidate);
				index += 1;
			}
			blocks.push({ kind: 'code', language, code: code.join('\n') });
			continue;
		}

		const heading = line.match(/^(#{1,6})\s+(.+?)\s*#*\s*$/);
		if (heading !== null) {
			blocks.push({ kind: 'heading', level: heading[1]!.length, text: heading[2]! });
			index += 1;
			continue;
		}

		if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
			blocks.push({ kind: 'rule' });
			index += 1;
			continue;
		}

		const quote = line.match(/^\s*>\s?(.*)$/);
		if (quote !== null) {
			const quoted: string[] = [];
			while (index < lines.length) {
				const candidate = lines[index]!.match(/^\s*>\s?(.*)$/);
				if (candidate === null) break;
				quoted.push(candidate[1]!);
				index += 1;
			}
			blocks.push({ kind: 'quote', text: quoted.join('\n') });
			continue;
		}

		const unordered = line.match(/^\s*[-*+]\s+(.+)$/);
		const ordered = line.match(/^\s*\d+[.)]\s+(.+)$/);
		if (unordered !== null || ordered !== null) {
			const items: string[] = [];
			const isOrdered = ordered !== null;
			while (index < lines.length) {
				const candidate = lines[index]!;
				const item = isOrdered
					? candidate.match(/^\s*\d+[.)]\s+(.+)$/)
					: candidate.match(/^\s*[-*+]\s+(.+)$/);
				if (item === null) break;
				items.push(item[1]!);
				index += 1;
			}
			blocks.push({ kind: 'list', ordered: isOrdered, items });
			continue;
		}

		const paragraph: string[] = [line];
		index += 1;
		while (index < lines.length) {
			const candidate = lines[index]!;
			if (
				candidate.trim() === '' ||
				/^\s*(`{3,}|~{3,})/.test(candidate) ||
				/^(#{1,6})\s+/.test(candidate) ||
				/^\s*>\s?/.test(candidate) ||
				/^\s*[-*+]\s+/.test(candidate) ||
				/^\s*\d+[.)]\s+/.test(candidate) ||
				/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(candidate)
			) {
				break;
			}
			paragraph.push(candidate);
			index += 1;
		}
		blocks.push({ kind: 'paragraph', text: paragraph.join('\n') });
	}

	return blocks;
}
