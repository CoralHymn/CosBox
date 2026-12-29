import { describe, expect, it } from 'vitest';
import { rebuildFromNodes } from './snapshot';
import type { SnapshotNode } from './types';
import type { ChatMessage } from '../llm/types';

const toolTurns: ChatMessage[] = [
	{
		role: 'assistant',
		content: '',
		reasoning: '思考',
		reasoningDetails: [{ type: 'reasoning', encrypted_content: 'cipher' }],
		toolCalls: [{ id: 'c1', name: 'advance_time', arguments: { minutes: 10 } }]
	},
	{ role: 'tool', content: '已推进', toolCallId: 'c1', name: 'advance_time' }
];

function graph(delta: SnapshotNode['delta']): SnapshotNode[] {
	return [
		{
			id: 'root',
			parentId: null,
			timestamp: 1,
			metadata: { type: 'root', desc: '根' },
			delta: null
		},
		{ id: 'a1', parentId: 'root', timestamp: 2, metadata: { type: 'message', desc: '回复' }, delta }
	];
}

describe('协议元数据快照持久化', () => {
	it('重建时保留未清洗正文、签名/加密详情和完整工具回合', () => {
		const result = rebuildFromNodes(
			new Map(
				graph({
					kind: 'message',
					role: 'assistant',
					content: '展示正文',
					protocolContent: '  协议原文  ',
					reasoningDetails: [{ type: 'thinking', thinking: '思考', signature: 'sig' }],
					toolTurns
				}).map((node) => [node.id, node])
			),
			'a1'
		);
		expect(result.messages[0]).toMatchObject({
			protocolContent: '  协议原文  ',
			reasoningDetails: [{ type: 'thinking', thinking: '思考', signature: 'sig' }],
			toolTurns
		});
	});

	it('旧快照缺少新字段不崩溃', () => {
		const result = rebuildFromNodes(
			new Map(
				graph({ kind: 'message', role: 'assistant', content: '旧回复' }).map((node) => [
					node.id,
					node
				])
			),
			'a1'
		);
		expect(result.messages[0]).not.toHaveProperty('toolTurns');
		expect(result.messages[0]).not.toHaveProperty('reasoningDetails');
	});
});
