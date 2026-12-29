import type { ChatMessageView } from '../core/types';
import type { LlmConfig } from '../llm/types';
import type { ThemeConfig } from '../theme/theme';

export interface GuidedDemoStep {
	id: string;
	eyebrow: string;
	title: string;
	description: string;
	hint: string;
	target: string;
}

export const GUIDED_DEMO_STEPS: readonly GuidedDemoStep[] = [
	{
		id: 'workspace',
		eyebrow: 'MEET COSBOX',
		title: '一个会记住故事的工作台',
		description: 'AI 角色、世界状态与对话，在同一个空间里持续发生。',
		hint: '从「校庆前夜」开始，也可以随时创建自己的角色与工作区。',
		target: '[data-chat-input]'
	},
	{
		id: 'character',
		eyebrow: 'CHARACTER & WORLD',
		title: '先认识林夏，也认识她的世界',
		description: '人物性格、五段提示词、属性与世界观，共同决定她怎么说话。',
		hint: '切到「世界」页，地点、衣柜与日程都属于这个故事。',
		target: '.character-panel'
	},
	{
		id: 'story',
		eyebrow: 'A WORLD THAT MOVES',
		title: '一句话，世界就向前一步',
		description: '发送「风把展板吹倒了」，看工具调用如何改变真实状态。',
		hint: '记忆保留约定，版本时间线保留每一次变化。',
		target: '[data-chat-input]'
	},
	{
		id: 'model',
		eyebrow: 'BRING YOUR OWN MODEL',
		title: '模型是能力，不是主角',
		description: '多协议接入、上下文与输出预算，都服务于同一个角色与世界。',
		hint: '四种协议、四档上下文（默认 256k）与 32k 输出预算。',
		target: '[data-settings-item="model.services"]'
	},
	{
		id: 'space',
		eyebrow: 'MAKE IT YOURS',
		title: '把工作台变成你的空间',
		description: '主题、工作区背景与窗口外观，都可以独立调整。',
		hint: '浅色、深色和自定义主题都使用同一套 token。',
		target: '[data-settings-item="theme.background"]'
	},
	{
		id: 'continue',
		eyebrow: 'CONTINUE ANYWHERE',
		title: '故事不只在桌面继续',
		description: '用手机打开同一个入口，就是真实的移动端工作台。',
		hint: 'Web、Windows、Android 使用同一份工作区数据格式。',
		target: '.stage, .mp-stack'
	}
];

export interface GuidedDemoBaseline {
	background: string;
	appearance: string;
	messages: number;
}

export function guidedBackgroundKey(theme: ThemeConfig): string {
	return `${theme.officialBackgroundId}:${theme.backgroundImage === '' ? '' : 'custom'}:${theme.backgroundOpacity}:${theme.backgroundBlur}`;
}

export function guidedAppearanceKey(theme: ThemeConfig): string {
	return JSON.stringify({
		mode: theme.themeMode,
		preset: theme.presetId,
		light: theme.lightThemeId,
		dark: theme.darkThemeId,
		colors: theme.colors,
		transparent: theme.windowTransparency
	});
}

export function guidedModelSignature(config: LlmConfig): string {
	return JSON.stringify({
		protocol: config.protocol,
		context: config.modelContextWindow,
		output: config.maxTokens,
		services: config.modelServices?.map((service) => ({
			protocol: service.protocol,
			models: service.models?.map((model) => [model.contextWindow, model.maxTokens])
		}))
	});
}

export function guidedMessageFlags(messages: readonly ChatMessageView[]): {
	reasoning: boolean;
	tool: boolean;
} {
	let reasoning = false;
	let tool = false;
	for (const message of messages) {
		if (message.role !== 'assistant') continue;
		if (message.thinking !== undefined && message.thinking.trim() !== '') reasoning = true;
		for (const segment of message.segments ?? []) {
			if (segment.kind === 'thinking' && segment.content.trim() !== '') reasoning = true;
			if (segment.kind === 'tool') tool = true;
		}
	}
	return { reasoning, tool };
}
