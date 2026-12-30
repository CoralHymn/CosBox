import {
	Activity,
	BookOpen,
	Brain,
	CalendarDays,
	ChevronDown,
	Command,
	Copy,
	Database,
	Download,
	Ellipsis,
	FileText,
	GitBranch,
	Globe,
	Layers,
	LogOut,
	MapPin,
	Menu,
	MessageCircle,
	Minus,
	Moon,
	Package,
	Palette,
	PanelLeft,
	PanelRight,
	Pencil,
	Plus,
	Search,
	Settings,
	Shirt,
	SlidersHorizontal,
	Square,
	Sun,
	Trash2,
	User,
	Users,
	X
} from '@lucide/svelte';

/** 工作区相关控件使用的图标（@lucide/svelte，24x24 描边，颜色随文字色）。 */
export const ICONS = {
	/** 多工作区（图层堆叠）。 */
	layers: Layers,
	'log-out': LogOut,
	/** 重命名。 */
	pencil: Pencil,
	/** 复制工作区。 */
	copy: Copy,
	/** 导出 .cbox。 */
	download: Download,
	/** 删除工作区。 */
	'trash-2': Trash2,
	/** 窗口最小化。 */
	minus: Minus,
	/** 窗口最大化。 */
	square: Square,
	/** 窗口关闭。 */
	x: X,
	/** 对话。 */
	'message-circle': MessageCircle,
	/** 角色状态。 */
	user: User,
	/** 地点。 */
	'map-pin': MapPin,
	/** 衣柜。 */
	shirt: Shirt,
	/** 日程。 */
	'calendar-days': CalendarDays,
	/** 版本。 */
	'git-branch': GitBranch,
	/** 世界书。 */
	'book-open': BookOpen,
	/** 记忆。 */
	brain: Brain,
	/** Data Bank。 */
	database: Database,
	/** 统计。 */
	activity: Activity,
	/** 导入导出。 */
	package: Package,
	/** 提示词。 */
	'file-text': FileText,
	/** 设置。 */
	settings: Settings,
	/** 下拉箭头。 */
	'chevron-down': ChevronDown,
	/** 世界 / 网络。 */
	globe: Globe,
	/** 主题外观。 */
	palette: Palette,
	/** 搜索。 */
	search: Search,
	/** 快捷工具。 */
	sliders: SlidersHorizontal,
	/** 右侧检视器。 */
	sidebar: PanelRight,
	/** 左侧侧栏。 */
	'sidebar-left': PanelLeft,
	/** 新建。 */
	plus: Plus,
	/** 菜单。 */
	menu: Menu,
	/** 更多。 */
	ellipsis: Ellipsis,
	/** 命令面板。 */
	command: Command,
	/** 浅色 / 深色（用于外观选项展示）。 */
	sun: Sun,
	moon: Moon,
	/** 角色库 / 成员。 */
	users: Users
} as const;

/** 图标名称。 */
export type IconName = keyof typeof ICONS;
