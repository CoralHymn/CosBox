import { afterEach, describe, expect, it, vi } from 'vitest';
import { OpenAIEmbeddingClient } from './embeddings';
import { toRelayUrl } from '../platform/relay-host';

const config = {
	baseUrl: 'https://example.test/v1///',
	apiKey: 'test-key',
	model: 'embed-model',
	dimensions: 2
};

function response(data: unknown, status = 200): Response {
	return { ok: status >= 200 && status < 300, status, json: async () => data } as Response;
}

function stubFetch(payload: unknown, status = 200) {
	const mock = vi.fn(async () => response(payload, status));
	vi.stubGlobal('fetch', mock);
	return mock;
}

describe('OpenAIEmbeddingClient', () => {
	afterEach(() => vi.unstubAllGlobals());

	it('test 只请求 /embeddings 并返回检测维度', async () => {
		const mock = stubFetch({ data: [{ index: 0, embedding: [0.1, 0.2, 0.3] }] });
		const result = await new OpenAIEmbeddingClient().test({ ...config, dimensions: undefined });
		expect(result.dimensions).toBe(3);
		expect(result.identity).toContain('embed-model');
		expect(mock).toHaveBeenCalledTimes(1);
		const [url, init] = mock.mock.calls[0] as unknown as [string, RequestInit];
		expect(url).toBe(toRelayUrl('https://example.test/v1/embeddings'));
		expect(JSON.parse(String(init.body))).toEqual({
			model: 'embed-model',
			input: ['Data bank embedding connection test.'],
			encoding_format: 'float'
		});
	});

	it('每批最多 32 条并按 index 还原顺序', async () => {
		const mock = vi.fn(async (_url: string, init: RequestInit) => {
			const { input } = JSON.parse(String(init.body)) as { input: string[] };
			return response({
				data: input
					.map((text, index) => ({ index, embedding: [Number(text.slice(5)), 1] }))
					.reverse()
			});
		});
		vi.stubGlobal('fetch', mock);
		const vectors = await new OpenAIEmbeddingClient().embed(
			Array.from({ length: 65 }, (_, index) => `text-${index}`),
			config
		);
		expect(mock).toHaveBeenCalledTimes(3);
		expect(mock.mock.calls.map((call) => JSON.parse(String(call[1]?.body)).input.length)).toEqual([
			32, 32, 1
		]);
		expect(vectors[64]).toEqual([64, 1]);
	});

	it.each([
		{ data: [{ index: 0, embedding: [1] }] },
		{ data: [{ index: 1, embedding: [1, 2] }] },
		{ data: [{ index: 0, embedding: [1, Number.NaN] }] },
		{ data: [{ index: 0, embedding: [] }] },
		{
			data: [
				{ index: 0, embedding: [1, 2] },
				{ index: 0, embedding: [1, 2] }
			]
		},
		{ data: [] }
	])('拒绝无效向量响应 %#', async (payload) => {
		stubFetch(payload);
		await expect(new OpenAIEmbeddingClient().embed(['private-content'], config)).rejects.toThrow();
	});

	it('错误不泄漏 key 或请求正文', async () => {
		stubFetch({ error: { message: 'test-key private-content' } }, 401);
		await expect(new OpenAIEmbeddingClient().embed(['private-content'], config)).rejects.toThrow(
			'嵌入服务请求失败（HTTP 401）'
		);
		try {
			await new OpenAIEmbeddingClient().embed(['private-content'], config);
		} catch (error) {
			expect(String(error)).not.toContain(config.apiKey);
			expect(String(error)).not.toContain('private-content');
		}
	});
});
