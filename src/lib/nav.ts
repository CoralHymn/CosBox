import type { TabId } from './stores/ui.svelte';
import type { IconName } from './components/icons';

export {
	SETTINGS_GROUPS,
	SETTINGS_SECTIONS,
	getSettingsSection,
	type SettingsGroupMeta,
	type SettingsSectionId,
	type SettingsSectionMeta
} from './settings/metadata';

/** 一级导航：5 个入口。 */
export type PrimaryId = 'chat' | 'characters' | 'world' | 'memory' | 'settings';

/** 右侧检视器 / 移动端底部 Sheet 的分页（桌面与移动端共用同一套 4 标签）。 */
export type InspectorTab = 'state' | 'wardrobe' | 'timeline' | 'context';

/** 命令面板中的一条真实动作（由宿主拼装，禁止假动作）。 */
export interface CommandItem {
	id: string;
	label: string;
	hint?: string;
	group: string;
	icon?: IconName;
	keywords?: string;
	run: () => void | Promise<void>;
}

export interface PrimaryNavItem {
	id: PrimaryId;
	label: string;
	icon: IconName;
	/** 点击该一级入口时默认打开的内容页。 */
	defaultTab: TabId;
}

export const PRIMARY_NAV: readonly PrimaryNavItem[] = [
	{ id: 'chat', label: '对话', icon: 'message-circle', defaultTab: 'chat' },
	{ id: 'characters', label: '角色', icon: 'user', defaultTab: 'character' },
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
	character: {
		id: 'character',
		label: '角色档案',
		icon: 'user',
		primary: 'characters',
		place: 'main'
	},
	state: {
		id: 'state',
		label: '状态',
		icon: 'user',
		primary: 'characters',
		place: 'main'
	},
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
	prompts: {
		id: 'prompts',
		label: '提示词',
		icon: 'file-text',
		primary: 'characters',
		place: 'main'
	},
	memory: { id: 'memory', label: '记忆', icon: 'brain', primary: 'memory', place: 'main' },
	monitor: {
		id: 'monitor',
		label: '监控',
		icon: 'activity',
		primary: 'settings',
		place: 'settings'
	},
	transfer: {
		id: 'transfer',
		label: '导入导出',
		icon: 'package',
		primary: 'characters',
		place: 'main'
	},
	settings: {
		id: 'settings',
		label: '设置',
		icon: 'settings',
		primary: 'settings',
		place: 'settings'
	}
};

/** 二级导航：一级入口下的内容页。 */
export const SECONDARY_NAV: Partial<Record<PrimaryId, readonly TabId[]>> = {
	characters: ['character', 'state', 'prompts', 'transfer'],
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
