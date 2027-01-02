// @vitest-environment jsdom
import { flushSync, mount, unmount } from 'svelte';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { WorkspaceMeta } from '../workspace/types';
import Titlebar from './Titlebar.svelte';

const mounted: ReturnType<typeof mount>[] = [];

const minimize = vi.hoisted(() => vi.fn(async () => undefined));
const toggleMaximize = vi.hoisted(() => vi.fn(async () => undefined));
const close = vi.hoisted(() => vi.fn(async () => undefined));

vi.mock('@tauri-apps/api/window', () => ({
	getCurrentWindow: () => ({ minimize, toggleMaximize, close })
}));

const workspaces: WorkspaceMeta[] = [
	{ id: 'default', name: '默认工作区', createdAt: 1, updatedAt: 1 },
	{ id: 'second', name: '第二', createdAt: 2, updatedAt: 2 }
];

function render(extra: Record<string, unknown> = {}): HTMLElement {
	const target = document.createElement('div');
	document.body.append(target);
	const app = mount(Titlebar, {
		target,
		props: {
			workspaces,
			currentWorkspaceId: 'default',
			timeText: '周一 08:00',
			providerLabel: '演示模式',
			snapshotCount: 3,
			...extra
		}
	});
	mounted.push(app);
	flushSync();
	return target;
}

afterEach(async () => {
	await Promise.all(mounted.map((app) => unmount(app)));
	mounted.length = 0;
	document.body.innerHTML = '';
	vi.clearAllMocks();
});

describe('Titlebar', () => {
	test('shows current workspace and status chips as display-only information', () => {
		const target = render();
		const ws = target.querySelector('.titlebar-ws');
		expect(ws?.tagName).toBe('DIV');
		expect(ws?.textContent).toContain('默认工作区');
		expect(target.querySelector('button.titlebar-ws')).toBeNull();
		expect(target.textContent).toContain('周一 08:00');
		expect(target.textContent).toContain('演示模式');
		expect(target.textContent).toContain('3 快照');
		expect(target.querySelector('.titlebar-brand')?.textContent).toContain('CosBox');
	});

	test('reflects control position/style options and busy state', () => {
		const target = render({
			controlsPosition: 'left',
			controlsStyle: 'traffic-lights',
			busy: true
		});
		const titlebar = target.querySelector('.titlebar');
		expect(titlebar?.classList.contains('controls-left')).toBe(true);
		expect(titlebar?.classList.contains('traffic-lights')).toBe(true);
		expect(target.querySelector('.chip.busy')?.textContent).toContain('思考中');
	});

	test('wires sidebar, inspector and mini-chat toggles with pressed state', () => {
		const onToggleSidebar = vi.fn();
		const onToggleInspector = vi.fn();
		const onOpenMiniChat = vi.fn();
		const target = render({
			sidebarOpen: false,
			inspectorOpen: true,
			showInspectorToggle: true,
			onToggleSidebar,
			onToggleInspector,
			onOpenMiniChat
		});

		const sidebar = target.querySelector<HTMLButtonElement>('[aria-label="切换工作区侧栏"]')!;
		expect(sidebar.getAttribute('aria-pressed')).toBe('false');
		sidebar.click();
		expect(onToggleSidebar).toHaveBeenCalledTimes(1);

		const inspector = target.querySelector<HTMLButtonElement>('[aria-label="切换检视器"]')!;
		expect(inspector.getAttribute('aria-pressed')).toBe('true');
		inspector.click();
		expect(onToggleInspector).toHaveBeenCalledTimes(1);

		target.querySelector<HTMLButtonElement>('[aria-label="打开 Mini chat 小窗口"]')!.click();
		expect(onOpenMiniChat).toHaveBeenCalledTimes(1);
	});

	test('window control buttons invoke native window actions', async () => {
		const target = render();
		target.querySelector<HTMLButtonElement>('[aria-label="最小化"]')!.click();
		await vi.waitFor(() => expect(minimize).toHaveBeenCalledTimes(1));
		target.querySelector<HTMLButtonElement>('[aria-label="最大化/还原"]')!.click();
		await vi.waitFor(() => expect(toggleMaximize).toHaveBeenCalledTimes(1));
		target.querySelector<HTMLButtonElement>('[aria-label="关闭"]')!.click();
		await vi.waitFor(() => expect(close).toHaveBeenCalledTimes(1));
	});
});
