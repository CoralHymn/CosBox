import type { IconName } from '../components/icons';

export type SettingsSectionId =
	| 'model'
	| 'websearch'
	| 'data-bank'
	| 'behavior'
	| 'memory'
	| 'theme'
	| 'profile'
	| 'data'
	| 'monitor'
	| 'about';

export interface SettingsSectionMeta {
	id: SettingsSectionId;
	label: string;
	desc: string;
	icon: IconName;
	group: string;
	kind: 'single' | 'split';
	keywords: string[];
}

export interface SettingsGroupMeta {
	label: string;
	items: readonly SettingsSectionMeta[];
}

export const SETTINGS_GROUPS: readonly SettingsGroupMeta[] = [
	{
		label: '模型与能力',
		items: [
			{
				id: 'model',
				label: '模型服务',
				desc: '服务商 / 模型 / 决策模型',
				icon: 'layers',
				group: '模型与能力',
				kind: 'split',
				keywords: ['模型', '服务商', 'API Key', '端点', '智能体', '决策模型']
			},
			{
				id: 'websearch',
				label: '网页搜索',
				desc: '免密钥搜索提供商',
				icon: 'globe',
				group: '模型与能力',
				kind: 'single',
				keywords: ['网页搜索', '联网', 'Exa', 'Firecrawl', 'Parallel', 'Tavily', 'TinyFish']
			},
			{
				id: 'data-bank',
				label: 'Data Bank',
				desc: '本地向量资料与检索注入',
				icon: 'database',
				group: '模型与能力',
				kind: 'single',
				keywords: ['Data Bank', '向量', '嵌入', '资料', '检索', 'embedding', 'RAG']
			},
			{
				id: 'behavior',
				label: 'AI 行为',
				desc: '工具 / 流式输出 / 状态审批',
				icon: 'brain',
				group: '模型与能力',
				kind: 'single',
				keywords: ['工具', '流式', '状态', '审批', 'AI 行为']
			},
			{
				id: 'memory',
				label: '记忆与压缩',
				desc: '长期记忆 / 上下文压缩',
				icon: 'brain',
				group: '模型与能力',
				kind: 'single',
				keywords: ['记忆', '压缩', '阈值', '摘要', '提取']
			},
			{
				id: 'monitor',
				label: '统计',
				desc: '跨工作区用量 / 模型 / 工具统计',
				icon: 'activity',
				group: '模型与能力',
				kind: 'single',
				keywords: ['统计', '用量', 'Token', '费用', '指标', '工作区', '模型', '工具']
			}
		]
	},
	{
		label: 'CosBox',
		items: [
			{
				id: 'theme',
				label: '主题与外观',
				desc: '配色预设 / 背景图 / 透明度',
				icon: 'palette',
				group: 'CosBox',
				kind: 'single',
				keywords: ['主题', '配色', '背景', '透明度', '字体', '字号', '圆角']
			},
			{
				id: 'profile',
				label: '角色与开发',
				desc: '角色名 / 开发者模式',
				icon: 'user',
				group: 'CosBox',
				kind: 'single',
				keywords: ['角色', '名字', '开发者', '模式', '提示词', '日志']
			},
			{
				id: 'about',
				label: '关于',
				desc: '版本更新 / 开源声明',
				icon: 'settings',
				group: 'CosBox',
				kind: 'single',
				keywords: ['关于', '版本', '更新', '开源', '协议']
			}
		]
	},
	{
		label: '工作区',
		items: [
			{
				id: 'data',
				label: '工作区与同步',
				desc: '导入导出 / 远程同步',
				icon: 'package',
				group: '工作区',
				kind: 'single',
				keywords: ['工作区', '同步', '导入', '导出', '备份', '服务器']
			}
		]
	}
];

export const SETTINGS_SECTIONS: readonly SettingsSectionMeta[] = SETTINGS_GROUPS.flatMap(
	(group) => group.items
);

export function getSettingsSection(id: string): SettingsSectionMeta | null {
	return SETTINGS_SECTIONS.find((item) => item.id === id) ?? null;
}
