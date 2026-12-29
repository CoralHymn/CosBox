export interface EmbeddingModelConfig {
	baseUrl: string;
	apiKey: string;
	model: string;
	dimensions?: number;
}

export interface DataBankSettings {
	enabled: boolean;
	model: EmbeddingModelConfig;
	verifiedIdentity: string | null;
	verifiedDimensions: number | null;
	topK: number;
	threshold: number;
	tokenBudget: number;
}

export type DataBankDocumentStatus =
	'empty' | 'stale' | 'indexing' | 'ready' | 'error' | 'cancelled';

export interface DataBankChunk {
	index: number;
	text: string;
	vector?: number[];
}

export interface DataBankDocument {
	id: string;
	sourceName: string;
	content: string;
	enabled: boolean;
	chunks: DataBankChunk[];
	status: DataBankDocumentStatus;
	modelIdentity: string | null;
	dimensions: number | null;
	chunkCount: number;
	lastIndexedAt: string | null;
	error: string | null;
}

export interface DataBankHit {
	documentId: string;
	sourceName: string;
	chunkIndex: number;
	score: number;
	excerpt: string;
	tokens: number;
}

export type DataBankVectorHit = DataBankHit & { vector: readonly number[] };

export interface DataBankHitOptions {
	topK: number;
	threshold: number;
	tokenBudget: number;
}

export interface DataBankRepository {
	getAll(): Promise<DataBankDocument[]>;
	upsert(document: DataBankDocument): Promise<void>;
	remove(id: string): Promise<void>;
	clear(): Promise<void>;
}

export interface DataBankServiceDependencies {
	settings: DataBankSettings;
	repo: DataBankRepository;
}

export interface DataBankRetrievalResult {
	status: 'disabled' | 'empty' | 'ok';
	reason: string;
	hits: DataBankHit[];
	context?: string;
}

export {
	canUseDataBank,
	createDefaultDataBankSettings,
	DEFAULT_DATA_BANK_SETTINGS,
	modelIdentity,
	normalizeDataBankSettings
} from './config';
