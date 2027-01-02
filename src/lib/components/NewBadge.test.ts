// @vitest-environment jsdom
import { flushSync, mount, unmount } from 'svelte';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { Writable } from 'svelte/store';
import type { NewBadgesState } from '../settings/new-badges';
import NewBadge from './NewBadge.svelte';

const registerMock = vi.hoisted(() => vi.fn(() => vi.fn()));
const confirmMock = vi.hoisted(() => vi.fn());

vi.mock('../settings/new-badges', async () => {
	const { writable } = await import('svelte/store');
	const newBadges = writable<NewBadgesState>({
		initialized: false,
		baseline: new Set(),
		load: new Set(),
		pending: new Set(),
		visible: new Set()
	});
	return {
		newBadges,
		registerNewBadgeAnchor: registerMock,
		confirmNewBadgeAnchors: confirmMock
	};
});

const { newBadges } = await import('../settings/new-badges');
const badgeStore = newBadges as unknown as Writable<NewBadgesState>;

const mounted: ReturnType<typeof mount>[] = [];

function state(overrides: Partial<NewBadgesState> = {}): NewBadgesState {
	return {
		initialized: true,
		baseline: new Set(),
		load: new Set(),
		pending: new Set(),
		visible: new Set(),
		...overrides
	};
}

function render(scope: 'inline' | 'page' = 'inline'): HTMLElement {
	const target = document.createElement('div');
	document.body.append(target);
	const app = mount(NewBadge, {
		target,
		props: { anchor: 'prompts.author-notes', scope }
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

describe('NewBadge', () => {
	test('renders an inline badge for the current load and confirms it on mount', () => {
		badgeStore.set(
			state({
				load: new Set(['prompts.author-notes']),
				visible: new Set(['prompts.author-notes'])
			})
		);
		const target = render('inline');
		const badge = target.querySelector('[data-new-badge-anchor="prompts.author-notes"]');
		expect(badge).not.toBeNull();
		expect(badge?.textContent).toContain('New');
		expect(registerMock).toHaveBeenCalledWith('prompts.author-notes');
		expect(confirmMock).toHaveBeenCalledWith(['prompts.author-notes']);
	});

	test('page badge stays visible only while pending confirmation', () => {
		const anchor = 'prompts.author-notes';
		badgeStore.set(
			state({
				load: new Set([anchor]),
				pending: new Set([anchor]),
				visible: new Set([anchor])
			})
		);
		const pendingTarget = render('page');
		expect(pendingTarget.querySelector(`[data-new-badge-anchor="${anchor}"]`)).not.toBeNull();
		expect(confirmMock).not.toHaveBeenCalled();

		badgeStore.set(
			state({
				baseline: new Set([anchor]),
				load: new Set([anchor]),
				visible: new Set([anchor])
			})
		);
		flushSync();
		expect(pendingTarget.querySelector(`[data-new-badge-anchor="${anchor}"]`)).toBeNull();
	});

	test('renders nothing before badge state is initialized', () => {
		badgeStore.set(
			state({
				initialized: false,
				load: new Set(['prompts.author-notes']),
				visible: new Set(['prompts.author-notes'])
			})
		);
		const target = render('inline');
		expect(target.querySelector('[data-new-badge-anchor]')).toBeNull();
	});
});
