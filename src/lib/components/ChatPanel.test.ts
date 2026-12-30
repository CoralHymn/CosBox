// @vitest-environment jsdom
import { flushSync, mount, unmount } from 'svelte';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { CharacterState, ChatMessageView } from '../core/types';
import ChatPanel from './ChatPanel.svelte';

const mounted: ReturnType<typeof mount>[] = [];
const state: CharacterState = {
	outfit: {
		headwear: null,
		top: null,
		underwear: null,
		underpants: null,
		bottom: null,
		socks: null,
		shoes: null,
		accessories: [],
		wardrobe: []
	},
	location: { id: 'school', category: '学校', name: '社团活动室', description: '' },
	places: [],
	schedule: { time: { day: 4, hour: 18, minute: 40 }, entries: [] },
	attributes: {}
};

function render(extra: Record<string, unknown> = {}): HTMLElement {
	const target = document.createElement('div');
	document.body.append(target);
	const app = mount(ChatPanel, {
		target,
		props: {
			conversation: [] as ChatMessageView[],
			characterState: state,
			busy: false,
			searchSupported: false,
			searching: false,
			developerMode: false,
			debugPrompt: null,
			onPreview: () => ({ kind: 'notice', text: '' }),
			onSend: vi.fn(),
			recentLog: '',
			onExportLog: vi.fn(),
			streamingSegments: null,
			streamingPhase: null,
			branches: [],
			snapshots: [],
			headId: null,
			allowStateTools: false,
			onRetry: vi.fn(),
			onConfirmState: vi.fn(),
			onOpenStateEditor: vi.fn(),
			onSwitchBranch: vi.fn(),
			onStop: vi.fn(),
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
});

describe('ChatPanel states', () => {
	test('keeps the empty state', () => {
		const target = render();
		expect(target.querySelector('.empty-chat')?.textContent).toContain('开始一段新的故事吧');
	});

	test('shows generation errors inline and retries the last user message', () => {
		const onRetry = vi.fn();
		const target = render({
			conversation: [
				{ id: 'u1', role: 'user', content: '继续', timestamp: 1 },
				{ id: 'a1', role: 'assistant', content: '旧回复', timestamp: 2 }
			],
			generationError: '连接中断',
			onRetry
		});
		const alert = target.querySelector('[role="alert"]')!;
		expect(alert.textContent).toContain('回复失败');
		expect(alert.textContent).toContain('连接中断');
		alert.querySelector('button')!.click();
		expect(onRetry).toHaveBeenCalledWith('u1');
	});

	test('uses the compact surface without main-page tour and developer chrome', () => {
		const target = render({ compact: true, developerMode: true, debugPrompt: null });
		expect(target.querySelector('.chat-layout')?.getAttribute('data-chat-surface')).toBe('mini');
		expect(target.querySelector('[data-demo-tour="chat"]')).toBeNull();
		expect(target.querySelector('.debug-bar')).toBeNull();
	});

	test('renders the streaming draft without persistent message controls', () => {
		const target = render({
			conversation: [{ id: 'u1', role: 'user', content: '继续', timestamp: 1 }],
			streamingSegments: [{ kind: 'text', content: '正在生成' }]
		});
		expect(target.querySelector('.stream-draft, .message-row.assistant')?.textContent).toContain(
			'正在生成'
		);
		expect(target.querySelector('.message-row.assistant .message-controls')).toBeNull();
	});
});
