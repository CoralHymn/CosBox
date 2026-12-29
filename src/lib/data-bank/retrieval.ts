import type { DataBankHit, DataBankHitOptions, DataBankVectorHit } from './types';

export function estimateTokens(text: string): number {
	return Math.max(1, Math.ceil(text.length / 4));
}

export function cosineSimilarity(a: readonly number[], b: readonly number[]): number {
	if (a.length !== b.length) throw new Error('向量维度不一致，无法计算相似度');
	if (a.length === 0) return 0;
	let dot = 0;
	let normA = 0;
	let normB = 0;
	for (let index = 0; index < a.length; index += 1) {
		const left = a[index]!;
		const right = b[index]!;
		if (!Number.isFinite(left) || !Number.isFinite(right)) {
			throw new Error('向量包含无效数值，无法计算相似度');
		}
		dot += left * right;
		normA += left * left;
		normB += right * right;
	}
	if (normA === 0 || normB === 0) return 0;
	return dot / Math.sqrt(normA * normB);
}

function formatEntry(hit: DataBankHit): string {
	return `[${hit.sourceName} ${hit.chunkIndex + 1} · 分数 ${hit.score.toFixed(3)}]\n${hit.excerpt}`;
}

export function formatDataBankContext(hits: readonly DataBankHit[]): string {
	return hits.map(formatEntry).join('\n\n');
}

export function selectDataBankHits(
	hits: readonly DataBankVectorHit[],
	options: DataBankHitOptions
): DataBankHit[] {
	const topK = Math.max(0, Math.floor(options.topK));
	const tokenBudget = Math.max(0, Math.floor(options.tokenBudget));
	const sorted = hits
		.filter((hit) => Number.isFinite(hit.score) && hit.score >= options.threshold)
		.slice()
		.sort(
			(a, b) =>
				b.score - a.score || a.sourceName.localeCompare(b.sourceName) || a.chunkIndex - b.chunkIndex
		);
	const selected: DataBankHit[] = [];
	let usedTokens = 0;
	for (const hit of sorted) {
		if (selected.length >= topK) break;
		const entryTokens = estimateTokens(formatEntry(hit));
		if (usedTokens + entryTokens > tokenBudget) continue;
		selected.push({
			documentId: hit.documentId,
			sourceName: hit.sourceName,
			chunkIndex: hit.chunkIndex,
			score: hit.score,
			excerpt: hit.excerpt,
			tokens: hit.tokens
		});
		usedTokens += entryTokens;
	}
	return selected;
}
