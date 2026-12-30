import { getSettingsSection, type SettingsSectionId } from './metadata';

export interface SettingsSearchItem {
	id: string;
	section: SettingsSectionId;
	title: string;
	description: string;
	keywords: readonly string[];
}

export const SETTINGS_SEARCH_ITEMS: readonly SettingsSearchItem[] = [
	{
		id: 'model.services',
		section: 'model',
		title: '模型服务管理',
		description: '服务商、模型与智能体绑定',
		keywords: ['模型', '服务商', 'API Key', '端点', '智能体', '服务']
	},
	{
		id: 'model.temperature',
		section: 'model',
		title: 'Temperature',
		description: '回复随机性',
		keywords: ['温度', '随机性', 'temperature']
	},
	{
		id: 'model.max-tokens',
		section: 'model',
		title: 'Max Tokens',
		description: '单次回复输出上限',
		keywords: ['输出', '上限', 'max tokens', '预算']
	},
	{
		id: 'model.decision',
		section: 'model',
		title: '决策模型',
		description: '状态判断与补执行',
		keywords: ['决策', '模型', 'Jev', 'System One', '状态']
	},
	{
		id: 'web-search.provider',
		section: 'websearch',
		title: '网页搜索提供商',
		description: '免密钥搜索与提供商切换',
		keywords: [
			'搜索',
			'联网',
			'网页搜索',
			'web search',
			'Exa',
			'Firecrawl',
			'Parallel',
			'Tavily',
			'TinyFish'
		]
	},
	{
		id: 'data-bank.model',
		section: 'data-bank',
		title: 'Data Bank 嵌入模型',
		description: '验证端点、模型与向量维度',
		keywords: ['Data Bank', '向量', '嵌入', 'embedding', '模型', '维度', '端点']
	},
	{
		id: 'data-bank.content',
		section: 'data-bank',
		title: 'Data Bank 资料',
		description: '粘贴文本、导入文件、重建索引',
		keywords: ['Data Bank', '资料', '文本', 'TXT', 'Markdown', '索引', '重建']
	},
	{
		id: 'behavior.stream',
		section: 'behavior',
		title: '流式输出',
		description: '逐段显示回复',
		keywords: ['流式', 'stream', '输出']
	},
	{
		id: 'behavior.state-tools',
		section: 'behavior',
		title: 'AI 状态工具',
		description: '允许 AI 修改时间、地点与穿着',
		keywords: ['状态', '工具', 'AI', '自动', '修改']
	},
	{
		id: 'memory.auto-extract',
		section: 'memory',
		title: '自动提取记忆',
		description: '从对话中提取长期记忆',
		keywords: ['记忆', '提取', '自动']
	},
	{
		id: 'memory.compact',
		section: 'memory',
		title: '自动压缩阈值',
		description: '上下文压缩触发比例',
		keywords: ['压缩', '阈值', '上下文', '摘要']
	},
	{
		id: 'statistics.usage',
		section: 'monitor',
		title: '用量统计',
		description: '跨工作区 Token、费用、模型与工具统计',
		keywords: ['统计', '用量', 'token', '费用', '工作区', '模型', '工具']
	},
	{
		id: 'appearance.color-mode',
		section: 'theme',
		title: '颜色模式',
		description: '跟随系统、浅色或深色',
		keywords: ['外观', '颜色', '模式', '跟随系统', '浅色', '深色']
	},
	{
		id: 'theme.preset',
		section: 'theme',
		title: '主题目录',
		description: '主题选择与搜索',
		keywords: ['主题', '配色', '背景', '预设', 'OpenChamber', '搜索']
	},
	{
		id: 'appearance.window',
		section: 'theme',
		title: '窗口外观',
		description: '窗口控制位置、样式与透明效果',
		keywords: ['窗口', '控制', '左侧', '右侧', '红绿灯', '透明']
	},
	{
		id: 'profile.name',
		section: 'profile',
		title: '角色名',
		description: '对话中显示的角色名称',
		keywords: ['角色', '名字', 'name', '角色名']
	},
	{
		id: 'profile.developer',
		section: 'profile',
		title: '开发者模式',
		description: '显示提示词预览与日志导出',
		keywords: ['开发者', '模式', '提示词', '日志', 'debug']
	},
	{
		id: 'about.version',
		section: 'about',
		title: '版本信息',
		description: '当前版本与更新检查',
		keywords: ['版本', '更新', 'version', 'about']
	},
	{
		id: 'about.license',
		section: 'about',
		title: '开源协议',
		description: 'Apache-2.0 协议与第三方声明',
		keywords: ['协议', '开源', 'license', 'apache', 'Apache-2.0']
	},
	{
		id: 'data.import',
		section: 'data',
		title: '导入工作区',
		description: '从 .cbox 文件恢复',
		keywords: ['导入', '工作区', '备份', '恢复']
	},
	{
		id: 'data.sync',
		section: 'data',
		title: '远程同步',
		description: '服务器地址与同步状态',
		keywords: ['同步', '服务器', '远程', 'sync']
	}
];

export function searchSettings(query: string): SettingsSearchItem[] {
	const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
	if (tokens.length === 0) {
		return [];
	}
	return SETTINGS_SEARCH_ITEMS.filter((item) => {
		const page = getSettingsSection(item.section);
		const haystack = [
			item.title,
			item.description,
			...item.keywords,
			page?.label ?? '',
			page?.group ?? ''
		]
			.join(' ')
			.toLowerCase();
		return tokens.every((token) => haystack.includes(token));
	});
}
