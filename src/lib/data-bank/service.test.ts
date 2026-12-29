import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDefaultDataBankSettings, modelIdentity } from './config';
import { estimateTokens, formatDataBankInjection } from './retrieval';
import { DataBankService } from './service';
import type { DataBankDocument, DataBankRepository, DataBankSettings } from './types';

class MemoryRepository implements DataBankRepository {
	private documents = new Map<string, DataBankDocument>();

	async getAll(): Promise<DataBankDocument[]> {
		return structuredClone([...this.documents.values()]);
	}

	async upsert(document: DataBankDocument): Promise<void> {
		this.documents.set(document.id, structuredClone(document));
	}

	async remove(id: string): Promise<void> {
		this.documents.delete(id);
	}

	async clear(): Promise<void> {
		this.documents.clear();
	}
}

function settings(enabled = true): DataBankSettings {
	const model = {
		baseUrl: 'https://example.test/v1',
		apiKey: 'secret',
		model: 'embed-model',
		dimensions: 2
	};
	return {
		...createDefaultDataBankSettings(),
		enabled,
		model,
		verifiedIdentity: modelIdentity(model),
		verifiedDimensions: 2,
		threshold: 0,
		tokenBudget: 1000
	};
}

function response(data: unknown, status = 200): Response {
	return { ok: status >= 200 && status < 300, status, json: async () => data } as Response;
}

function stubFetch(handler?: (input: string[]) => unknown) {
	const mock = vi.fn(async (_url: string, init: RequestInit) => {
		const { input } = JSON.parse(String(init.body)) as { input: string[] };
		return response({
			data: input.map((text, index) => ({
				index,
				embedding: handler ? handler(input) : [1, 0]
			}))
		});
	});
	vi.stubGlobal('fetch', mock);
	return mock;
}

describe('DataBankService', () => {
	afterEach(() => vi.unstubAllGlobals());

	it('无模型时禁用，检索和重建零请求', async () => {
		const mock = stubFetch();
		const service = new DataBankService({
			settings: createDefaultDataBankSettings(),
			repo: new MemoryRepository()
		});
		expect(await service.retrieve('查询')).toMatchObject({ status: 'disabled', hits: [] });
		expect(await service.rebuild()).toEqual({ status: 'disabled', indexed: 0 });
		expect(mock).not.toHaveBeenCalled();
	});

	it('关闭时测试、添加、检索和重建均零请求', async () => {
		const mock = stubFetch();
		const repo = new MemoryRepository();
		const service = new DataBankService({ settings: settings(false), repo });
		await expect(service.testConnection()).rejects.toThrow('已关闭');
		const document = await service.addText('笔记', '内容');
		expect(document.status).toBe('empty');
		expect(await service.retrieve('查询')).toMatchObject({ status: 'disabled' });
		expect(await service.rebuild()).toMatchObject({ status: 'disabled' });
		expect(mock).not.toHaveBeenCalled();
		expect(await repo.getAll()).toHaveLength(1);
	});

	it('testConnection 验证模型并持久化身份和实际维度', async () => {
		stubFetch(() => [1, 0, 0]);
		const config = settings();
		config.model.dimensions = undefined;
		config.verifiedIdentity = null;
		config.verifiedDimensions = null;
		const service = new DataBankService({ settings: config, repo: new MemoryRepository() });
		const result = await service.testConnection();
		expect(result).toEqual({ identity: modelIdentity(config.model), dimensions: 3 });
		expect(config.verifiedDimensions).toBe(3);
	});

	it('验证维度不匹配时拒绝启用模型', async () => {
		stubFetch(() => [1]);
		const config = settings();
		config.verifiedIdentity = null;
		config.verifiedDimensions = null;
		const service = new DataBankService({ settings: config, repo: new MemoryRepository() });
		await expect(service.testConnection()).rejects.toThrow('向量维度');
		expect(config.verifiedIdentity).toBeNull();
		expect(await service.rebuild()).toMatchObject({ status: 'disabled' });
	});

	it('重建逐文档嵌入并持久化 ready 状态和向量', async () => {
		const mock = stubFetch();
		const repo = new MemoryRepository();
		const service = new DataBankService({ settings: settings(), repo });
		await service.addText('甲', '第一段内容');
		await service.importText('乙', '第二段内容');
		expect(await repo.getAll()).toEqual(
			expect.arrayContaining([expect.objectContaining({ status: 'empty', chunks: [] })])
		);
		expect(mock).not.toHaveBeenCalled();
		expect(await service.rebuild()).toEqual({ status: 'done', indexed: 2 });
		const documents = await repo.getAll();
		expect(documents).toHaveLength(2);
		expect(documents.every((document) => document.status === 'ready')).toBe(true);
		expect(documents.every((document) => document.chunkCount === 1)).toBe(true);
		expect(documents.every((document) => document.chunks[0]!.vector?.length === 2)).toBe(true);
		expect(documents.every((document) => document.lastIndexedAt !== null)).toBe(true);
	});

	it('维度错误进入 error 状态并保留错误，可重试', async () => {
		const mock = stubFetch(() => [1]);
		const repo = new MemoryRepository();
		const service = new DataBankService({ settings: settings(), repo });
		await service.addText('笔记', '内容');
		await expect(service.rebuild()).rejects.toThrow();
		expect((await repo.getAll())[0]).toMatchObject({ status: 'error', chunks: [] });
		expect((await repo.getAll())[0]!.error).toBeTruthy();
		mock.mockImplementation(async () => response({ data: [{ index: 0, embedding: [1, 0] }] }));
		expect(await service.rebuild()).toEqual({ status: 'done', indexed: 1 });
		expect((await repo.getAll())[0]!.status).toBe('ready');
	});

	it('取消不留下半成品，状态为 cancelled 且可重试', async () => {
		let rejectRequest: ((error: Error) => void) | undefined;
		const mock = vi.fn(
			async (_url: string, init: RequestInit) =>
				new Promise<Response>((_resolve, reject) => {
					init.signal?.addEventListener('abort', () => {
						const error = new Error('aborted');
						error.name = 'AbortError';
						rejectRequest = reject;
						reject(error);
					});
				})
		);
		vi.stubGlobal('fetch', mock);
		const repo = new MemoryRepository();
		const service = new DataBankService({ settings: settings(), repo });
		await service.addText('笔记', '内容');
		const rebuilding = service.rebuild();
		await vi.waitFor(() => expect(mock).toHaveBeenCalledTimes(1));
		service.cancel();
		expect(await rebuilding).toEqual({ status: 'cancelled', indexed: 0 });
		expect((await repo.getAll())[0]).toMatchObject({
			status: 'cancelled',
			chunks: [],
			chunkCount: 0
		});
		expect(rejectRequest).toBeTypeOf('function');
		mock.mockImplementation(async () => response({ data: [{ index: 0, embedding: [1, 0] }] }));
		expect(await service.rebuild()).toEqual({ status: 'done', indexed: 1 });
	});

	it('模型变化使旧索引 stale 并拒绝旧向量', async () => {
		const mock = stubFetch();
		const config = settings();
		const repo = new MemoryRepository();
		const service = new DataBankService({ settings: config, repo });
		await service.addText('笔记', '内容');
		await service.rebuild();
		config.model = { ...config.model, model: 'new-model' };
		config.verifiedIdentity = modelIdentity(config.model);
		expect(await service.retrieve('查询')).toMatchObject({ status: 'empty', hits: [] });
		expect(mock).toHaveBeenCalledTimes(1);
		expect((await repo.getAll())[0]).toMatchObject({ status: 'stale', chunks: [] });
	});

	it('删除文档和全部数据同时删除向量，关闭不删除', async () => {
		stubFetch();
		const repo = new MemoryRepository();
		const config = settings();
		const service = new DataBankService({ settings: config, repo });
		const first = await service.addText('甲', '内容甲');
		const second = await service.addText('乙', '内容乙');
		await service.rebuild();
		await service.deleteDocument(first.id);
		expect(await repo.getAll()).toEqual([
			expect.objectContaining({ id: second.id, chunks: [expect.any(Object)] })
		]);
		config.enabled = false;
		expect(await service.rebuild()).toMatchObject({ status: 'disabled' });
		expect(await repo.getAll()).toHaveLength(1);
		await service.deleteAll();
		expect(await repo.getAll()).toEqual([]);
	});

	it('检索只返回启用且 ready 的匹配来源，带解释和预算', async () => {
		const mock = vi.fn(async (_url: string, init: RequestInit) => {
			const { input } = JSON.parse(String(init.body)) as { input: string[] };
			return response({
				data: input.map((text, index) => ({
					index,
					embedding: text === '乙内容' ? [0, 1] : [1, 0]
				}))
			});
		});
		vi.stubGlobal('fetch', mock);
		const repo = new MemoryRepository();
		const service = new DataBankService({ settings: settings(), repo });
		await service.addText('甲来源', '甲内容');
		const disabled = await service.addText('乙来源', '乙内容');
		await service.setDocumentEnabled(disabled.id, false);
		await service.rebuild();
		mock.mockClear();
		const result = await service.retrieve('甲内容');
		expect(result.status).toBe('ok');
		expect(result.hits).toHaveLength(1);
		expect(result.hits[0]).toMatchObject({ sourceName: '甲来源', score: 1, chunkIndex: 0 });
		expect(result.context).toContain('[甲来源 1 · 分数 1.000]');
		expect(mock).toHaveBeenCalledTimes(1);
		expect(await service.retrieve('甲内容', { topK: 0 })).toMatchObject({
			status: 'empty',
			hits: []
		});
	});

	it('检索预算包含最终注入格式的标题和结尾', async () => {
		stubFetch();
		const config = settings();
		const repo = new MemoryRepository();
		const service = new DataBankService({ settings: config, repo });
		await service.addText('甲来源', '甲内容');
		await service.rebuild();

		const full = await service.retrieve('甲内容');
		expect(full.hits).toHaveLength(1);
		config.tokenBudget = estimateTokens(formatDataBankInjection(full.hits)) - 1;

		expect(await service.retrieve('甲内容')).toMatchObject({
			status: 'empty',
			hits: [],
			reason: '没有达到阈值且符合预算的检索结果'
		});
	});

	it('关闭后已有 ready 索引仍保留且检索零请求', async () => {
		const mock = stubFetch();
		const repo = new MemoryRepository();
		const config = settings();
		const service = new DataBankService({ settings: config, repo });
		await service.addText('笔记', '内容');
		await service.rebuild();
		config.enabled = false;
		mock.mockClear();
		expect(await service.retrieve('内容')).toMatchObject({ status: 'disabled', hits: [] });
		expect(mock).not.toHaveBeenCalled();
		expect((await repo.getAll())[0]).toMatchObject({
			status: 'ready',
			chunks: [expect.any(Object)]
		});
	});
});
