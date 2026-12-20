import type { TabId } from './stores/ui.svelte';
import type { IconName } from './components/icons';

/** 一级导航：5 个入口。 */
export type PrimaryId = 'chat' | 'characters' | 'world' | 'memory' | 'settings';

/** 右侧检视器 / 移动端底部 Sheet 的分页（桌面与移动端共用同一套 4 标签）。 */
export type InspectorTab = 'state' | 'wardrobe' | 'timeline' | 'context';

/** 设置浮层的分组。 */
export type SettingsSectionId =
	| 'model'
	| 'behavior'
	| 'memory'
	| 'theme'
	| 'profile'
	| 'data'
	| 'monitor'
	| 'about';

export interface PrimaryNavItem {
	id: PrimaryId;
	label: string;
	icon: IconName;
	/** 点击该一级入口时默认打开的内容页。 */
	defaultTab: TabId;
}

export const PRIMARY_NAV: readonly PrimaryNavItem[] = [
	{ id: 'chat', label: '对话', icon: 'message-circle', defaultTab: 'chat' },
	{ id: 'characters', label: '角色', icon: 'user', defaultTab: 'prompts' },
	{ id: 'world', label: '世界', icon: 'map-pin', defaultTab: 'locations' },
	{ id: 'memory', label: '记忆', icon: 'brain', defaultTab: 'memory' },
	{ id: 'settings', label: '设置', icon: 'settings', defaultTab: 'settings' }
];

export interface TabMeta {
	id: TabId;
	label: string;
	icon: IconName;
	primary: PrimaryId;
	/** 在界面里的归属位置。 */
	place: 'main' | 'inspector' | 'settings';
}

/** 全部 12 个原有 Tab 的统一元信息与唯一归属。 */
export const TAB_META: Record<TabId, TabMeta> = {
	chat: { id: 'chat', label: '对话', icon: 'message-circle', primary: 'chat', place: 'main' },
	state: { id: 'state', label: '状态', icon: 'user', primary: 'chat', place: 'inspector' },
	locations: {
		id: 'locations',
		label: '地点',
		icon: 'map-pin',
		primary: 'world',
		place: 'main'
	},
	wardrobe: { id: 'wardrobe', label: '衣柜', icon: 'shirt', primary: 'world', place: 'main' },
	schedule: {
		id: 'schedule',
		label: '日程',
		icon: 'calendar-days',
		primary: 'world',
		place: 'main'
	},
	versions: {
		id: 'versions',
		label: '版本',
		icon: 'git-branch',
		primary: 'chat',
		place: 'inspector'
	},
	world: { id: 'world', label: '世界书', icon: 'book-open', primary: 'world', place: 'main' },
	prompts: { id: 'prompts', label: '提示词', icon: 'file-text', primary: 'characters', place: 'main' },
	memory: { id: 'memory', label: '记忆', icon: 'brain', primary: 'memory', place: 'main' },
	monitor: { id: 'monitor', label: '监控', icon: 'activity', primary: 'settings', place: 'settings' },
	transfer: {
		id: 'transfer',
		label: '导入导出',
		icon: 'package',
		primary: 'characters',
		place: 'main'
	},
	settings: { id: 'settings', label: '设置', icon: 'settings', primary: 'settings', place: 'settings' }
};

/** 二级导航：一级入口下的内容页。 */
export const SECONDARY_NAV: Partial<Record<PrimaryId, readonly TabId[]>> = {
	characters: ['prompts', 'transfer'],
	world: ['locations', 'wardrobe', 'schedule', 'world']
};

export function primaryForTab(tab: TabId): PrimaryId {
	return TAB_META[tab].primary;
}

export function defaultTabForPrimary(primary: PrimaryId): TabId {
	return PRIMARY_NAV.find((item) => item.id === primary)?.defaultTab ?? 'chat';
}

/** 该 Tab 是否属于指定一级入口（用于保持一级入口高亮）。 */
export function tabBelongsToPrimary(tab: TabId, primary: PrimaryId): boolean {
	if (primary === 'settings') {
		return tab === 'settings' || tab === 'monitor';
	}
	return TAB_META[tab].primary === primary;
}

export interface SettingsSectionMeta {
	id: SettingsSectionId;
	label: string;
	desc: string;
	icon: IconName;
}

export const SETTINGS_SECTIONS: readonly SettingsSectionMeta[] = [
	{ id: 'model', label: '模型服务', desc: '服务商 / 模型 / 决策模型', icon: 'layers' },
	{ id: 'behavior', label: '搜索与 AI 行为', desc: '联网搜索 / 工具 / 流式输出', icon: 'globe' },
	{ id: 'memory', label: '记忆与压缩', desc: '长期记忆 / 上下文压缩', icon: 'brain' },
	{ id: 'theme', label: '主题与外观', desc: '配色预设 / 背景图 / 透明度', icon: 'palette' },
	{ id: 'profile', label: '角色与开发', desc: '角色名 / 开发者模式', icon: 'user' },
	{ id: 'data', label: '工作区与同步', desc: '导入导出 / 远程同步', icon: 'package' },
	{ id: 'monitor', label: '监控', desc: '用量图表 / 运行指标', icon: 'activity' },
	{ id: 'about', label: '关于', desc: '版本更新 / 开源声明', icon: 'settings' }
];

/** 移动端功能菜单：状态 / 版本 / 上下文由检视器底部 Sheet 承载，这里不重复列出。 */
export const MOBILE_FEATURE_GROUPS: readonly {
	label: string;
	items: readonly { id: TabId; label: string; icon: IconName }[];
}[] = [
	{
		label: '角色与世界',
		items: [
			{ id: 'locations', label: '地点', icon: 'map-pin' },
			{ id: 'wardrobe', label: '衣柜', icon: 'shirt' },
			{ id: 'schedule', label: '日程', icon: 'calendar-days' },
			{ id: 'world', label: '世界书', icon: 'book-open' },
			{ id: 'prompts', label: '提示词', icon: 'file-text' }
		]
	},
	{
		label: '内容与记忆',
		items: [
			{ id: 'memory', label: '记忆', icon: 'brain' },
			{ id: 'transfer', label: '导入导出', icon: 'package' }
		]
	},
	{
		label: '系统',
		items: [
			{ id: 'monitor', label: '监控', icon: 'activity' },
			{ id: 'settings', label: '设置', icon: 'settings' }
		]
	}
];
