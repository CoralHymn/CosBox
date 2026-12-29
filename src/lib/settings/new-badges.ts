import { writable, type Readable, type Writable } from 'svelte/store';
import { hasStorageInitializationMarker } from '../platform/storage';
import type { SettingsSectionId } from './metadata';

export const NEW_BADGES_STORAGE_KEY = 'cosbox.new-badges.v1';
const LEGACY_BASELINE_ANCHOR = 'legacy.v0.1.3';

export const NEW_BADGE_ANCHORS = {
	'settings.data-bank': { section: 'data-bank', page: true },
	'prompts.author-notes': { section: null },
	'prompts.post-history': { section: null },
	'world-info.semantics': { section: null },
	'world-info.match-debug': { section: null },
	'memory.diagnostics': { section: null },
	'character-card.v3-file-import': { section: null }
} as const satisfies Record<string, { section: SettingsSectionId | null; page?: boolean }>;

export type NewBadgeAnchor = keyof typeof NEW_BADGE_ANCHORS;

interface PersistedBaseline {
	version: 1;
	seen: string[];
}

export interface NewBadgesState {
	initialized: boolean;
	baseline: ReadonlySet<string>;
	/** 本次加载开始时尚未确认的入口，不随页内确认消失。 */
	load: ReadonlySet<string>;
	/** 尚未确认且当前已注册可见的入口。 */
	pending: ReadonlySet<string>;
	visible: ReadonlySet<string>;
}

const allAnchors = Object.keys(NEW_BADGE_ANCHORS);
const visibleCounts = new Map<string, number>();

function emptyState(): NewBadgesState {
	return {
		initialized: false,
		baseline: new Set(),
		load: new Set(),
		pending: new Set(),
		visible: new Set()
	};
}

async function hasExistingCosBoxData(): Promise<boolean> {
	if (typeof window === 'undefined') {
		return false;
	}
	try {
		if (await hasStorageInitializationMarker()) {
			return true;
		}
		const legacyKeys = [
			'settings.llm',
			'settings.profile',
			'workspaces.list',
			'workspaces.current'
		];
		if (legacyKeys.some((key) => window.localStorage.getItem(key) !== null)) {
			return true;
		}
		if (typeof indexedDB.databases === 'function') {
			const databases = await indexedDB.databases();
			const name = databases.find((database) => database.name?.startsWith('cosbox') === true)?.name;
			if (name === undefined) {
				return false;
			}
			return await new Promise<boolean>((resolve) => {
				const request = indexedDB.open(name);
				request.onerror = () => resolve(false);
				request.onsuccess = () => {
					const db = request.result;
					if (!db.objectStoreNames.contains('kv')) {
						db.close();
						resolve(false);
						return;
					}
					const transaction = db.transaction('kv', 'readonly');
					const store = transaction.objectStore('kv');
					const keys = ['settings.llm', 'workspaces.list', 'workspaces.current'];
					const reads = keys.map((key) => store.getKey(key));
					transaction.oncomplete = () => {
						db.close();
						resolve(reads.some((read) => read.result !== undefined));
					};
					transaction.onerror = () => {
						db.close();
						resolve(false);
					};
				};
			});
		}
	} catch {
		// 无法探测旧数据时按新安装处理。
	}
	return false;
}

async function readBaseline(): Promise<Set<string>> {
	if (typeof window === 'undefined') {
		return new Set(allAnchors);
	}
	let raw: string | null;
	try {
		raw = window.localStorage.getItem(NEW_BADGES_STORAGE_KEY);
	} catch {
		return new Set(allAnchors);
	}
	if (raw === null) {
		return (await hasExistingCosBoxData())
			? new Set([LEGACY_BASELINE_ANCHOR])
			: new Set(allAnchors);
	}
	try {
		const parsed: unknown = JSON.parse(raw);
		if (
			typeof parsed !== 'object' ||
			parsed === null ||
			!('version' in parsed) ||
			parsed.version !== 1 ||
			!('seen' in parsed) ||
			!Array.isArray(parsed.seen)
		) {
			return new Set(allAnchors);
		}
		const seen = new Set(
			parsed.seen.filter((anchor): anchor is string => typeof anchor === 'string')
		);
		return seen.size === 0 ? new Set(allAnchors) : seen;
	} catch {
		// 基线损坏时按新安装处理，不展示无法可靠判断的新增提示。
		return new Set(allAnchors);
	}
}

function writeBaseline(baseline: ReadonlySet<string>): void {
	if (typeof window === 'undefined') {
		return;
	}
	try {
		const value: PersistedBaseline = { version: 1, seen: [...baseline] };
		window.localStorage.setItem(NEW_BADGES_STORAGE_KEY, JSON.stringify(value));
	} catch {
		// 持久化失败时仍保留当前内存会话的确认状态。
	}
}

let state = emptyState();
const badgeStore: Writable<NewBadgesState> = writable(emptyState());
let initialization: Promise<void> | null = null;

function publish(): void {
	const pending = new Set(
		[...state.load].filter((anchor) => !state.baseline.has(anchor) && state.visible.has(anchor))
	);
	badgeStore.set({ ...state, pending });
}

export const newBadges: Readable<NewBadgesState> = badgeStore;

/** 建立或读取 anchor 基线。重复调用共享同一次初始化。 */
export function initializeNewBadges(): Promise<void> {
	if (state.initialized) {
		return Promise.resolve();
	}
	if (initialization !== null) {
		return initialization;
	}
	initialization = (async () => {
		const baseline = await readBaseline();
		const load = new Set(allAnchors.filter((anchor) => !baseline.has(anchor)));
		state = { ...state, initialized: true, baseline, load };
		writeBaseline(baseline);
		publish();
	})();
	return initialization;
}

/** 组件挂载时注册可见 anchor，多个实例共享同一 anchor 的可见性。 */
export function registerNewBadgeAnchor(anchor: NewBadgeAnchor): () => void {
	initializeNewBadges();
	const count = visibleCounts.get(anchor) ?? 0;
	visibleCounts.set(anchor, count + 1);
	state = { ...state, visible: new Set(visibleCounts.keys()) };
	publish();
	let registered = true;
	return () => {
		if (!registered) {
			return;
		}
		registered = false;
		const nextCount = (visibleCounts.get(anchor) ?? 1) - 1;
		if (nextCount > 0) {
			visibleCounts.set(anchor, nextCount);
		} else {
			visibleCounts.delete(anchor);
		}
		state = { ...state, visible: new Set(visibleCounts.keys()) };
		publish();
	};
}

function confirmInitialized(anchors: readonly NewBadgeAnchor[], visibleOnly: boolean): void {
	const confirmed = anchors.filter((anchor) => !visibleOnly || state.visible.has(anchor));
	if (confirmed.length === 0 || confirmed.every((anchor) => state.baseline.has(anchor))) {
		return;
	}
	const baseline = new Set(state.baseline);
	for (const anchor of confirmed) {
		baseline.add(anchor);
	}
	state = { ...state, baseline };
	writeBaseline(baseline);
	publish();
}

/** 打开设置页时仅确认当前平台实际可见的 anchor。 */
export function confirmNewBadgeAnchors(anchors: readonly NewBadgeAnchor[]): void {
	void initializeNewBadges().then(() => confirmInitialized(anchors, true));
}

/** 当前设置页已经展示，即使anchor只出现在导航上也应确认。 */
export function confirmNewBadgeSection(section: SettingsSectionId): void {
	const anchors = allAnchors.filter(
		(anchor): anchor is NewBadgeAnchor =>
			NEW_BADGE_ANCHORS[anchor as NewBadgeAnchor].section === section
	);
	if (anchors.length === 0) {
		return;
	}
	void initializeNewBadges().then(() => {
		const visibleAnchors = anchors.filter((anchor) => {
			const metadata = NEW_BADGE_ANCHORS[anchor];
			return ('page' in metadata && metadata.page === true) || state.visible.has(anchor);
		});
		confirmInitialized(visibleAnchors, false);
	});
}
