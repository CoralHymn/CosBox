import { chunkText } from './chunk';
import { canUseDataBank, modelIdentity, normalizeDataBankSettings } from './config';
import { OpenAIEmbeddingClient } from './embeddings';
import {
	cosineSimilarity,
	estimateTokens,
	selectDataBankHits,
	formatDataBankContext
} from './retrieval';
import type {
	DataBankDocument,
	DataBankHitOptions,
	DataBankRepository,
	DataBankRetrievalResult,
	DataBankServiceDependencies,
	DataBankSettings,
	DataBankVectorHit
} from './types';

export interface DataBankRebuildResult {
	status: 'disabled' | 'done' | 'cancelled';
	indexed: number;
}

export interface DataBankRetrieveOptions extends Partial<DataBankHitOptions> {
	signal?: AbortSignal;
}

function cloneDocument(document: DataBankDocument): DataBankDocument {
	return {
		...document,
		chunks: document.chunks.map((chunk) => ({
			...chunk,
			...(chunk.vector ? { vector: [...chunk.vector] } : {})
		}))
	};
}

function abortError(): DOMException {
	return new DOMException('数据银行操作已取消', 'AbortError');
}

function assertNotAborted(signal?: AbortSignal): void {
	if (signal?.aborted) throw abortError();
}

function errorMessage(error: unknown): string {
	return error instanceof Error ? error.message : '数据银行操作失败';
}

export class DataBankService {
	private readonly settings: DataBankSettings;
	private readonly repo: DataBankRepository;
	private readonly client = new OpenAIEmbeddingClient();
	private readonly controllers = new Set<AbortController>();

	constructor(dependencies: DataBankServiceDependencies) {
		this.settings = dependencies.settings;
		this.repo = dependencies.repo;
	}

	private currentSettings(): DataBankSettings {
		return normalizeDataBankSettings(this.settings);
	}

	private async documents(): Promise<DataBankDocument[]> {
		const settings = this.currentSettings();
		const documents = await this.repo.getAll();
		let changed = false;
		for (const document of documents) {
			const identity = modelIdentity(settings.model);
			const dimensions = settings.verifiedDimensions;
			const stale =
				document.chunks.length > 0 &&
				(document.modelIdentity !== identity || document.dimensions !== dimensions);
			if (stale) {
				document.status = 'stale';
				document.chunks = [];
				document.chunkCount = 0;
				document.error = null;
				await this.repo.upsert(document);
				changed = true;
			}
		}
		return changed ? documents : documents.map(cloneDocument);
	}

	private async save(document: DataBankDocument): Promise<void> {
		await this.repo.upsert(cloneDocument(document));
	}

	async testConnection(): Promise<{ identity: string; dimensions: number }> {
		const settings = this.currentSettings();
		if (!settings.enabled) throw new Error('数据银行已关闭');
		if (!settings.model.baseUrl || !settings.model.model) {
			throw new Error('请先填写嵌入模型 base URL 和模型名称');
		}
		this.settings.verifiedIdentity = null;
		this.settings.verifiedDimensions = null;
		const result = await this.client.test(settings.model);
		if (
			settings.model.dimensions !== undefined &&
			result.dimensions !== settings.model.dimensions
		) {
			throw new Error(
				`模型维度不匹配：期望 ${settings.model.dimensions}，实际 ${result.dimensions}`
			);
		}
		this.settings.verifiedIdentity = modelIdentity(settings.model);
		this.settings.verifiedDimensions = result.dimensions;
		return { identity: this.settings.verifiedIdentity, dimensions: result.dimensions };
	}

	async addText(sourceName: string, content: string): Promise<DataBankDocument> {
		const name = sourceName.trim();
		if (!name) throw new Error('请填写来源名称');
		const document: DataBankDocument = {
			id: crypto.randomUUID(),
			sourceName: name,
			content,
			enabled: true,
			chunks: [],
			status: content.trim() ? 'empty' : 'empty',
			modelIdentity: null,
			dimensions: null,
			chunkCount: 0,
			lastIndexedAt: null,
			error: null
		};
		await this.save(document);
		return cloneDocument(document);
	}

	async importText(name: string, text: string): Promise<DataBankDocument> {
		return this.addText(name, text);
	}

	async setDocumentEnabled(id: string, enabled: boolean): Promise<void> {
		const document = (await this.documents()).find((item) => item.id === id);
		if (!document) throw new Error('数据银行文档不存在');
		document.enabled = enabled;
		await this.save(document);
	}

	async deleteDocument(id: string): Promise<void> {
		await this.repo.remove(id);
	}

	async deleteAll(): Promise<void> {
		this.cancel();
		await this.repo.clear();
	}

	async rebuild(signal?: AbortSignal): Promise<DataBankRebuildResult> {
		const settings = this.currentSettings();
		if (!canUseDataBank(settings)) return { status: 'disabled', indexed: 0 };
		const controller = new AbortController();
		const abort = () => controller.abort();
		signal?.addEventListener('abort', abort, { once: true });
		if (signal?.aborted) controller.abort();
		this.controllers.add(controller);
		let indexed = 0;
		try {
			const documents = await this.documents();
			const identity = modelIdentity(settings.model);
			for (const document of documents) {
				assertNotAborted(controller.signal);
				if (!document.enabled || !document.content.trim()) continue;
				document.status = 'indexing';
				document.chunks = [];
				document.chunkCount = 0;
				document.error = null;
				await this.save(document);
				try {
					const texts = chunkText(document.content);
					const vectors = await this.client.embed(texts, settings.model, {
						signal: controller.signal
					});
					assertNotAborted(controller.signal);
					if (vectors.length !== texts.length) throw new Error('嵌入结果数量与分块数量不一致');
					for (const vector of vectors) {
						if (
							vector.length !== settings.verifiedDimensions ||
							!vector.every((value) => Number.isFinite(value))
						) {
							throw new Error('嵌入结果维度与已验证模型不一致');
						}
					}
					document.chunks = texts.map((text, index) => ({ index, text, vector: vectors[index] }));
					document.chunkCount = texts.length;
					document.status = 'ready';
					document.modelIdentity = identity;
					document.dimensions = settings.verifiedDimensions;
					document.lastIndexedAt = new Date().toISOString();
					await this.save(document);
					indexed += 1;
				} catch (error) {
					assertNotAborted(controller.signal);
					document.chunks = [];
					document.chunkCount = 0;
					document.status = 'error';
					document.error = errorMessage(error);
					await this.save(document);
					throw error;
				}
			}
			assertNotAborted(controller.signal);
			return { status: 'done', indexed };
		} catch (error) {
			if (controller.signal.aborted) {
				const documents = await this.repo.getAll();
				for (const document of documents) {
					if (document.status !== 'indexing') continue;
					document.status = 'cancelled';
					document.chunks = [];
					document.chunkCount = 0;
					document.error = null;
					await this.save(document);
				}
				return { status: 'cancelled', indexed };
			}
			throw error;
		} finally {
			signal?.removeEventListener('abort', abort);
			this.controllers.delete(controller);
		}
	}

	cancel(): void {
		for (const controller of this.controllers) controller.abort();
	}

	async retrieve(
		query: string,
		options: DataBankRetrieveOptions = {}
	): Promise<DataBankRetrievalResult> {
		const settings = this.currentSettings();
		if (!canUseDataBank(settings)) {
			return { status: 'disabled', reason: '数据银行未开启或嵌入模型尚未验证', hits: [] };
		}
		const documents = await this.documents();
		const ready = documents.filter(
			(document) =>
				document.enabled &&
				document.status === 'ready' &&
				document.modelIdentity === modelIdentity(settings.model) &&
				document.dimensions === settings.verifiedDimensions &&
				document.chunks.length > 0
		);
		if (!query.trim() || ready.length === 0) {
			return { status: 'empty', reason: '没有可检索的已就绪文档', hits: [] };
		}
		const [vector] = await this.client.embed([query], settings.model, { signal: options.signal });
		assertNotAborted(options.signal);
		if (!vector || vector.length !== settings.verifiedDimensions) {
			throw new Error('查询向量维度与已验证模型不一致');
		}
		const candidates: DataBankVectorHit[] = [];
		for (const document of ready) {
			for (const chunk of document.chunks) {
				if (!chunk.vector || chunk.vector.length !== vector.length) continue;
				candidates.push({
					documentId: document.id,
					sourceName: document.sourceName,
					chunkIndex: chunk.index,
					score: cosineSimilarity(vector, chunk.vector),
					excerpt: chunk.text,
					tokens: estimateTokens(chunk.text),
					vector: chunk.vector
				});
			}
		}
		const hits = selectDataBankHits(candidates, {
			topK: options.topK ?? settings.topK,
			threshold: options.threshold ?? settings.threshold,
			tokenBudget: options.tokenBudget ?? settings.tokenBudget
		});
		return {
			status: hits.length ? 'ok' : 'empty',
			reason: hits.length ? '' : '没有达到阈值且符合预算的检索结果',
			hits,
			...(hits.length ? { context: formatDataBankContext(hits) } : {})
		};
	}
}
