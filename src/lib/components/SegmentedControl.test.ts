// @vitest-environment jsdom
import { flushSync, mount, unmount } from 'svelte';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import SegmentedControl from './SegmentedControl.svelte';

const mounted: ReturnType<typeof mount>[] = [];

const options = [
	{ value: 'state', label: '状态', data: 'state' },
	{ value: 'wardrobe', label: '衣柜', data: 'wardrobe' },
	{ value: 'timeline', label: '时间线', data: 'timeline' },
	{ value: 'context', label: '上下文', data: 'context' }
];

function render(value: string, onChange = vi.fn()): HTMLElement {
	const target = document.createElement('div');
	document.body.append(target);
	const app = mount(SegmentedControl, {
		target,
		props: { options, value, label: '检视器分页', onChange }
	});
	mounted.push(app);
	flushSync();
	return target;
}

function radios(target: HTMLElement): HTMLButtonElement[] {
	return Array.from(target.querySelectorAll<HTMLButtonElement>('[role="radio"]'));
}

beforeEach(() => {
	vi.stubGlobal(
		'ResizeObserver',
		class {
			observe(): void {}
			unobserve(): void {}
			disconnect(): void {}
		}
	);
	vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
		callback(0);
		return 0;
	});
	vi.stubGlobal('cancelAnimationFrame', () => undefined);
});

afterEach(async () => {
	await Promise.all(mounted.map((app) => unmount(app)));
	mounted.length = 0;
	document.body.innerHTML = '';
	vi.unstubAllGlobals();
});

describe('SegmentedControl', () => {
	test('marks only the selected option checked and focusable', () => {
		const target = render('wardrobe');
		const group = target.querySelector('[role="radiogroup"]');
		expect(group?.getAttribute('aria-label')).toBe('检视器分页');
		const buttons = radios(target);
		expect(buttons.map((button) => button.getAttribute('aria-checked'))).toEqual([
			'false',
			'true',
			'false',
			'false'
		]);
		expect(buttons.map((button) => button.getAttribute('tabindex'))).toEqual([
			'-1',
			'0',
			'-1',
			'-1'
		]);
	});

	test('supports Arrow, Home and End keyboard navigation with roving focus', () => {
		const onChange = vi.fn();
		const target = render('state', onChange);
		const buttons = radios(target);

		buttons[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
		expect(onChange).toHaveBeenLastCalledWith('wardrobe');
		expect(document.activeElement).toBe(buttons[1]);

		buttons[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
		expect(onChange).toHaveBeenLastCalledWith('context');
		expect(document.activeElement).toBe(buttons[3]);

		buttons[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
		expect(onChange).toHaveBeenLastCalledWith('context');
		expect(document.activeElement).toBe(buttons[3]);

		buttons[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
		expect(onChange).toHaveBeenLastCalledWith('state');
		expect(document.activeElement).toBe(buttons[0]);
	});

	test('selects an option on click and ignores unrelated keys', () => {
		const onChange = vi.fn();
		const target = render('state', onChange);
		const buttons = radios(target);
		buttons[2]!.click();
		expect(onChange).toHaveBeenCalledWith('timeline');

		onChange.mockClear();
		buttons[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
		expect(onChange).not.toHaveBeenCalled();
	});
});
