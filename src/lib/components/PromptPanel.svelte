<script lang="ts">
	import { defaultSystemPrompt } from '../context/pipeline';
	import { getEditionRules } from '../platform/edition';
	import { DEFAULT_PROFILE, type AppProfile } from '../stores/settings.svelte';
	import Checkbox from './Checkbox.svelte';
	import PageHeader from './PageHeader.svelte';
	import NewBadge from './NewBadge.svelte';

	interface Props {
		profile: AppProfile;
		onSaveProfile: (profile: AppProfile) => Promise<void>;
	}

	let { profile, onSaveProfile }: Props = $props();

	const rules = getEditionRules();

	let systemPrompt = $state('');
	let characterPrompt = $state('');
	let userPrompt = $state('');
	let worldPrompt = $state('');
	let stylePrompt = $state('');
	let creatorNotes = $state('');
	let creatorNotesEnabled = $state(true);
	let creatorNotesDepth = $state(DEFAULT_PROFILE.creatorNotesDepth ?? 4);
	let creatorNotesPosition = $state<'before' | 'after'>('after');
	let creatorNotesOrder = $state(0);
	let postHistoryInstructions = $state('');
	let postHistoryInstructionsEnabled = $state(true);
	let postHistoryInstructionsDepth = $state(DEFAULT_PROFILE.postHistoryInstructionsDepth ?? 4);
	let postHistoryInstructionsPosition = $state<'before' | 'after'>('after');
	let postHistoryInstructionsOrder = $state(0);
	let mesExample = $state('');
	let mesExampleEnabled = $state(true);
	let mesExampleDepth = $state(DEFAULT_PROFILE.mesExampleDepth ?? 2);
	let mesExampleOrder = $state(0);
	let saving = $state(false);

	$effect(() => {
		systemPrompt = profile.systemPrompt ?? '';
		characterPrompt = profile.characterPrompt ?? '';
		userPrompt = profile.userPrompt ?? '';
		worldPrompt = profile.worldPrompt ?? '';
		stylePrompt = profile.stylePrompt ?? '';
		creatorNotes = profile.creatorNotes ?? '';
		creatorNotesEnabled = profile.creatorNotesEnabled !== false;
		creatorNotesDepth = profile.creatorNotesDepth ?? DEFAULT_PROFILE.creatorNotesDepth ?? 4;
		creatorNotesPosition =
			profile.creatorNotesPosition === 0 || profile.creatorNotesPosition === 'before'
				? 'before'
				: 'after';
		creatorNotesOrder = profile.creatorNotesOrder ?? 0;
		postHistoryInstructions = profile.postHistoryInstructions ?? '';
		postHistoryInstructionsEnabled = profile.postHistoryInstructionsEnabled !== false;
		postHistoryInstructionsDepth =
			profile.postHistoryInstructionsDepth ?? DEFAULT_PROFILE.postHistoryInstructionsDepth ?? 4;
		postHistoryInstructionsPosition =
			profile.postHistoryInstructionsPosition === 0 ||
			profile.postHistoryInstructionsPosition === 'before'
				? 'before'
				: 'after';
		postHistoryInstructionsOrder = profile.postHistoryInstructionsOrder ?? 0;
		mesExample = profile.mesExample ?? '';
		mesExampleEnabled = profile.mesExampleEnabled !== false;
		mesExampleDepth = profile.mesExampleDepth ?? DEFAULT_PROFILE.mesExampleDepth ?? 2;
		mesExampleOrder = profile.mesExampleOrder ?? 0;
	});

	async function save(): Promise<void> {
		saving = true;
		try {
			const next: AppProfile = {
				...profile,
				systemPrompt: systemPrompt.trim() || null,
				characterPrompt: characterPrompt.trim() || null,
				userPrompt: userPrompt.trim() || null,
				worldPrompt: worldPrompt.trim() || null,
				stylePrompt: stylePrompt.trim() || null,
				creatorNotes: creatorNotes.trim() || null,
				creatorNotesEnabled,
				creatorNotesDepth,
				creatorNotesPosition,
				creatorNotesOrder,
				postHistoryInstructions: postHistoryInstructions.trim() || null,
				postHistoryInstructionsEnabled,
				postHistoryInstructionsDepth,
				postHistoryInstructionsPosition,
				postHistoryInstructionsOrder,
				mesExample: mesExample.trim() || null,
				mesExampleEnabled,
				mesExampleDepth,
				mesExampleOrder
			};
			await onSaveProfile(next);
		} finally {
			saving = false;
		}
	}

	/** 只重置五段提示词；角色名仍在「设置」页维护。 */
	async function reset(): Promise<void> {
		saving = true;
		try {
			const name = profile.name.trim() || DEFAULT_PROFILE.name;
			const next: AppProfile = {
				...profile,
				name,
				systemPrompt: defaultSystemPrompt(name),
				characterPrompt: null,
				userPrompt: null,
				worldPrompt: null,
				stylePrompt: null,
				creatorNotes: null,
				creatorNotesEnabled: true,
				creatorNotesDepth: DEFAULT_PROFILE.creatorNotesDepth ?? 4,
				creatorNotesPosition: 'after',
				creatorNotesOrder: 0,
				postHistoryInstructions: null,
				postHistoryInstructionsEnabled: true,
				postHistoryInstructionsDepth: DEFAULT_PROFILE.postHistoryInstructionsDepth ?? 4,
				postHistoryInstructionsPosition: 'after',
				postHistoryInstructionsOrder: 0,
				mesExample: null,
				mesExampleEnabled: true,
				mesExampleDepth: DEFAULT_PROFILE.mesExampleDepth ?? 2,
				mesExampleOrder: 0
			};
			await onSaveProfile(next);
		} finally {
			saving = false;
		}
	}
</script>

<div class="panel content-panel">
	<PageHeader title="提示词" badge={profile.name.trim() || '未命名角色'}>
		{#snippet actions()}
			<button class="btn btn-primary" onclick={save} disabled={saving}>保存提示词</button>
			<button class="btn" onclick={reset} disabled={saving}>恢复默认提示词</button>
			{#if saving}<span class="muted">保存中…</span>{/if}
		{/snippet}
	</PageHeader>

	{#if rules.contentNotice !== ''}
		<p class="muted edition-notice">{rules.contentNotice}</p>
	{/if}

	<div class="card prompt-card">
		<h3 class="card-title">系统提示词（{rules.promptRuleLabel}）</h3>
		<div class="field">
			<textarea
				id="prompt-system"
				class="textarea prompt-textarea"
				bind:value={systemPrompt}
				placeholder="留空则使用内置默认模板"></textarea>
		</div>
	</div>

	<div class="card prompt-card">
		<h3 class="card-title">人物提示词</h3>
		<div class="field">
			<textarea
				id="prompt-character"
				class="textarea prompt-textarea"
				bind:value={characterPrompt}
				placeholder="例如：你是绫音，16 岁高中女生，性格安静但偶尔毒舌……"></textarea>
		</div>
	</div>

	<div class="card prompt-card">
		<h3 class="card-title">用户提示词</h3>
		<div class="field">
			<textarea
				id="prompt-user"
				class="textarea prompt-textarea"
				bind:value={userPrompt}
				placeholder="例如：用户是你的同班同学，与你相识多年……"></textarea>
		</div>
	</div>

	<div class="card prompt-card">
		<h3 class="card-title">世界观提示词</h3>
		<div class="field">
			<textarea
				id="prompt-world"
				class="textarea prompt-textarea"
				bind:value={worldPrompt}
				placeholder="例如：故事发生在一座现代虚拟学园，表面平静但存在超自然角落……"></textarea>
		</div>
	</div>

	<div class="card prompt-card">
		<h3 class="card-title">风格提示词</h3>
		<div class="field">
			<textarea
				id="prompt-style"
				class="textarea prompt-textarea"
				bind:value={stylePrompt}
				placeholder="例如：使用余华式的冷静克制笔触，少用形容词，多用短句……"></textarea>
		</div>
	</div>

	<div class="card prompt-card">
		<div class="row-actions prompt-card-head">
			<h3 class="card-title prompt-new-title">
				作者注释
				<NewBadge anchor="prompts.author-notes" />
			</h3>
			<Checkbox
				id="creator-notes-enabled"
				checked={creatorNotesEnabled}
				label="启用"
				onChange={(checked) => (creatorNotesEnabled = checked)}
			/>
		</div>
		<div class="field">
			<textarea
				id="prompt-creator-notes"
				class="textarea prompt-textarea"
				bind:value={creatorNotes}
				placeholder="作者注释"></textarea>
		</div>
		<div class="grid-3 insertion-fields">
			<div class="field">
				<label for="creator-notes-depth">插入深度</label>
				<input
					id="creator-notes-depth"
					class="input"
					type="number"
					min="0"
					bind:value={creatorNotesDepth}
				/>
			</div>
			<div class="field">
				<label for="creator-notes-position">插入位置</label>
				<select id="creator-notes-position" class="input" bind:value={creatorNotesPosition}>
					<option value="before">消息之前</option>
					<option value="after">消息之后</option>
				</select>
			</div>
			<div class="field">
				<label for="creator-notes-order">顺序</label>
				<input
					id="creator-notes-order"
					class="input"
					type="number"
					bind:value={creatorNotesOrder}
				/>
			</div>
		</div>
	</div>

	<div class="card prompt-card">
		<div class="row-actions prompt-card-head">
			<h3 class="card-title prompt-new-title">
				历史后指令
				<NewBadge anchor="prompts.post-history" />
			</h3>
			<Checkbox
				id="post-history-enabled"
				checked={postHistoryInstructionsEnabled}
				label="启用"
				onChange={(checked) => (postHistoryInstructionsEnabled = checked)}
			/>
		</div>
		<div class="field">
			<textarea
				id="prompt-post-history"
				class="textarea prompt-textarea"
				bind:value={postHistoryInstructions}
				placeholder="历史后指令"></textarea>
		</div>
		<div class="grid-3 insertion-fields">
			<div class="field">
				<label for="post-history-depth">插入深度</label>
				<input
					id="post-history-depth"
					class="input"
					type="number"
					min="0"
					bind:value={postHistoryInstructionsDepth}
				/>
			</div>
			<div class="field">
				<label for="post-history-position">插入位置</label>
				<select
					id="post-history-position"
					class="input"
					bind:value={postHistoryInstructionsPosition}
				>
					<option value="before">消息之前</option>
					<option value="after">消息之后</option>
				</select>
			</div>
			<div class="field">
				<label for="post-history-order">顺序</label>
				<input
					id="post-history-order"
					class="input"
					type="number"
					bind:value={postHistoryInstructionsOrder}
				/>
			</div>
		</div>
	</div>

	<div class="card prompt-card">
		<div class="row-actions prompt-card-head">
			<h3 class="card-title">示例对话</h3>
			<Checkbox
				id="example-enabled"
				checked={mesExampleEnabled}
				label="启用"
				onChange={(checked) => (mesExampleEnabled = checked)}
			/>
		</div>
		<div class="field">
			<textarea
				id="prompt-example"
				class="textarea prompt-textarea"
				bind:value={mesExample}
				placeholder="<START>&#123;&#123;user&#125;&#125;：你好&#123;&#123;char&#125;&#125;：你好"
			></textarea>
		</div>
		<div class="grid-2 insertion-fields">
			<div class="field">
				<label for="example-depth">插入深度</label>
				<input
					id="example-depth"
					class="input"
					type="number"
					min="0"
					bind:value={mesExampleDepth}
				/>
			</div>
			<div class="field">
				<label for="example-order">顺序</label>
				<input id="example-order" class="input" type="number" bind:value={mesExampleOrder} />
			</div>
		</div>
	</div>
</div>

<style>
	.prompt-textarea {
		min-height: 150px;
		line-height: 1.6;
	}

	.edition-notice {
		margin: 0 0 12px;
	}

	.prompt-card-head {
		justify-content: space-between;
		margin-bottom: 12px;
	}

	.prompt-new-title {
		display: flex;
		align-items: center;
		gap: 8px;
	}

	.insertion-fields {
		margin-top: 12px;
	}
</style>
