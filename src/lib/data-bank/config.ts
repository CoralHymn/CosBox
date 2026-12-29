import type { DataBankSettings, EmbeddingModelConfig } from './types';

export const DEFAULT_DATA_BANK_SETTINGS: Readonly<DataBankSettings> = Object.freeze({
	enabled: false,
	model: Object.freeze({ baseUrl: '', apiKey: '', model: '' }),
	verifiedIdentity: null,
	verifiedDimensions: null,
	topK: 8,
	threshold: 0.25,
	tokenBudget: 2500
});

export function createDefaultDataBankSettings(): DataBankSettings {
	return {
		...DEFAULT_DATA_BANK_SETTINGS,
		model: { ...DEFAULT_DATA_BANK_SETTINGS.model }
	};
}

function integerInRange(value: unknown, fallback: number, min: number, max: number): number {
	return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max
		? value
		: fallback;
}

function normalizeModel(model?: Partial<EmbeddingModelConfig> | null): EmbeddingModelConfig {
	const dimensions = model?.dimensions;
	return {
		baseUrl: typeof model?.baseUrl === 'string' ? model.baseUrl.trim().replace(/\/+$/, '') : '',
		apiKey: typeof model?.apiKey === 'string' ? model.apiKey.trim() : '',
		model: typeof model?.model === 'string' ? model.model.trim() : '',
		...(typeof dimensions === 'number' && Number.isInteger(dimensions) && dimensions > 0
			? { dimensions }
			: {})
	};
}

export function normalizeDataBankSettings(
	settings?: Partial<DataBankSettings> | null
): DataBankSettings {
	return {
		enabled: settings?.enabled === true,
		model: normalizeModel(settings?.model),
		verifiedIdentity:
			typeof settings?.verifiedIdentity === 'string' && settings.verifiedIdentity.trim()
				? settings.verifiedIdentity.trim()
				: null,
		verifiedDimensions:
			integerInRange(settings?.verifiedDimensions, 0, 1, Number.MAX_SAFE_INTEGER) || null,
		topK: integerInRange(settings?.topK, DEFAULT_DATA_BANK_SETTINGS.topK, 1, 100),
		threshold:
			typeof settings?.threshold === 'number' &&
			Number.isFinite(settings.threshold) &&
			settings.threshold >= -1 &&
			settings.threshold <= 1
				? settings.threshold
				: DEFAULT_DATA_BANK_SETTINGS.threshold,
		tokenBudget: integerInRange(
			settings?.tokenBudget,
			DEFAULT_DATA_BANK_SETTINGS.tokenBudget,
			1,
			Number.MAX_SAFE_INTEGER
		)
	};
}

export function modelIdentity(config: EmbeddingModelConfig): string {
	const baseUrl = config.baseUrl.trim().replace(/\/+$/, '');
	const model = config.model.trim();
	return `${baseUrl}::${model}::${config.dimensions ?? 'auto'}`;
}

export function canUseDataBank(settings: DataBankSettings): boolean {
	if (
		!settings.enabled ||
		!settings.model.baseUrl.trim() ||
		!settings.model.model.trim() ||
		!settings.verifiedIdentity ||
		!settings.verifiedDimensions
	) {
		return false;
	}
	if (settings.verifiedIdentity !== modelIdentity(settings.model)) return false;
	return (
		settings.model.dimensions === undefined ||
		settings.model.dimensions === settings.verifiedDimensions
	);
}
