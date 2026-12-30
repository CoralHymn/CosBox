// @vitest-environment jsdom
import { flushSync, mount, unmount } from 'svelte';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { ChatMessageView } from '../core/types';
import MessageBubble from './MessageBubble.svelte';

const mounted: ReturnType<typeof mount>[] = [];

function render(message: ChatMessageView, extra: Record<string, unknown> = {}): HTMLElement {
	const target = document.createElement('div');
	document.body.append(target);
	const app = mount(MessageBubble, { target, props: { message, ...extra } });
	mounted.push(app);
	flushSync();
	return target;
}

function baseMessage(overrides: Partial<ChatMessageView> = {}): ChatMessageView {
	return {
		id: 'm1',
		role: 'assistant',
		content: '最终回复',
		timestamp: 1_700_000_000_000,
		...overrides
	};
}

afterEach(async () => {
	await Promise.all(mounted.map((app) => unmount(app)));
	mounted.length = 0;
	document.body.innerHTML = '';
	vi.restoreAllMocks();
});

describe('MessageBubble', () => {
	test('renders Markdown code blocks inside the assistant content flow', () => {
		const target = render(
			baseMessage({
				content: '```ts\nconst answer = 42;\n```',
				segments: [
					{ kind: 'thinking', content: '先思考' },
					{ kind: 'tool', toolName: 'advance_time', content: '已推进 30 分钟' },
					{ kind: 'text', content: '```ts\nconst answer = 42;\n```' }
				]
			})
		);

		expect(target.querySelector('.markdown-code pre')?.textContent).toBe('const answer = 42;');
		expect(target.querySelector('.work-process')?.textContent).toContain('先思考');
		expect(target.querySelector('.tool-segment')?.textContent).toContain('advance_time');
	});

	test('keeps controls below the message with branch navigation on the left', () => {
		const target = render(baseMessage(), {
			onEdit: vi.fn(),
			onConfirmState: vi.fn(),
			branchNav: {
				canPrev: true,
				canNext: true,
				onPrev: vi.fn(),
				onNext: vi.fn()
			}
		});

		const message = target.querySelector('.message');
		const controls = target.querySelector('.message-controls');
		if (message === null || controls === null) throw new Error('Missing message controls');
		expect(message.compareDocumentPosition(controls) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(
			0
		);
		const branchNav = controls.querySelector('.branch-nav');
		const spacer = controls.querySelector('.controls-spacer');
		if (branchNav === null || spacer === null) throw new Error('Missing branch navigation');
		expect(branchNav.compareDocumentPosition(spacer) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(
			0
		);
		expect(controls.querySelector('[aria-label="编辑消息"]')).not.toBeNull();
		expect(controls.querySelector('[aria-label="复制消息"]')).not.toBeNull();
		expect(controls.querySelector('[aria-label="决策模型状态补执行"]')).not.toBeNull();
	});

	test('copies the message from the existing controls row', async () => {
		const writeText = vi.fn().mockResolvedValue(undefined);
		Object.defineProperty(navigator, 'clipboard', {
			value: { writeText },
			configurable: true
		});
		const target = render(baseMessage({ content: '要复制的内容' }));
		const button = target.querySelector<HTMLButtonElement>('[aria-label="复制消息"]')!;
		button.click();
		await Promise.resolve();
		flushSync();
		expect(writeText).toHaveBeenCalledWith('要复制的内容');
		await vi.waitFor(() => expect(button.title).toBe('已复制'));
	});

	test('does not show controls for the streaming draft', () => {
		const target = render(baseMessage({ id: 'stream-draft', content: '正在生成' }));
		expect(target.querySelector('.message-controls')).toBeNull();
	});

	test('leaves an empty streaming draft to the parent activity indicator', () => {
		const target = render(baseMessage({ id: 'stream-draft', content: '', segments: [] }));
		expect(target.querySelector('.message')?.textContent).not.toContain('无正文');
	});
});
