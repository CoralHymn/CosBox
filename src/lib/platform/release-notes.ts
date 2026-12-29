export interface ReleaseNoteGroup {
	title: string;
	items: string[];
}

const GROUP_TITLES: Record<string, string> = {
	new: '新增',
	features: '新增',
	added: '新增',
	improvements: '改进',
	improved: '改进',
	changed: '变更',
	fixes: '修复',
	fixed: '修复',
	sdk: 'SDK',
	misc: '其他'
};

/** 将常见 Markdown 更新说明转成少量、安全的展示结构，不注入 HTML。 */
export function parseReleaseNotes(notes: string): ReleaseNoteGroup[] {
	const groups: ReleaseNoteGroup[] = [];
	let current: ReleaseNoteGroup | null = null;
	for (const rawLine of notes.split(/\r?\n/)) {
		const line = rawLine.trim();
		if (line === '' || line.startsWith('<!--')) continue;
		const heading = line.match(/^#{1,6}\s+(.+)$/);
		if (heading) {
			const title = heading[1]!.replace(/[*_`]/g, '').trim();
			current = { title: GROUP_TITLES[title.toLowerCase()] ?? title, items: [] };
			groups.push(current);
			continue;
		}
		const item = line.match(/^(?:[-*+]|\d+[.)])\s+(.+)$/);
		const text = cleanInlineMarkdown(item?.[1] ?? line);
		if (text === '') continue;
		if (item) {
			if (current === null) {
				current = { title: '更新内容', items: [] };
				groups.push(current);
			}
			current.items.push(text);
		} else if (current !== null && current.items.length > 0) {
			current.items[current.items.length - 1] += ` ${text}`;
		} else {
			current = { title: '更新内容', items: [text] };
			groups.push(current);
		}
	}
	return groups.filter((group) => group.items.length > 0);
}

function cleanInlineMarkdown(value: string): string {
	return value
		.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
		.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
		.replace(/[*_`~]/g, '')
		.replace(/<[^>]+>/g, '')
		.trim();
}

export function formatBytes(bytes: number): string {
	if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
	const units = ['B', 'KB', 'MB', 'GB'];
	const index = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
	const value = bytes / 1024 ** index;
	return `${value >= 10 || index === 0 ? Math.round(value) : value.toFixed(1)} ${units[index]}`;
}
