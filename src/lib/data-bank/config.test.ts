import { describe, expect, it } from 'vitest';
import {
	canUseDataBank,
	createDefaultDataBankSettings,
	modelIdentity,
	normalizeDataBankSettings
} from './config';

const model = {
	baseUrl: 'https://example.test/v1/',
	apiKey: 'secret',
	model: 'embed-model',
	dimensions: 3
};

function verified() {
	return {
		...createDefaultDataBankSettings(),
		enabled: true,
		model,
		verifiedIdentity: modelIdentity(model),
		verifiedDimensions: 3
	};
}

describe('data bank config', () => {
	it('默认关闭且不包含验证信息', () => {
		const settings = createDefaultDataBankSettings();
		expect(settings.enabled).toBe(false);
		expect(settings.verifiedIdentity).toBeNull();
		expect(settings.verifiedDimensions).toBeNull();
		expect(canUseDataBank(settings)).toBe(false);
	});

	it('每次创建独立且可变的模型配置', () => {
		const first = createDefaultDataBankSettings();
		const second = createDefaultDataBankSettings();
		first.model.model = 'embed-model';

		expect(first.model.model).toBe('embed-model');
		expect(second.model.model).toBe('');
		expect(first.model).not.toBe(second.model);
	});

	it('归一化尾斜杠、无效值和检索参数', () => {
		const settings = normalizeDataBankSettings({
			model: { ...model, baseUrl: ' https://example.test/v1/// ' },
			topK: 0,
			threshold: 5,
			tokenBudget: -2
		});
		expect(settings.model.baseUrl).toBe('https://example.test/v1');
		expect(settings.enabled).toBe(false);
		expect(settings.topK).toBe(8);
		expect(settings.threshold).toBe(0.25);
		expect(settings.tokenBudget).toBe(2500);
	});

	it('identity 包含地址、模型和维度但不包含 key', () => {
		expect(modelIdentity(model)).toBe('https://example.test/v1::embed-model::3');
		expect(modelIdentity({ ...model, apiKey: 'another' })).not.toContain('secret');
		expect(modelIdentity({ ...model, apiKey: 'another' })).not.toContain('another');
	});

	it('只接受已开启且与当前模型匹配的验证结果', () => {
		expect(canUseDataBank(verified())).toBe(true);
		expect(canUseDataBank({ ...verified(), enabled: false })).toBe(false);
		expect(canUseDataBank({ ...verified(), verifiedIdentity: null })).toBe(false);
		expect(canUseDataBank({ ...verified(), verifiedDimensions: 4 })).toBe(false);
		expect(canUseDataBank({ ...verified(), model: { ...model, model: 'other' } })).toBe(false);
		expect(canUseDataBank({ ...verified(), model: { ...model, baseUrl: '' } })).toBe(false);
	});

	it('配置未指定维度时仍要求实际验证维度', () => {
		const automatic = {
			baseUrl: model.baseUrl,
			apiKey: model.apiKey,
			model: model.model
		};
		const settings = {
			...verified(),
			model: automatic,
			verifiedIdentity: modelIdentity(automatic)
		};
		expect(canUseDataBank(settings)).toBe(true);
		expect(canUseDataBank({ ...settings, verifiedDimensions: null })).toBe(false);
	});
});
