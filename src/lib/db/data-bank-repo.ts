import { clonePlain } from '../core/clone';
import type { DataBankDocument, DataBankRepository } from '../data-bank/types';
import type { ScopedKv } from './scoped-kv';

export const DATA_BANK_DOCUMENTS_KEY = 'dataBank.documents';

/** Data Bank 工作区仓储：内容与向量均保存在现有本地键值存储中。 */
export class KvDataBankRepository implements DataBankRepository {
	constructor(private readonly kv: ScopedKv) {}

	async getAll(): Promise<DataBankDocument[]> {
		return clonePlain((await this.kv.get<DataBankDocument[]>(DATA_BANK_DOCUMENTS_KEY)) ?? []);
	}

	async upsert(document: DataBankDocument): Promise<void> {
		const documents = await this.getAll();
		const next = clonePlain(document);
		const index = documents.findIndex((entry) => entry.id === document.id);
		if (index === -1) {
			documents.push(next);
		} else {
			documents[index] = next;
		}
		await this.kv.set(DATA_BANK_DOCUMENTS_KEY, documents);
	}

	async remove(id: string): Promise<void> {
		const documents = await this.getAll();
		await this.kv.set(
			DATA_BANK_DOCUMENTS_KEY,
			documents.filter((document) => document.id !== id)
		);
	}

	async clear(): Promise<void> {
		await this.kv.remove(DATA_BANK_DOCUMENTS_KEY);
	}
}
