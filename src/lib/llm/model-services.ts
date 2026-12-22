import { newId } from '../utils/id';
import { CUSTOM_PROVIDER_ID, findProviderPreset, upgradeLegacyProxyBaseUrl } from './providers';
import type { LlmConfig, ModelEntry, ModelService } from './types';

/** 模型服务角色的中文标签（设置页分配区展示）。 */
export const AGENT_MODEL_LABEL = '智能体';

/** 老存档回退到顶层配置时使用的服务与模型条目 id。 */
const FALLBACK_MODEL_SERVICE_ID = 'default';
const FALLBACK_MODEL_ENTRY_ID = 'm-default';

/** 模型条目草稿：编辑表单里的一行模型。 */
export interface ModelEntryDraft {
	id?: string;
	model: string;
	contextWindow?: number;
	maxTokens?: number;
	hidden?: boolean;
}

/** 模型服务草稿：编辑表单的输入（id 缺省时新建）。 */
export interface ModelServiceDraft {
	id?: string;
	label: string;
	provider: ModelService['provider'];
	providerId: string;
	baseUrl: string;
	useProxy?: boolean;
	apiKey: string;
	models: ModelEntryDraft[];
	notes?: string;
	createdAt?: number;
	enabled?: boolean;
	headers?: Record<string, string>;
	icon?: string;
	providerName?: string;
	protocol?: 'openai-chat';
}

/** 模型选择器按服务商分组后的账号组。 */
export interface ModelProviderGroup {
	/** 分组键；demo 与 custom 始终分别独立分组。 */
	key: string;
	/** 组内服务使用的配置 providerId；demo 在配置中通常为 custom。 */
	providerId: string;
	providerLabel: string;
	services: ModelService[];
	modelCount: number;
	/** 当前智能体绑定且属于该组的服务 id；未绑定时为空串。 */
	activeServiceId: string;
}

/** 输入框模型选择器的单个扁平选项。 */
export interface ModelPickerOption {
	value: string;
	serviceId: string;
	entryId: string;
	providerId: string;
	providerLabel: string;
	accountLabel: string;
	model: string;
	contextWindow?: number;
	maxTokens?: number;
}

/** 归一化一个模型条目（去空白、数值钳制、id 缺省生成）。 */
export function normalizeModelEntry(draft: ModelEntryDraft): ModelEntry {
	return {
		id: draft.id?.trim() !== '' && draft.id !== undefined ? draft.id : newId(),
		model: draft.model.trim() || 'gpt-4o-mini',
		...(draft.contextWindow !== undefined && draft.contextWindow > 0
			? { contextWindow: Math.floor(draft.contextWindow) }
			: {}),
		...(draft.maxTokens !== undefined && draft.maxTokens > 0
			? { maxTokens: Math.floor(draft.maxTokens) }
			: {}),
		...(draft.hidden === true ? { hidden: true } : {})
	};
}

/**
 * 归一化并校验一个模型服务草稿（缺省值补全、数值钳制）。
 * 兼容旧草稿：仍可能带顶层 model/contextWindow/maxTokens，会自动转成单条模型条目。
 */
export function normalizeModelService(draft: ModelServiceDraft): ModelService {
	const now = Date.now();
	const endpoint = upgradeLegacyProxyBaseUrl(
		draft.baseUrl.trim().replace(/\/+$/, ''),
		draft.useProxy
	);
	const legacyModel = (draft as unknown as { model?: string }).model?.trim() ?? '';
	const label = draft.label.trim() || legacyModel || '未命名服务';
	const models = draft.models.map(normalizeModelEntry);
	if (models.length === 0 && legacyModel !== '') {
		models.push({
			id: 'm-default',
			model: legacyModel,
			...((draft as unknown as { contextWindow?: number }).contextWindow !== undefined
				? {
						contextWindow: Math.floor(
							(draft as unknown as { contextWindow?: number }).contextWindow as number
						)
					}
				: {}),
			...((draft as unknown as { maxTokens?: number }).maxTokens !== undefined
				? {
						maxTokens: Math.floor((draft as unknown as { maxTokens?: number }).maxTokens as number)
					}
				: {})
		});
	}
	return {
		id: draft.id?.trim() !== '' && draft.id !== undefined ? draft.id : newId(),
		label: label.slice(0, 40),
		provider: draft.provider,
		providerId:
			draft.provider === 'demo'
				? CUSTOM_PROVIDER_ID
				: draft.providerId.trim() || CUSTOM_PROVIDER_ID,
		baseUrl: endpoint.baseUrl,
		...(endpoint.useProxy ? { useProxy: true } : {}),
		apiKey: draft.apiKey.trim(),
		models,
		...(draft.notes !== undefined && draft.notes.trim() !== ''
			? { notes: draft.notes.trim() }
			: {}),
		createdAt: draft.createdAt ?? now,
		enabled: draft.enabled !== false,
		...(draft.headers !== undefined && Object.keys(draft.headers).length > 0
			? { headers: { ...draft.headers } }
			: {}),
		...(draft.icon !== undefined && draft.icon.trim() !== '' ? { icon: draft.icon.trim() } : {}),
		...(draft.providerName !== undefined && draft.providerName.trim() !== ''
			? { providerName: draft.providerName.trim() }
			: {}),
		protocol: draft.protocol ?? 'openai-chat'
	};
}

/** 在服务下按 id 查模型条目；缺省返回第一条。 */
export function findModelEntry(service: ModelService, entryId: string): ModelEntry | undefined {
	const entries = service.models ?? [];
	const hit = entries.find((entry) => entry.id === entryId);
	return hit ?? entries[0];
}

/** 按 id 查找已保存的服务；不存在返回 undefined。 */
export function findModelService(config: LlmConfig, id: string): ModelService | undefined {
	return (config.modelServices ?? []).find((service) => service.id === id);
}

/** 服务商分组键：demo 不受配置中 providerId 为 custom 的影响。 */
function providerGroupKey(service: Pick<ModelService, 'id' | 'provider' | 'providerId'>): string {
	if (service.provider === 'demo') return 'demo';
	const providerId = normalizeProviderId(service.providerId);
	return findProviderPreset(providerId) ? providerId : `custom:${service.id}`;
}

function normalizeProviderId(providerId: string): string {
	return providerId.trim() || CUSTOM_PROVIDER_ID;
}

function modelProviderLabel(service: Pick<ModelService, 'provider' | 'providerId' | 'providerName' | 'label'>): string {
	if (service.provider === 'demo') {
		return '演示模式';
	}
	const providerId = normalizeProviderId(service.providerId);
	if (findProviderPreset(providerId)) {
		return findProviderPreset(providerId)?.label ?? '自定义';
	}
	return service.providerName?.trim() || service.label || '自定义';
}

/**
 * 模型选择器使用的服务列表：已保存服务原样返回；没有服务时用顶层主配置生成默认项。
 * 合成服务不写入配置，id 与 ensureModelServiceBindings 的迁移结果保持一致。
 */
function modelServicesForPicker(config: LlmConfig): {
	services: ModelService[];
	usesFallback: boolean;
} {
	const services = config.modelServices ?? [];
	if (services.length > 0) {
		return { services, usesFallback: false };
	}
	return {
		usesFallback: true,
		services: [
			{
				id: FALLBACK_MODEL_SERVICE_ID,
				label: '默认模型',
				provider: config.provider,
				providerId: normalizeProviderId(config.providerId),
				baseUrl: config.baseUrl,
				useProxy: config.useProxy,
				apiKey: config.apiKey,
				models: [
					{
						id: FALLBACK_MODEL_ENTRY_ID,
						model: config.model,
						...(config.modelContextWindow !== undefined
							? { contextWindow: config.modelContextWindow }
							: {}),
						...(config.maxTokens !== undefined ? { maxTokens: config.maxTokens } : {})
					}
				],
				createdAt: 0
			}
		]
	};
}

/**
 * 按 provider 分组已保存服务；demo 与 custom 各自独立，其余服务按 providerId 合并。
 * 组内保持服务与模型的保存顺序，模型数量统计组内全部服务。
 */
export function groupModelServicesByProvider(config: LlmConfig): ModelProviderGroup[] {
	const { services, usesFallback } = modelServicesForPicker(config);
	const groups = new Map<string, ModelProviderGroup>();
	for (const service of services) {
		const key = providerGroupKey(service);
		let group = groups.get(key);
		if (group === undefined) {
			group = {
				key,
				providerId: normalizeProviderId(service.providerId),
				providerLabel: modelProviderLabel(service),
				services: [],
				modelCount: 0,
				activeServiceId: ''
			};
			groups.set(key, group);
		}
		group.services.push(service);
		group.modelCount += (service.models ?? []).length;
	}
	const boundServiceId = config.agentModelId ?? '';
	return [...groups.values()].map((group) => ({
		...group,
		activeServiceId: group.services.some((service) => service.id === boundServiceId)
			? boundServiceId
			: usesFallback
				? FALLBACK_MODEL_SERVICE_ID
				: ''
	}));
}

/** 推导输入框模型选择器选项；每个服务下的每个模型条目对应一个选项。 */
export function deriveModelPickerOptions(config: LlmConfig): ModelPickerOption[] {
	const { services } = modelServicesForPicker(config);
	return services
		.filter((service) => service.enabled !== false)
		.flatMap((service) =>
			(service.models ?? [])
				.filter((entry) => entry.hidden !== true)
				.map((entry) => ({
			value: bindingValue(service.id, entry.id),
			serviceId: service.id,
			entryId: entry.id,
			providerId: normalizeProviderId(service.providerId),
			providerLabel: modelProviderLabel(service),
			accountLabel: service.label,
			model: entry.model,
			contextWindow: entry.contextWindow ?? config.modelContextWindow,
			maxTokens: entry.maxTokens ?? config.maxTokens
		}))
	);
}

/**
 * 解析输入框当前选中的模型选项。
 * 显式值有效时优先使用；否则回退智能体绑定（条目缺失时取该服务首条），再回退首个选项。
 */
export function resolveModelPickerOption(
	config: LlmConfig,
	value?: string
): ModelPickerOption | null {
	const options = deriveModelPickerOptions(config);
	if (options.length === 0) {
		return null;
	}
	if (value !== undefined) {
		const selected = options.find((option) => option.value === value);
		if (selected !== undefined) {
			return selected;
		}
	}
	const activeServiceId = config.agentModelId ?? '';
	const active =
		options.find(
			(option) =>
				option.serviceId === activeServiceId && option.entryId === config.agentModelEntryId
		) ?? options.find((option) => option.serviceId === activeServiceId);
	return active ?? options[0] ?? null;
}

/**
 * 解析智能体真正用于请求的配置：
 * 绑定的服务存在时，用该服务 provider/key 与绑定的模型条目（model/窗口/maxTokens）覆盖主配置；
 * 未绑定或服务缺失时回退主配置（老存档兼容）。
 */
export function resolveServiceConfig(config: LlmConfig): LlmConfig {
	const service = findModelService(config, config.agentModelId ?? '');
	if (service === undefined) {
		return config;
	}
	const entry = findModelEntry(service, config.agentModelEntryId ?? '');
	if (entry === undefined) {
		return config;
	}
	return {
		...config,
		provider: service.provider,
		providerId: service.providerId,
		baseUrl: service.baseUrl,
		useProxy: service.useProxy ?? false,
		apiKey: service.apiKey,
		model: entry.model,
		modelContextWindow: entry.contextWindow ?? config.modelContextWindow,
		maxTokens: entry.maxTokens ?? config.maxTokens,
		headers: service.headers ?? config.headers
	};
}

/**
 * 迁移/自愈：老存档没有 modelServices 时，用主配置生成一条「默认模型」服务，
 * 智能体指向它；绑定 id 缺失时回退到第一条服务。返回新配置对象。
 */
export function ensureModelServiceBindings(config: LlmConfig): LlmConfig {
	const services = [...(config.modelServices ?? [])];
	if (services.length === 0) {
		const now = Date.now();
		services.push({
			id: FALLBACK_MODEL_SERVICE_ID,
			label: '默认模型',
			provider: config.provider,
			providerId: config.providerId,
			baseUrl: config.baseUrl,
			useProxy: config.useProxy,
			apiKey: config.apiKey,
			models: [
				{
					id: FALLBACK_MODEL_ENTRY_ID,
					model: config.model,
					...(config.modelContextWindow !== undefined
						? { contextWindow: config.modelContextWindow }
						: {}),
					...(config.maxTokens !== undefined ? { maxTokens: config.maxTokens } : {})
				}
			],
			createdAt: now
		});
	}
	// 老格式服务迁移：通道信息从 baseUrl 前缀搬到 useProxy（D112）；
	// 顶层 model/contextWindow/maxTokens 转成单条模型条目。
	const migratedServices = services.map((item) => {
		const endpoint = upgradeLegacyProxyBaseUrl(item.baseUrl, item.useProxy);
		const service: ModelService = {
			...item,
			baseUrl: endpoint.baseUrl,
			...(endpoint.useProxy ? { useProxy: true } : {})
		};
		if ((service.models ?? []).length > 0) {
			return service;
		}
		const legacy = service as ModelService & {
			model?: string;
			contextWindow?: number;
			maxTokens?: number;
		};
		return {
			...service,
			models: [
				{
					id: FALLBACK_MODEL_ENTRY_ID,
					model: legacy.model ?? config.model,
					...(legacy.contextWindow !== undefined ? { contextWindow: legacy.contextWindow } : {}),
					...(legacy.maxTokens !== undefined ? { maxTokens: legacy.maxTokens } : {})
				}
			]
		};
	});
	const firstId = services[0]!.id;
	const firstEntryId = migratedServices[0]?.models[0]?.id ?? '';
	const resolveId = (id: string | undefined): string => {
		if (id !== undefined && services.some((service) => service.id === id)) {
			return id;
		}
		return firstId;
	};
	const resolveEntryId = (serviceId: string, entryId: string | undefined): string => {
		const service = migratedServices.find((item) => item.id === serviceId);
		if (
			entryId !== undefined &&
			service !== undefined &&
			service.models.some((entry) => entry.id === entryId)
		) {
			return entryId;
		}
		return service?.models[0]?.id ?? firstEntryId;
	};
	const agentService = resolveId(config.agentModelId);
	return {
		...config,
		modelServices: migratedServices,
		agentModelId: agentService,
		agentModelEntryId: resolveEntryId(agentService, config.agentModelEntryId)
	};
}

/** 角色绑定下拉的选项值：`服务id::模型条目id`（便于一键切换模型）。 */
export function bindingValue(serviceId: string, entryId: string): string {
	return `${serviceId}::${entryId}`;
}

/** 解析绑定下拉值；非法格式返回 null。 */
export function parseBindingValue(value: string): { serviceId: string; entryId: string } | null {
	const separator = value.indexOf('::');
	if (separator <= 0 || separator === value.length - 2) {
		return null;
	}
	return {
		serviceId: value.slice(0, separator),
		entryId: value.slice(separator + 2)
	};
}
