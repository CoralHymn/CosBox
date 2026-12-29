import { platformFetch } from '../platform/http';
import { modelIdentity } from './config';
import type { EmbeddingModelConfig } from './types';

export interface EmbeddingTestResult {
	identity: string;
	dimensions: number;
}

export interface EmbeddingOptions {
	signal?: AbortSignal;
}

interface EmbeddingResponseItem {
	index: number;
	embedding: number[];
}

const PROBE_TEXT = 'Data bank embedding connection test.';
const MAX_BATCH_SIZE = 32;

function endpoint(config: EmbeddingModelConfig): string {
	return `${config.baseUrl.trim().replace(/\/+$/, '')}/embeddings`;
}

function assertConfig(config: EmbeddingModelConfig): void {
	if (!config.baseUrl.trim() || !config.model.trim()) {
		throw new Error('请先填写嵌入模型 base URL 和模型名称');
	}
	if (!config.apiKey.trim()) throw new Error('请先填写嵌入模型 API key');
}

function validVector(value: unknown, dimensions?: number): value is number[] {
	return (
		Array.isArray(value) &&
		value.length > 0 &&
		(dimensions === undefined || value.length === dimensions) &&
		value.every((item) => typeof item === 'number' && Number.isFinite(item))
	);
}

function parseEmbeddings(payload: unknown, expectedDimensions?: number): EmbeddingResponseItem[] {
	if (!payload || typeof payload !== 'object') throw new Error('嵌入服务响应格式无效');
	const data = (payload as { data?: unknown }).data;
	if (!Array.isArray(data) || data.length === 0) throw new Error('嵌入服务未返回向量');
	const seen = new Set<number>();
	const items = data.map((item: unknown) => {
		if (!item || typeof item !== 'object') throw new Error('嵌入服务响应格式无效');
		const { index, embedding } = item as { index?: unknown; embedding?: unknown };
		if (typeof index !== 'number' || !Number.isInteger(index) || index < 0) {
			throw new Error('嵌入服务返回了无效的向量序号');
		}
		if (seen.has(index)) throw new Error('嵌入服务返回了重复的向量序号');
		seen.add(index);
		if (!validVector(embedding, expectedDimensions)) {
			throw new Error('嵌入服务返回的向量维度或数值无效');
		}
		return { index, embedding };
	});
	const dimensions = items[0]!.embedding.length;
	if (!items.every((item) => item.embedding.length === dimensions)) {
		throw new Error('嵌入服务返回的向量维度不一致');
	}
	items.sort((a, b) => a.index - b.index);
	if (!items.every((item, position) => item.index === position)) {
		throw new Error('嵌入服务返回的向量序号不完整');
	}
	return items;
}

/** 只调用 OpenAI-compatible /embeddings，绝不降级到聊天模型。 */
export class OpenAIEmbeddingClient {
	private async request(
		input: string[],
		config: EmbeddingModelConfig,
		options: EmbeddingOptions = {}
	): Promise<EmbeddingResponseItem[]> {
		assertConfig(config);
		let response: Response;
		try {
			response = await platformFetch(endpoint(config), {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					Authorization: `Bearer ${config.apiKey.trim()}`
				},
				body: JSON.stringify({ model: config.model.trim(), input, encoding_format: 'float' }),
				signal: options.signal
			});
		} catch (error) {
			if (error instanceof Error && error.name === 'AbortError') throw error;
			throw new Error('无法连接嵌入服务，请检查 base URL 和网络');
		}
		if (!response.ok) throw new Error(`嵌入服务请求失败（HTTP ${response.status}）`);
		let payload: unknown;
		try {
			payload = await response.json();
		} catch {
			throw new Error('嵌入服务响应不是有效 JSON');
		}
		const items = parseEmbeddings(payload, config.dimensions);
		if (items.length !== input.length) throw new Error('嵌入服务返回的向量数量与输入不一致');
		return items;
	}

	async test(config: EmbeddingModelConfig): Promise<EmbeddingTestResult> {
		const items = await this.request([PROBE_TEXT], config);
		return {
			identity: modelIdentity(config),
			dimensions: items[0]!.embedding.length
		};
	}

	async embed(
		texts: string[],
		config: EmbeddingModelConfig,
		options: EmbeddingOptions = {}
	): Promise<number[][]> {
		if (texts.length === 0) return [];
		assertConfig(config);
		const vectors: number[][] = [];
		for (let offset = 0; offset < texts.length; offset += MAX_BATCH_SIZE) {
			const batch = texts.slice(offset, offset + MAX_BATCH_SIZE);
			const items = await this.request(batch, config, options);
			vectors.push(...items.map((item) => item.embedding));
		}
		return vectors;
	}
}
