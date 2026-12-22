import type { WebSearchConfig, WebSearchProvider } from './types';

/** 搜索服务商使用的传输协议。 */
export type WebSearchTransport = 'http' | 'mcp';

/** 网页搜索服务商元数据。 */
export interface WebSearchProviderPreset {
	/** 稳定 id（存入 WebSearchConfig.provider）。 */
	id: WebSearchProvider;
	/** 展示名。 */
	label: string;
	/** 设置页说明。 */
	description: string;
	/** 是否必须配置 API Key。 */
	requiresApiKey: boolean;
	/** 请求传输协议。 */
	transport: WebSearchTransport;
	/** 是否支持不配置 API Key 使用。 */
	keyless: boolean;
}

/** 网页搜索服务商目录。 */
export const WEB_SEARCH_PROVIDER_PRESETS: WebSearchProviderPreset[] = [
	{
		id: 'tavily',
		label: 'Tavily',
		description: 'AI 搜索，可按 Key 或免 Key 使用',
		requiresApiKey: false,
		transport: 'http',
		keyless: true
	},
	{
		id: 'firecrawl',
		label: 'Firecrawl',
		description: '网页搜索与抓取，支持免 Key 搜索',
		requiresApiKey: false,
		transport: 'http',
		keyless: true
	},
	{
		id: 'exa',
		label: 'Exa',
		description: '通过 MCP 提供语义网页搜索',
		requiresApiKey: false,
		transport: 'mcp',
		keyless: true
	},
	{
		id: 'parallel',
		label: 'Parallel',
		description: '通过 MCP 提供免费网页搜索',
		requiresApiKey: false,
		transport: 'mcp',
		keyless: true
	},
	{
		id: 'tinyfish',
		label: 'TinyFish',
		description: '通过 MCP 提供网页搜索',
		requiresApiKey: false,
		transport: 'mcp',
		keyless: true
	},
	{
		id: 'serper',
		label: 'Serper',
		description: 'Google 搜索结果，需要 API Key',
		requiresApiKey: true,
		transport: 'http',
		keyless: false
	},
	{
		id: 'brave',
		label: 'Brave Search',
		description: 'Brave 网页搜索，需要 API Key',
		requiresApiKey: true,
		transport: 'http',
		keyless: false
	}
];

/** 按 provider id 索引的服务商注册表。 */
export const WEB_SEARCH_PROVIDERS = Object.fromEntries(
	WEB_SEARCH_PROVIDER_PRESETS.map((preset) => [preset.id, preset])
) as Record<WebSearchProvider, WebSearchProviderPreset>;

/** 判断搜索配置是否已启用且具备可用凭据。 */
export function isWebSearchConfigured(
	config: Pick<WebSearchConfig, 'enabled' | 'provider' | 'apiKey'>
): boolean {
	const provider = WEB_SEARCH_PROVIDERS[config.provider];
	return Boolean(
		config.enabled && provider && (!provider.requiresApiKey || config.apiKey.trim() !== '')
	);
}
