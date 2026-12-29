import { describe, expect, it } from 'vitest';
import { DEFAULT_LLM_CONFIG } from '../llm/types';
import { DEFAULT_THEME_CONFIG } from '../theme/theme';
import {
	GUIDED_DEMO_STEPS,
	guidedAppearanceKey,
	guidedBackgroundKey,
	guidedMessageFlags,
	guidedModelSignature
} from './guided-demo';

describe('真实界面操作引导', () => {
	it('六段引导覆盖整个项目而不按版本日志展开', () => {
		expect(GUIDED_DEMO_STEPS).toHaveLength(6);
		expect(GUIDED_DEMO_STEPS[0]?.description).toContain('AI 角色');
		expect(GUIDED_DEMO_STEPS[2]?.description).toContain('风把展板吹倒了');
		expect(GUIDED_DEMO_STEPS[3]?.title).toBe('模型是能力，不是主角');
		expect(GUIDED_DEMO_STEPS[4]?.description).toContain('外观');
	});

	it('背景与外观变化可被可靠识别', () => {
		const base = guidedBackgroundKey(DEFAULT_THEME_CONFIG);
		expect(
			guidedBackgroundKey({ ...DEFAULT_THEME_CONFIG, officialBackgroundId: 'hourglass' })
		).not.toBe(base);
		expect(guidedBackgroundKey({ ...DEFAULT_THEME_CONFIG, backgroundOpacity: 0.5 })).not.toBe(base);
		const appearance = guidedAppearanceKey(DEFAULT_THEME_CONFIG);
		expect(guidedAppearanceKey({ ...DEFAULT_THEME_CONFIG, themeMode: 'light' })).not.toBe(
			appearance
		);
		expect(guidedAppearanceKey({ ...DEFAULT_THEME_CONFIG, presetId: 'custom' })).not.toBe(
			appearance
		);
	});

	it('模型签名包含协议、上下文、输出与模型服务', () => {
		const base = guidedModelSignature(DEFAULT_LLM_CONFIG);
		expect(guidedModelSignature({ ...DEFAULT_LLM_CONFIG, protocol: 'gemini-native' })).not.toBe(
			base
		);
		expect(guidedModelSignature({ ...DEFAULT_LLM_CONFIG, modelContextWindow: 131072 })).not.toBe(
			base
		);
		expect(guidedModelSignature({ ...DEFAULT_LLM_CONFIG, maxTokens: 8192 })).not.toBe(base);
	});

	it('消息观察同时识别思考与工具分段', () => {
		expect(
			guidedMessageFlags([
				{ id: 'a', role: 'assistant', content: '', timestamp: 1, thinking: '思考' },
				{
					id: 'b',
					role: 'assistant',
					content: '',
					timestamp: 2,
					segments: [{ kind: 'tool', content: '已执行', toolName: 'goto_location' }]
				}
			])
		).toEqual({ reasoning: true, tool: true });
		expect(guidedMessageFlags([{ id: 'u', role: 'user', content: '你好', timestamp: 1 }])).toEqual({
			reasoning: false,
			tool: false
		});
	});
});
