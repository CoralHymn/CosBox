import {
	canUseDataBank,
	DEFAULT_DATA_BANK_SETTINGS,
	modelIdentity,
	normalizeDataBankSettings,
	type DataBankDocument,
	type DataBankHit,
	type DataBankRetrievalResult,
	type DataBankSettings
} from '../data-bank/types';
import { DataBankService, type DataBankRebuildResult } from '../data-bank/service';
import { KvDataBankRepository } from '../db/data-bank-repo';
import type { KvStore } from '../db/repository';
import type { ScopedKv } from '../db/scoped-kv';

const SETTINGS_KEY = 'settings.dataBank';

/** Data Bank 状态：模型配置全局保存，资料与向量按工作区隔离。 */
export function createDataBankStore(kv: KvStore, scopedKv: ScopedKv) {
	let settings = $state<DataBankSettings>({ ...DEFAULT_DATA_BANK_SETTINGS });
	let documents = $state<DataBankDocument[]>([]);
	let loaded = $state(false);
	let busy = $state(false);
	let error = $state<string | null>(null);
	let activeService: DataBankService | null = null;
	const repo = new KvDataBankRepository(scopedKv);

	const available = $derived(canUseDataBank(settings));
	const readyCount = $derived(
		documents.filter(
			(document) =>
				document.enabled &&
				document.status === 'ready' &&
				document.modelIdentity === modelIdentity(settings.model) &&
				document.dimensions === settings.verifiedDimensions
		).length
	);

	function service(): DataBankService {
		return activeService ?? new DataBankService({ settings, repo });
	}

	async function load(): Promise<void> {
		activeService?.cancel();
		const [savedSettings, savedDocuments] = await Promise.all([
			kv.get<DataBankSettings>(SETTINGS_KEY),
			repo.getAll()
		]);
		settings =
			savedSettings === undefined
				? { ...DEFAULT_DATA_BANK_SETTINGS }
				: normalizeDataBankSettings(savedSettings);
		documents = savedDocuments;
		loaded = true;
	}

	async function saveSettings(next: DataBankSettings): Promise<void> {
		const normalized = normalizeDataBankSettings(next);
		if (
			normalized.verifiedIdentity !== modelIdentity(normalized.model) ||
			(normalized.model.dimensions !== undefined &&
				normalized.verifiedDimensions !== normalized.model.dimensions)
		) {
			normalized.verifiedIdentity = null;
			normalized.verifiedDimensions = null;
		}
		settings = normalized;
		await kv.set(SETTINGS_KEY, normalized);
	}

	async function testConnection(): Promise<{ dimensions: number }> {
		if (!settings.enabled) {
			throw new Error('开启 Data Bank 后才能测试嵌入模型');
		}
		busy = true;
		error = null;
		try {
			const result = await service().testConnection();
			settings = {
				...settings,
				verifiedIdentity: result.identity,
				verifiedDimensions: result.dimensions
			};
			await kv.set(SETTINGS_KEY, settings);
			return { dimensions: result.dimensions };
		} catch (err) {
			settings = { ...settings, verifiedIdentity: null, verifiedDimensions: null };
			await kv.set(SETTINGS_KEY, settings);
			throw err;
		} finally {
			busy = false;
		}
	}

	async function refreshDocuments(): Promise<void> {
		documents = await repo.getAll();
	}

	async function addText(sourceName: string, content: string): Promise<DataBankDocument> {
		const document = await service().addText(sourceName, content);
		await refreshDocuments();
		return document;
	}

	async function importText(sourceName: string, content: string): Promise<DataBankDocument> {
		const document = await service().importText(sourceName, content);
		await refreshDocuments();
		return document;
	}

	async function setDocumentEnabled(id: string, enabled: boolean): Promise<void> {
		await service().setDocumentEnabled(id, enabled);
		await refreshDocuments();
	}

	async function deleteDocument(id: string): Promise<void> {
		await service().deleteDocument(id);
		await refreshDocuments();
	}

	async function deleteAll(): Promise<void> {
		activeService?.cancel();
		await service().deleteAll();
		documents = [];
	}

	async function rebuild(signal?: AbortSignal): Promise<DataBankRebuildResult> {
		if (busy) return { status: 'disabled', indexed: 0 };
		busy = true;
		error = null;
		try {
			activeService = new DataBankService({ settings, repo });
			return await activeService.rebuild(signal);
		} catch (err) {
			error = err instanceof Error ? err.message : '重建索引失败';
			throw err;
		} finally {
			await refreshDocuments();
			activeService = null;
			busy = false;
		}
	}

	function cancel(): void {
		activeService?.cancel();
	}

	async function retrieve(query: string): Promise<DataBankRetrievalResult> {
		return service().retrieve(query);
	}

	return {
		get settings() {
			return settings;
		},
		get documents() {
			return documents;
		},
		get loaded() {
			return loaded;
		},
		get busy() {
			return busy;
		},
		get error() {
			return error;
		},
		get available() {
			return available;
		},
		get readyCount() {
			return readyCount;
		},
		load,
		saveSettings,
		testConnection,
		addText,
		importText,
		setDocumentEnabled,
		deleteDocument,
		deleteAll,
		rebuild,
		cancel,
		retrieve
	};
}

export type DataBankStore = ReturnType<typeof createDataBankStore>;
export type { DataBankHit };
