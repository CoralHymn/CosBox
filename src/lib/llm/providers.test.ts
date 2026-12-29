import { describe, expect, it } from 'vitest';
import { DEFAULT_WEB_SEARCH_CONFIG } from '../search/types';
import {
	applyProviderPreset,
	CUSTOM_PROVIDER_ID,
	findProviderPreset,
	isDeepSeekModel,
	LLM_PROVIDER_PRESETS,
	normalizeLlmConfig,
	upgradeLegacyProxyBaseUrl,
	type LlmProviderPreset
} from './providers';
import { DEFAULT_LLM_CONFIG } from './types';

describe('LLM_PROVIDER_PRESETS', () => {
	it('支持可选的展示元数据', () => {
		const preset: LlmProviderPreset = {
			...findProviderPreset('openai')!,
			description: 'OpenAI 模型服务',
			icon: 'globe',
			docsUrl: 'https://platform.openai.com/docs'
		};
		expect(preset.description).toBe('OpenAI 模型服务');
		expect(preset.icon).toBe('globe');
		expect(preset.docsUrl).toBe('https://platform.openai.com/docs');
	});

	it('每个预设字段完整且 id 唯一', () => {
		const ids = new Set<string>();
		for (const preset of LLM_PROVIDER_PRESETS) {
			expect(preset.id.trim()).not.toBe('');
			expect(preset.label.trim()).not.toBe('');
			expect(preset.baseUrl).toMatch(/^https?:\/\//);
			expect(preset).not.toHaveProperty('useProxy');
			expect(preset.defaultModel.trim()).not.toBe('');
			expect(preset.models.length).toBeGreaterThan(0);
			expect(ids.has(preset.id)).toBe(false);
			ids.add(preset.id);
		}
	});

	it('预设 baseUrl 不以斜杠结尾', () => {
		for (const preset of LLM_PROVIDER_PRESETS) {
			expect(preset.baseUrl.endsWith('/')).toBe(false);
		}
	});

	it('默认模型都在候选模型列表内', () => {
		for (const preset of LLM_PROVIDER_PRESETS) {
			expect(preset.models).toContain(preset.defaultModel);
		}
	});

	it('包含订阅/网关类预设（OpenCode GO、GLM Coding Plan 等）', () => {
		expect(findProviderPreset('opencode-go')?.baseUrl).toBe('https://opencode.ai/zen/go/v1');
		expect(findProviderPreset('opencode-go')?.models).toContain('kimi-k2.6');
		expect(findProviderPreset('opencode-zen')?.baseUrl).toBe('https://opencode.ai/zen/v1');
		expect(findProviderPreset('anthropic')?.protocol).toBe('anthropic-messages');
		expect(findProviderPreset('google')?.protocol).toBe('gemini-native');
		expect(findProviderPreset('glm-coding')?.baseUrl).toBe(
			'https://open.bigmodel.cn/api/coding/paas/v4'
		);
		expect(findProviderPreset('minimax')?.baseUrl).toBe('https://api.minimax.io/v1');
		expect(findProviderPreset('cerebras')?.baseUrl).toBe('https://api.cerebras.ai/v1');
	});

	it('Command Code GOAT 使用 OpenAI Chat Completions', () => {
		const preset = findProviderPreset('command-code');
		expect(preset?.label).toBe('Command Code GOAT（订阅）');
		expect(preset?.baseUrl).toBe('https://api.commandcode.ai/provider/v1');
		expect(preset?.protocol).toBeUndefined();
		expect(preset?.requiresApiKey).toBe(true);
		// 默认模型按用户要求选便宜的 mimo，不要退回按 token 计费的 GPT 系。
		expect(preset?.defaultModel).toBe('xiaomi/mimo-v2.5');
		expect(preset?.models).toContain(preset?.defaultModel);
		// 模型 id 必须是 /models 返回的带 org 前缀形式。
		expect(preset?.models).toContain('deepseek/deepseek-v4-pro');
		expect(preset?.models).toContain('zai-org/GLM-5.2');
	});
});

describe('findProviderPreset', () => {
	it('按 id 命中预设', () => {
		expect(findProviderPreset('deepseek')?.label).toBe('DeepSeek');
	});

	it('未知 id（含自定义）返回 undefined', () => {
		expect(findProviderPreset('custom')).toBeUndefined();
		expect(findProviderPreset('not-exist')).toBeUndefined();
	});
});

describe('applyProviderPreset', () => {
	it('填充预设字段并保留已有 apiKey', () => {
		const preset = findProviderPreset('qwen')!;
		const result = applyProviderPreset({ ...DEFAULT_LLM_CONFIG, apiKey: 'keep-me' }, preset);
		expect(result.provider).toBe('openai-compatible');
		expect(result.providerId).toBe('qwen');
		expect(result.baseUrl).toBe(preset.baseUrl);
		expect(result.model).toBe(preset.defaultModel);
		expect(result.apiKey).toBe('keep-me');
		expect(result.protocol).toBe('openai-chat');
		expect(result).not.toHaveProperty('useProxy');
		expect(result.webSearch).toEqual(DEFAULT_LLM_CONFIG.webSearch);
	});

	it('把预设协议带进配置并剥离旧转发字段', () => {
		const preset = findProviderPreset('anthropic')!;
		const legacy = { ...DEFAULT_LLM_CONFIG, useProxy: true };
		const result = applyProviderPreset(legacy, preset);
		expect(result.baseUrl).toBe(preset.baseUrl);
		expect(result.protocol).toBe('anthropic-messages');
		expect(result).not.toHaveProperty('useProxy');
	});
});

describe('upgradeLegacyProxyBaseUrl', () => {
	it('把旧 OpenCode 与 host 前缀升级成绝对端点', () => {
		expect(upgradeLegacyProxyBaseUrl('/llm-proxy/zen/go/v1')).toBe('https://opencode.ai/zen/go/v1');
		expect(upgradeLegacyProxyBaseUrl('/llm-proxy/zen/v1')).toBe('https://opencode.ai/zen/v1');
		expect(upgradeLegacyProxyBaseUrl('/llm-proxy/api.example.com/v1/models?a=1')).toBe(
			'https://api.example.com/v1/models?a=1'
		);
	});

	it('已是绝对端点时保持不变', () => {
		expect(upgradeLegacyProxyBaseUrl('https://api.deepseek.com/v1')).toBe(
			'https://api.deepseek.com/v1'
		);
		expect(upgradeLegacyProxyBaseUrl('http://localhost:11434/v1')).toBe(
			'http://localhost:11434/v1'
		);
	});
});

describe('isDeepSeekModel', () => {
	it('providerId 或模型名命中 DeepSeek 时返回 true', () => {
		expect(isDeepSeekModel({ providerId: 'deepseek', model: 'deepseek-v4-flash' })).toBe(true);
		expect(isDeepSeekModel({ providerId: 'custom', model: 'deepseek-v4-pro' })).toBe(true);
		expect(isDeepSeekModel({ providerId: 'siliconflow', model: 'deepseek-ai/DeepSeek-V3' })).toBe(
			true
		);
	});

	it('非 DeepSeek 配置返回 false', () => {
		expect(isDeepSeekModel({ providerId: 'custom', model: 'gpt-4o-mini' })).toBe(false);
		expect(isDeepSeekModel({ providerId: 'openai', model: 'gpt-5.6-terra' })).toBe(false);
	});
});

describe('normalizeLlmConfig', () => {
	it('空输入回退到默认值（兼容旧版本存储）', () => {
		const result = normalizeLlmConfig({});
		expect(result.provider).toBe(DEFAULT_LLM_CONFIG.provider);
		expect(result.providerId).toBe(CUSTOM_PROVIDER_ID);
		expect(result.baseUrl).toBe(DEFAULT_LLM_CONFIG.baseUrl);
		expect(result.model).toBe(DEFAULT_LLM_CONFIG.model);
		expect(result.webSearch).toEqual(DEFAULT_LLM_CONFIG.webSearch);
	});

	it('世界书选项兼容旧配置并保留显式值', () => {
		expect(normalizeLlmConfig({}).worldInfo).toEqual({
			scanDepth: 0,
			tokenBudget: 2048,
			recursive: true
		});
		expect(
			normalizeLlmConfig({ worldInfo: { scanDepth: 4, tokenBudget: 512, recursive: false } })
				.worldInfo
		).toEqual({ scanDepth: 4, tokenBudget: 512, recursive: false });
		expect(normalizeLlmConfig({ worldInfo: { scanDepth: 2 } }).worldInfo).toEqual({
			scanDepth: 2,
			tokenBudget: 2048,
			recursive: true
		});
	});

	it('保留显式提供的字段', () => {
		const result = normalizeLlmConfig({
			provider: 'openai-compatible',
			providerId: 'deepseek',
			baseUrl: 'https://api.deepseek.com/v1',
			apiKey: 'k',
			model: 'deepseek-chat',
			temperature: 0.3,
			maxTokens: 2048,
			webSearch: {
				enabled: true,
				provider: 'serper',
				apiKey: 's',
				maxResults: 8
			}
		});
		expect(result.provider).toBe('openai-compatible');
		expect(result.providerId).toBe('deepseek');
		expect(result.baseUrl).toBe('https://api.deepseek.com/v1');
		expect(result.temperature).toBe(0.3);
		expect(result.maxTokens).toBe(2048);
		expect(result.webSearch).toEqual({
			enabled: true,
			provider: 'serper',
			apiKey: 's',
			maxResults: 8
		});
	});

	it('webSearch 部分缺省时逐字段回退默认值', () => {
		const result = normalizeLlmConfig({ webSearch: { enabled: true } });
		expect(result.webSearch.enabled).toBe(true);
		expect(result.webSearch.provider).toBe(DEFAULT_WEB_SEARCH_CONFIG.provider);
		expect(result.webSearch.apiKey).toBe(DEFAULT_WEB_SEARCH_CONFIG.apiKey);
		expect(result.webSearch.maxResults).toBe(DEFAULT_WEB_SEARCH_CONFIG.maxResults);
	});

	it('保留 modelContextWindow，缺省时为 256k', () => {
		const result = normalizeLlmConfig({ modelContextWindow: 65_536 });
		expect(result.modelContextWindow).toBe(65_536);
		expect(normalizeLlmConfig({}).modelContextWindow).toBe(262_144);
	});

	it('保留 autoCompact 与 compactThreshold，缺省回退默认', () => {
		const result = normalizeLlmConfig({ autoCompact: false, compactThreshold: 0.6 });
		expect(result.autoCompact).toBe(false);
		expect(result.compactThreshold).toBe(0.6);
		expect(normalizeLlmConfig({}).autoCompact).toBe(true);
		expect(normalizeLlmConfig({}).compactThreshold).toBe(0.8);
	});

	it('保留 stream，缺省回退 true', () => {
		expect(normalizeLlmConfig({ stream: true }).stream).toBe(true);
		expect(normalizeLlmConfig({}).stream).toBe(true);
		expect(normalizeLlmConfig({ stream: false }).stream).toBe(false);
	});

	it('允许 AI 自主修改状态缺省开启', () => {
		expect(normalizeLlmConfig({}).allowAiStateTools).toBe(true);
		expect(normalizeLlmConfig({ allowAiStateTools: false }).allowAiStateTools).toBe(false);
	});

	it('保留模型服务列表与智能体绑定，缺省时为空', () => {
		const service = {
			id: 's1',
			label: '服务',
			provider: 'openai-compatible' as const,
			providerId: 'deepseek',
			baseUrl: 'https://api.deepseek.com/v1',
			apiKey: 'k',
			models: [{ id: 'm1', model: 'deepseek-v4-flash' }],
			createdAt: 1
		};
		const result = normalizeLlmConfig({
			modelServices: [service],
			agentModelId: 's1',
			agentModelEntryId: 'm1'
		});
		expect(result.modelServices).toEqual([{ ...service, protocol: 'openai-chat' }]);
		expect(result.agentModelId).toBe('s1');
		expect(result.agentModelEntryId).toBe('m1');
		const empty = normalizeLlmConfig({});
		expect(empty.modelServices).toEqual([]);
		expect(empty.agentModelId).toBe('');
		expect(empty.agentModelEntryId).toBe('');
	});

	it('旧存档三角色绑定迁移为智能体', () => {
		const result = normalizeLlmConfig({
			chatModelId: 's1',
			chatModelEntryId: 'm1',
			judgeModelId: 'j',
			generatorModelId: 'g'
		});
		expect(result.agentModelId).toBe('s1');
		expect(result.agentModelEntryId).toBe('m1');
	});

	it('llmStateConfirm 迁移为决策模型补执行开关', () => {
		expect(normalizeLlmConfig({ llmStateConfirm: true }).decisionConfirm).toBe(true);
		expect(normalizeLlmConfig({}).decisionConfirm).toBe(false);
	});

	it('旧转发字段被剥离，旧式 /llm-proxy 地址升级，协议缺省为 openai-chat', () => {
		const result = normalizeLlmConfig({
			baseUrl: 'https://opencode.ai/zen/v1',
			useProxy: true,
			decisionModel: { useProxy: true }
		} as never);
		expect(result).not.toHaveProperty('useProxy');
		expect(result.decisionModel).not.toHaveProperty('useProxy');
		expect(result.protocol).toBe('openai-chat');
		const legacy = normalizeLlmConfig({ baseUrl: '/llm-proxy/zen/go/v1' });
		expect(legacy.baseUrl).toBe('https://opencode.ai/zen/go/v1');
		expect(legacy).not.toHaveProperty('useProxy');
	});

	it.each([
		[
			'anthropic',
			'https://api.anthropic.com/v1',
			undefined,
			'anthropic-messages',
			'https://api.anthropic.com/v1'
		],
		[
			'google',
			'https://generativelanguage.googleapis.com/v1beta/openai',
			undefined,
			'gemini-native',
			'https://generativelanguage.googleapis.com/v1beta'
		],
		[
			'google',
			'https://example.com/v1beta/openai',
			'openai-chat',
			'openai-chat',
			'https://example.com/v1beta/openai'
		],
		['custom', 'https://example.com/v1', undefined, 'openai-chat', 'https://example.com/v1']
	] as const)(
		'旧 %s 顶层配置迁移协议',
		(providerId, baseUrl, protocol, expectedProtocol, expectedUrl) => {
			const result = normalizeLlmConfig({ providerId, baseUrl, protocol });
			expect(result.protocol).toBe(expectedProtocol);
			expect(result.baseUrl).toBe(expectedUrl);
		}
	);

	it('归一化模型服务时升级旧地址并剥离转发字段', () => {
		const legacyService = {
			id: 's',
			label: 'legacy',
			provider: 'openai-compatible' as const,
			providerId: 'custom',
			baseUrl: '/llm-proxy/zen/v1',
			useProxy: true,
			apiKey: 'k',
			models: [],
			createdAt: 1
		};
		const result = normalizeLlmConfig({ modelServices: [legacyService] });
		expect(result.modelServices?.[0]?.baseUrl).toBe('https://opencode.ai/zen/v1');
		expect(result.modelServices?.[0]).not.toHaveProperty('useProxy');
	});
});
