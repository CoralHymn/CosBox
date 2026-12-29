// @vitest-environment jsdom
import { get } from 'svelte/store';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NEW_BADGE_ANCHORS, NEW_BADGES_STORAGE_KEY, type NewBadgeAnchor } from './new-badges';

const anchors = Object.keys(NEW_BADGE_ANCHORS) as NewBadgeAnchor[];

async function loadModule() {
	return import('./new-badges');
}

function seedBaseline(seen: string[]): void {
	localStorage.setItem(NEW_BADGES_STORAGE_KEY, JSON.stringify({ version: 1, seen }));
}

beforeEach(() => {
	vi.resetModules();
	localStorage.clear();
});

afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

describe('new badge baselines', () => {
	it('treats a fresh install as the baseline and shows no badges', async () => {
		const badges = await loadModule();
		await badges.initializeNewBadges();
		badges.registerNewBadgeAnchor('settings.data-bank');

		const state = get(badges.newBadges);
		expect(state.initialized).toBe(true);
		expect([...state.baseline]).toEqual(expect.arrayContaining(anchors));
		expect([...state.load]).toEqual([]);
		expect([...state.pending]).toEqual([]);
	});

	it('shows only new anchors for an existing user without a badge baseline', async () => {
		localStorage.setItem('settings.llm', '{"providerId":"demo"}');
		const badges = await loadModule();
		await badges.initializeNewBadges();
		badges.registerNewBadgeAnchor('settings.data-bank');

		const state = get(badges.newBadges);
		expect([...state.load]).toEqual(expect.arrayContaining(anchors));
		expect([...state.pending]).toEqual(['settings.data-bank']);
	});

	it('compares persisted anchors and ignores unknown stored values safely', async () => {
		seedBaseline(['settings.data-bank', 'removed.anchor', 42] as unknown as string[]);
		const badges = await loadModule();
		await badges.initializeNewBadges();
		badges.registerNewBadgeAnchor('settings.data-bank');
		badges.registerNewBadgeAnchor('memory.diagnostics');

		const state = get(badges.newBadges);
		expect(state.pending.has('settings.data-bank')).toBe(false);
		expect(state.pending.has('memory.diagnostics')).toBe(true);
		expect(state.load.has('settings.data-bank')).toBe(false);
	});

	it('treats an empty persisted baseline as a fresh install', async () => {
		seedBaseline([]);
		const badges = await loadModule();
		await badges.initializeNewBadges();
		expect([...get(badges.newBadges).load]).toEqual([]);
	});

	it('treats malformed storage as a fresh baseline', async () => {
		localStorage.setItem(NEW_BADGES_STORAGE_KEY, '{broken');
		const badges = await loadModule();
		await badges.initializeNewBadges();

		expect([...get(badges.newBadges).load]).toEqual([]);
	});
});

describe('new badge confirmation', () => {
	it('persists only registered visible anchors and keeps inline badges for this load', async () => {
		localStorage.setItem('settings.llm', '{}');
		const badges = await loadModule();
		await badges.initializeNewBadges();
		const unregisterPage = badges.registerNewBadgeAnchor('settings.data-bank');
		const unregisterInline = badges.registerNewBadgeAnchor('memory.diagnostics');

		badges.confirmNewBadgeAnchors([
			'settings.data-bank',
			'memory.diagnostics',
			'prompts.author-notes'
		]);
		await Promise.resolve();

		const state = get(badges.newBadges);
		expect(state.baseline.has('settings.data-bank')).toBe(true);
		expect(state.baseline.has('memory.diagnostics')).toBe(true);
		expect(state.baseline.has('prompts.author-notes')).toBe(false);
		expect([...state.pending]).toEqual([]);
		expect(state.load.has('memory.diagnostics')).toBe(true);
		const persisted = JSON.parse(localStorage.getItem(NEW_BADGES_STORAGE_KEY) ?? '{}') as {
			seen: string[];
		};
		expect(persisted.seen).toEqual(
			expect.arrayContaining(['settings.data-bank', 'memory.diagnostics'])
		);
		unregisterPage();
		unregisterInline();
	});

	it('confirms an opened settings page even when its navigation anchor is not mounted', async () => {
		localStorage.setItem('settings.llm', '{}');
		const badges = await loadModule();
		await badges.initializeNewBadges();
		badges.confirmNewBadgeSection('data-bank');
		await Promise.resolve();

		expect(get(badges.newBadges).baseline.has('settings.data-bank')).toBe(true);
		expect(get(badges.newBadges).load.has('settings.data-bank')).toBe(true);

		vi.resetModules();
		const reloaded = await loadModule();
		await reloaded.initializeNewBadges();
		expect(get(reloaded.newBadges).load.has('settings.data-bank')).toBe(false);
		expect(get(reloaded.newBadges).load.has('memory.diagnostics')).toBe(true);
	});

	it('keeps visibility registered until every mounted instance unregisters', async () => {
		localStorage.setItem('settings.llm', '{}');
		const badges = await loadModule();
		await badges.initializeNewBadges();
		const first = badges.registerNewBadgeAnchor('world-info.semantics');
		const second = badges.registerNewBadgeAnchor('world-info.semantics');
		first();
		expect(get(badges.newBadges).visible.has('world-info.semantics')).toBe(true);
		second();
		expect(get(badges.newBadges).visible.has('world-info.semantics')).toBe(false);
	});
});

describe('new badge storage failures', () => {
	it('does not crash or show badges when storage cannot be read', async () => {
		vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
			throw new Error('storage denied');
		});
		const badges = await loadModule();
		await badges.initializeNewBadges();
		expect([...get(badges.newBadges).load]).toEqual([]);
	});

	it('keeps confirmation in memory when persistence fails', async () => {
		localStorage.setItem('settings.llm', '{}');
		const badges = await loadModule();
		await badges.initializeNewBadges();
		vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
			throw new Error('storage denied');
		});
		badges.confirmNewBadgeSection('data-bank');
		await Promise.resolve();
		expect(get(badges.newBadges).baseline.has('settings.data-bank')).toBe(true);
	});

	it('is safe to initialize without a browser window', async () => {
		vi.stubGlobal('window', undefined);
		const badges = await loadModule();
		await badges.initializeNewBadges();
		expect(get(badges.newBadges).initialized).toBe(true);
		expect([...get(badges.newBadges).load]).toEqual([]);
	});
});
