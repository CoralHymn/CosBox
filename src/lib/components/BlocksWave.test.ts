// @vitest-environment jsdom
import { flushSync, mount, unmount } from 'svelte';
import { afterEach, describe, expect, test, vi } from 'vitest';
import BlocksWave from './BlocksWave.svelte';

const mounted: ReturnType<typeof mount>[] = [];
const originalMatchMedia = Object.getOwnPropertyDescriptor(window, 'matchMedia');

afterEach(async () => {
	await Promise.all(mounted.map((app) => unmount(app)));
	mounted.length = 0;
	document.body.innerHTML = '';
	if (originalMatchMedia === undefined) {
		Reflect.deleteProperty(window, 'matchMedia');
	} else {
		Object.defineProperty(window, 'matchMedia', originalMatchMedia);
	}
});

describe('BlocksWave', () => {
	test('keeps a static nine-block icon when reduced motion is requested', () => {
		const removeEventListener = vi.fn();
		Object.defineProperty(window, 'matchMedia', {
			configurable: true,
			value: vi.fn(() => ({
				matches: true,
				addEventListener: vi.fn(),
				removeEventListener
			}))
		});
		const target = document.createElement('div');
		document.body.append(target);
		const app = mount(BlocksWave, { target, props: { size: 14 } });
		mounted.push(app);
		flushSync();

		expect(target.querySelectorAll('rect')).toHaveLength(9);
		expect(target.querySelectorAll('animate')).toHaveLength(0);
		expect(target.querySelector('svg')?.getAttribute('width')).toBe('14');
	});
});
