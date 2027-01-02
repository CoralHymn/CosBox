import { describe, expect, it } from 'vitest';
import {
	bindingValue,
	deriveModelPickerOptions,
	ensureModelServiceBindings,
	findModelEntry,
	findModelService,
	groupModelServicesByProvider,
	normalizeModelEntry,
	normalizeModelService,
	parseBindingValue,
	resolveModelPickerOption,
	resolveServiceConfig
} from './model-services';
import {
	DEFAULT_LLM_CONFIG,
	DEFAULT_MODEL_CONTEXT_WINDOW,
	DEFAULT_MODEL_MAX_TOKENS,
	MODEL_CONTEXT_OPTIONS
} from './types';
import type { ModelService } from './types';

const BASE = {
	...DEFAULT_LLM_CONFIG,
	provider: 'openai-compatible' as const,
	providerId: 'deepseek',
	baseUrl: 'https://api.deepseek.com/v1',
	apiKey: 'main-key',
	model: 'deepseek-v4-flash',
	maxTokens: 4096,
	modelContextWindow: 256_000
};

function service(overrides: Partial<ModelService> = {}): ModelService {
	return {
		id: 's1',
		label: '服务',
		provider: 'openai-compatible',
		providerId: 'deepseek',
		baseUrl: 'https://api.deepseek.com/v1',
		apiKey: 'k',
		models: [
			{ id: 'm1', model: 'deepseek-v4-flash', contextWindow: 256_000, maxTokens: 4096 },
			{ id: 'm2', model: 'deepseek-v4-pro', contextWindow: 256_000, maxTokens: 8192 }
		],
		createdAt: 1,
		...overrides
	};
}

describe('normalizeModelEntry', () => {
	it('补全 id、清理数值', () => {
		const entry = normalizeModelEntry({
			model: ' kimi-k3 ',
			contextWindow: 128_000.9,
			maxTokens: 0
		});
		expect(entry.id).not.toBe('');
		expect(entry.model).toBe('kimi-k3');
		expect(entry.contextWindow).toBe(128_000);
		expect(entry.maxTokens).toBe(DEFAULT_MODEL_MAX_TOKENS);
		expect(entry.hidden).toBeUndefined();
	});

	it('保留模型隐藏标记', () => {
		expect(normalizeModelEntry({ model: 'hidden-model', hidden: true }).hidden).toBe(true);
	});

	it.each([undefined, 0, -1, Number.NaN])(
		'未设置或非法上下文 %s 默认保存 256k',
		(contextWindow) => {
			expect(normalizeModelEntry({ model: 'm', contextWindow }).contextWindow).toBe(262_144);
		}
	);

	it('新增模型默认选中并保存 256k', () => {
		expect(normalizeModelEntry({ model: 'new-model' })).toMatchObject({
			contextWindow: DEFAULT_MODEL_CONTEXT_WINDOW,
			maxTokens: DEFAULT_MODEL_MAX_TOKENS
		});
	});

	it.each([undefined, 0, -1, Number.NaN])('空或非法输出 %s 按 32k 保存', (maxTokens) => {
		expect(normalizeModelEntry({ model: 'm', maxTokens }).maxTokens).toBe(32_768);
	});

	it.each(MODEL_CONTEXT_OPTIONS)('保留上下文选项 $label 的精确 token 值', (option) => {
		expect(normalizeModelEntry({ model: 'm', contextWindow: option.value }).contextWindow).toBe(
			option.value
		);
	});

	it('读取与保存不把旧自定义上下文改成下拉选项', () => {
		const entry = normalizeModelEntry({ model: 'legacy', contextWindow: 4096, maxTokens: 0 });
		expect(entry).toMatchObject({ contextWindow: 4096, maxTokens: 32_768 });
	});
});

describe('normalizeModelService', () => {
	it('保留多模型条目并清理输入', () => {
		const service = normalizeModelService({
			label: '  小模型  ',
			provider: 'openai-compatible',
			providerId: 'moonshot',
			baseUrl: 'https://api.moonshot.cn/v1/',
			apiKey: '  key  ',
			models: [
				{ model: 'kimi-k3', contextWindow: 128_000.9, maxTokens: 2048.9 },
				{ model: 'kimi-k2.5' }
			],
			notes: ' 备注 '
		});
		expect(service.id).not.toBe('');
		expect(service.label).toBe('小模型');
		expect(service.baseUrl).toBe('https://api.moonshot.cn/v1');
		expect(service.apiKey).toBe('key');
		expect(service.models).toHaveLength(2);
		expect(service.models[0]).toMatchObject({
			model: 'kimi-k3',
			contextWindow: 128_000,
			maxTokens: 2048
		});
		expect(service.models[1]).toMatchObject({
			model: 'kimi-k2.5',
			contextWindow: DEFAULT_MODEL_CONTEXT_WINDOW,
			maxTokens: DEFAULT_MODEL_MAX_TOKENS
		});
		expect(service.notes).toBe('备注');
	});

	it('兼容旧草稿：顶层 model/contextWindow/maxTokens 转成单条模型条目', () => {
		const draft = {
			label: '',
			provider: 'openai-compatible' as const,
			providerId: 'custom',
			baseUrl: '',
			apiKey: '',
			models: [],
			model: 'deepseek-v4-flash',
			contextWindow: 256_000,
			maxTokens: 4096
		};
		const service = normalizeModelService(draft);
		expect(service.models).toHaveLength(1);
		expect(service.models[0]!.model).toBe('deepseek-v4-flash');
		expect(service.models[0]!.contextWindow).toBe(256_000);
		expect(service.models[0]!.maxTokens).toBe(4096);
	});

	it('demo 服务 providerId 归一到 custom', () => {
		const service = normalizeModelService({
			label: 'demo',
			provider: 'demo',
			providerId: 'whatever',
			baseUrl: '',
			apiKey: '',
			models: [{ model: 'demo' }]
		});
		expect(service.provider).toBe('demo');
		expect(service.providerId).toBe('custom');
	});

	it('旧转发字段被剥离，协议缺省为 openai-chat', () => {
		const service = normalizeModelService({
			label: 'OpenCode',
			provider: 'openai-compatible',
			providerId: 'opencode-go',
			baseUrl: 'https://opencode.ai/zen/go/v1/',
			useProxy: true,
			apiKey: 'k',
			models: [{ model: 'kimi-k2.6' }]
		} as never);
		expect(service.baseUrl).toBe('https://opencode.ai/zen/go/v1');
		expect(service.protocol).toBe('openai-chat');
		expect(service).not.toHaveProperty('useProxy');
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
		[
			'deepseek',
			'https://api.deepseek.com/v1',
			undefined,
			'openai-chat',
			'https://api.deepseek.com/v1'
		]
	] as const)(
		'旧 %s 服务迁移协议 %s',
		(providerId, baseUrl, protocol, expectedProtocol, expectedUrl) => {
			const service = normalizeModelService({
				label: 'legacy',
				provider: 'openai-compatible',
				providerId,
				baseUrl,
				protocol,
				apiKey: 'k',
				models: [{ model: 'm' }]
			});
			expect(service.protocol).toBe(expectedProtocol);
			expect(service.baseUrl).toBe(expectedUrl);
		}
	);

	it('旧草稿把通道藏在 baseUrl 前缀里，归一化时升级为绝对地址', () => {
		const upgraded = normalizeModelService({
			label: 'OpenCode',
			provider: 'openai-compatible',
			providerId: 'opencode-go',
			baseUrl: '/llm-proxy/zen/go/v1',
			apiKey: 'k',
			models: [{ model: 'kimi-k2.6' }]
		});
		expect(upgraded.baseUrl).toBe('https://opencode.ai/zen/go/v1');
		expect(upgraded).not.toHaveProperty('useProxy');
	});
});

describe('resolveServiceConfig', () => {
	it('按服务 + 模型条目合成请求配置', () => {
		const config = {
			...BASE,
			modelServices: [
				service({
					id: 'cheap',
					providerId: 'moonshot',
					baseUrl: 'https://api.moonshot.cn/v1',
					apiKey: 'cheap-key',
					models: [
						{ id: 'k3', model: 'kimi-k3', contextWindow: 128_000, maxTokens: 1024 },
						{ id: 'k2', model: 'kimi-k2.5' }
					]
				})
			],
			agentModelId: 'cheap',
			agentModelEntryId: 'k3'
		};
		const resolved = resolveServiceConfig(config);
		expect(resolved.providerId).toBe('moonshot');
		expect(resolved.baseUrl).toBe('https://api.moonshot.cn/v1');
		expect(resolved.apiKey).toBe('cheap-key');
		expect(resolved.model).toBe('kimi-k3');
		expect(resolved.modelContextWindow).toBe(128_000);
		expect(resolved.maxTokens).toBe(1024);
		expect(resolved.protocol).toBe('openai-chat');
	});

	it('服务协议覆盖主配置协议', () => {
		const config = {
			...BASE,
			modelServices: [
				service({
					id: 'go',
					providerId: 'opencode-go',
					baseUrl: 'https://opencode.ai/zen/go/v1',
					protocol: 'anthropic-messages',
					apiKey: 'k',
					models: [{ id: 'm', model: 'kimi-k2.6' }]
				})
			],
			agentModelId: 'go',
			agentModelEntryId: 'm'
		};
		const resolved = resolveServiceConfig(config);
		expect(resolved.baseUrl).toBe('https://opencode.ai/zen/go/v1');
		expect(resolved.protocol).toBe('anthropic-messages');
	});

	it('模型条目缺省时用服务第一条；上下文字段缺省时默认 256k', () => {
		const config = {
			...BASE,
			modelServices: [
				service({
					id: 's',
					providerId: 'custom',
					baseUrl: '',
					apiKey: '',
					models: [{ id: 'only', model: 'm' }]
				})
			],
			agentModelId: 's',
			agentModelEntryId: ''
		};
		const resolved = resolveServiceConfig(config);
		expect(resolved.model).toBe('m');
		expect(resolved.modelContextWindow).toBe(262_144);
		expect(resolved.maxTokens).toBe(DEFAULT_MODEL_MAX_TOKENS);
	});

	it.each([undefined, 0, -1])('模型输出 %s 在请求配置中回退 32k', (maxTokens) => {
		const resolved = resolveServiceConfig({
			...BASE,
			modelServices: [
				service({ models: [{ id: 'm', model: 'm', contextWindow: 4096, maxTokens }] })
			],
			agentModelId: 's1',
			agentModelEntryId: 'm'
		});
		expect(resolved.maxTokens).toBe(DEFAULT_MODEL_MAX_TOKENS);
		expect(resolved.modelContextWindow).toBe(4096);
	});

	it('模型未设置上下文时请求配置使用 256k', () => {
		const resolved = resolveServiceConfig({
			...BASE,
			modelServices: [service({ models: [{ id: 'm', model: 'm' }] })],
			agentModelId: 's1',
			agentModelEntryId: 'm'
		});
		expect(resolved.modelContextWindow).toBe(262_144);
	});

	it('智能体未绑定或服务/条目缺失时回退主配置', () => {
		const unbound = resolveServiceConfig(BASE);
		expect(unbound.model).toBe(BASE.model);
		expect(unbound.apiKey).toBe(BASE.apiKey);
		const missing = resolveServiceConfig({ ...BASE, agentModelId: 'missing' });
		expect(missing.model).toBe(BASE.model);
		const noEntry = resolveServiceConfig({
			...BASE,
			modelServices: [service({ models: [] })],
			agentModelId: 's1'
		});
		expect(noEntry.model).toBe(BASE.model);
	});
});

describe('ensureModelServiceBindings', () => {
	it('老存档无服务时生成「默认模型」并绑定智能体与条目', () => {
		const migrated = ensureModelServiceBindings(BASE);
		expect(migrated.modelServices).toHaveLength(1);
		const service = migrated.modelServices![0]!;
		expect(service.id).toBe('default');
		expect(service.label).toBe('默认模型');
		expect(service.providerId).toBe('deepseek');
		expect(service.apiKey).toBe('main-key');
		expect(service.models[0]!.model).toBe('deepseek-v4-flash');
		expect(migrated.agentModelId).toBe('default');
		expect(migrated.agentModelEntryId).toBe(service.models[0]!.id);
	});

	it('已存服务的旧式 /llm-proxy 相对地址在自愈时升级', () => {
		const legacy = service({
			baseUrl: '/llm-proxy/zen/go/v1',
			models: [{ id: 'm', model: 'kimi-k2.6' }]
		});
		const migrated = ensureModelServiceBindings({
			...BASE,
			modelServices: [legacy],
			agentModelId: 's1'
		});
		const upgraded = migrated.modelServices![0]!;
		expect(upgraded.baseUrl).toBe('https://opencode.ai/zen/go/v1');
		expect(upgraded).not.toHaveProperty('useProxy');
		// 未命中旧格式的服务保持原样。
		expect(
			ensureModelServiceBindings({ ...BASE, modelServices: [service()] }).modelServices![0]!.baseUrl
		).toBe('https://api.deepseek.com/v1');
	});

	it('老格式服务（顶层 model）迁移为单条模型条目', () => {
		const legacy = {
			...service(),
			models: undefined,
			model: 'deepseek-v4-pro',
			contextWindow: 256_000,
			maxTokens: 8192
		} as unknown as ModelService;
		const migrated = ensureModelServiceBindings({
			...BASE,
			modelServices: [legacy],
			agentModelId: 's1'
		});
		expect(migrated.modelServices![0]!.models).toHaveLength(1);
		expect(migrated.modelServices![0]!.models[0]!.model).toBe('deepseek-v4-pro');
		expect(migrated.agentModelEntryId).toBe(migrated.modelServices![0]!.models[0]!.id);
	});

	it('旧服务条目空输出补 32k，自定义上下文原样保留', () => {
		const migrated = ensureModelServiceBindings({
			...BASE,
			modelServices: [
				service({ models: [{ id: 'm', model: 'legacy', contextWindow: 4096, maxTokens: 0 }] })
			],
			agentModelId: 's1'
		});
		expect(migrated.modelServices![0]!.models[0]).toMatchObject({
			contextWindow: 4096,
			maxTokens: DEFAULT_MODEL_MAX_TOKENS
		});
	});

	it('角色条目 id 缺失或不存在时回退该服务第一条', () => {
		const migrated = ensureModelServiceBindings({
			...BASE,
			modelServices: [service()],
			agentModelId: 's1',
			agentModelEntryId: 'missing'
		});
		expect(migrated.agentModelEntryId).toBe('m1');
	});
});

describe('groupModelServicesByProvider', () => {
	it('demo 独立分组，预设按 providerId 合并，自定义端点按账号独立分组', () => {
		const deepseekMain = service({ id: 'ds-main', label: 'DeepSeek 主账号' });
		const deepseekBackup = service({ id: 'ds-backup', label: 'DeepSeek 备用账号' });
		const demo = service({
			id: 'demo',
			label: '演示账号',
			provider: 'demo',
			providerId: 'custom',
			models: [{ id: 'demo-model', model: 'demo' }]
		});
		const custom = service({
			id: 'local',
			label: '本地网关',
			providerId: 'custom',
			models: [{ id: 'local-model', model: 'llama3' }]
		});
		const unknown = service({
			id: 'unknown',
			label: '私有网关',
			providerId: 'private-gateway',
			models: [{ id: 'private-model', model: 'private-model' }]
		});
		const groups = groupModelServicesByProvider({
			...BASE,
			modelServices: [deepseekMain, demo, custom, deepseekBackup, unknown],
			agentModelId: 'ds-backup',
			agentModelEntryId: 'm2'
		});

		expect(groups.map((group) => group.key)).toEqual([
			'deepseek',
			'demo',
			'custom:local',
			'custom:unknown'
		]);
		expect(groups[0]).toMatchObject({
			providerId: 'deepseek',
			providerLabel: 'DeepSeek',
			services: [deepseekMain, deepseekBackup],
			modelCount: 4,
			activeServiceId: 'ds-backup'
		});
		expect(groups[1]).toMatchObject({
			providerId: 'custom',
			providerLabel: '演示模式',
			services: [demo],
			modelCount: 1,
			activeServiceId: ''
		});
		expect(groups[2]).toMatchObject({
			providerId: 'custom',
			providerLabel: '本地网关',
			services: [custom],
			modelCount: 1,
			activeServiceId: ''
		});
		expect(groups[3]).toMatchObject({
			providerId: 'private-gateway',
			providerLabel: '私有网关',
			modelCount: 1
		});
	});

	it('没有已保存服务时用顶层主配置生成默认分组', () => {
		const groups = groupModelServicesByProvider({ ...BASE, modelServices: [] });
		expect(groups).toHaveLength(1);
		expect(groups[0]).toMatchObject({
			key: 'deepseek',
			providerLabel: 'DeepSeek',
			modelCount: 1,
			activeServiceId: 'default'
		});
		expect(groups[0]!.services[0]).toMatchObject({
			id: 'default',
			label: '默认模型',
			models: [{ id: 'm-default', model: BASE.model, contextWindow: BASE.modelContextWindow }]
		});
	});
});

describe('deriveModelPickerOptions', () => {
	it('展开服务与模型条目，并补齐展示字段和全局数值回退', () => {
		const options = deriveModelPickerOptions({
			...BASE,
			modelServices: [
				service({
					id: 'ds-main',
					label: 'DeepSeek 主账号',
					models: [
						{
							id: 'flash',
							model: 'deepseek-v4-flash',
							contextWindow: 128_000,
							maxTokens: 2048
						},
						{ id: 'pro', model: 'deepseek-v4-pro' }
					]
				}),
				service({
					id: 'demo',
					label: '演示账号',
					provider: 'demo',
					providerId: 'custom',
					models: [{ id: 'demo-model', model: 'demo' }]
				}),
				service({
					id: 'local',
					label: '本地网关',
					providerId: 'custom',
					models: [{ id: 'local-model', model: 'llama3' }]
				})
			]
		});

		expect(options).toEqual([
			{
				value: 'ds-main::flash',
				serviceId: 'ds-main',
				entryId: 'flash',
				providerId: 'deepseek',
				providerLabel: 'DeepSeek',
				accountLabel: 'DeepSeek 主账号',
				model: 'deepseek-v4-flash',
				contextWindow: 128_000,
				maxTokens: 2048
			},
			{
				value: 'ds-main::pro',
				serviceId: 'ds-main',
				entryId: 'pro',
				providerId: 'deepseek',
				providerLabel: 'DeepSeek',
				accountLabel: 'DeepSeek 主账号',
				model: 'deepseek-v4-pro',
				contextWindow: DEFAULT_MODEL_CONTEXT_WINDOW,
				maxTokens: DEFAULT_MODEL_MAX_TOKENS
			},
			{
				value: 'demo::demo-model',
				serviceId: 'demo',
				entryId: 'demo-model',
				providerId: 'custom',
				providerLabel: '演示模式',
				accountLabel: '演示账号',
				model: 'demo',
				contextWindow: DEFAULT_MODEL_CONTEXT_WINDOW,
				maxTokens: DEFAULT_MODEL_MAX_TOKENS
			},
			{
				value: 'local::local-model',
				serviceId: 'local',
				entryId: 'local-model',
				providerId: 'custom',
				providerLabel: '本地网关',
				accountLabel: '本地网关',
				model: 'llama3',
				contextWindow: DEFAULT_MODEL_CONTEXT_WINDOW,
				maxTokens: DEFAULT_MODEL_MAX_TOKENS
			}
		]);
	});

	it('modelServices 为空时回退顶层主配置或 demo 选项', () => {
		expect(deriveModelPickerOptions({ ...BASE, modelServices: undefined })).toEqual([
			{
				value: 'default::m-default',
				serviceId: 'default',
				entryId: 'm-default',
				providerId: 'deepseek',
				providerLabel: 'DeepSeek',
				accountLabel: '默认模型',
				model: BASE.model,
				contextWindow: BASE.modelContextWindow,
				maxTokens: BASE.maxTokens
			}
		]);
		const demo = deriveModelPickerOptions({ ...DEFAULT_LLM_CONFIG, modelServices: [] });
		expect(demo).toHaveLength(1);
		expect(demo[0]).toMatchObject({
			value: 'default::m-default',
			providerId: 'custom',
			providerLabel: '演示模式',
			accountLabel: '默认模型',
			model: DEFAULT_LLM_CONFIG.model
		});
	});

	it('隐藏模型不进入模型选择器', () => {
		const options = deriveModelPickerOptions({
			...BASE,
			modelServices: [
				service({
					id: 'ds-main',
					models: [
						{ id: 'shown', model: 'deepseek-v4-flash' },
						{ id: 'hidden', model: 'deepseek-v4-pro', hidden: true }
					]
				})
			]
		});
		expect(options.map((option) => option.value)).toEqual(['ds-main::shown']);
	});
});

describe('resolveModelPickerOption', () => {
	const config = {
		...BASE,
		modelServices: [service({ id: 'ds' }), service({ id: 'local', providerId: 'custom' })],
		agentModelId: 'ds',
		agentModelEntryId: 'm2'
	};

	it('显式值优先，缺省或非法值回退当前绑定', () => {
		expect(resolveModelPickerOption(config, 'ds::m1')).toMatchObject({
			serviceId: 'ds',
			entryId: 'm1'
		});
		expect(resolveModelPickerOption(config)).toMatchObject({
			serviceId: 'ds',
			entryId: 'm2'
		});
		expect(resolveModelPickerOption(config, 'missing')).toMatchObject({
			serviceId: 'ds',
			entryId: 'm2'
		});
	});

	it('绑定条目缺失时取该服务首条，服务缺失时取首个选项', () => {
		expect(resolveModelPickerOption({ ...config, agentModelEntryId: 'missing' })).toMatchObject({
			serviceId: 'ds',
			entryId: 'm1'
		});
		expect(resolveModelPickerOption({ ...config, agentModelId: 'missing' })).toMatchObject({
			serviceId: 'ds',
			entryId: 'm1'
		});
		expect(resolveModelPickerOption({ ...config, agentModelId: '' })).toMatchObject({
			serviceId: 'ds',
			entryId: 'm1'
		});
	});

	it('回退顶层配置时可解析默认选项，没有模型条目时返回 null', () => {
		expect(resolveModelPickerOption({ ...BASE, modelServices: [] })).toMatchObject({
			value: 'default::m-default'
		});
		expect(
			resolveModelPickerOption({ ...BASE, modelServices: [service({ models: [] })] })
		).toBeNull();
	});
});

describe('helpers', () => {
	it('findModelService / findModelEntry 查找与首条回退', () => {
		const modelService = service();
		const config = { ...BASE, modelServices: [modelService] };
		expect(findModelService(config, 's1')).toBe(modelService);
		expect(findModelService(config, 'nope')).toBeUndefined();
		expect(findModelEntry(modelService, 'm2')?.model).toBe('deepseek-v4-pro');
		expect(findModelEntry(modelService, 'missing')?.id).toBe('m1');
	});

	it('bindingValue / parseBindingValue 往返', () => {
		const value = bindingValue('s1', 'm2');
		expect(value).toBe('s1::m2');
		expect(parseBindingValue(value)).toEqual({ serviceId: 's1', entryId: 'm2' });
		expect(parseBindingValue('bad')).toBeNull();
		expect(parseBindingValue('a::')).toBeNull();
		expect(parseBindingValue('::b')).toBeNull();
	});
});
