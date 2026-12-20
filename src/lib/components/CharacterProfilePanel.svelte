<script lang="ts">
	import type { CharacterState } from '../core/types';
	import type { AppProfile } from '../stores/settings.svelte';
	import Icon from './Icon.svelte';
	import PageHeader from './PageHeader.svelte';
	import StatePreview from './StatePreview.svelte';

	interface Props {
		profile: AppProfile;
		characterState: CharacterState;
		workspaceName: string;
		/** 演示状态变化高亮脉冲。 */
		pulse?: number;
		onOpenState: () => void;
		onOpenWardrobe: () => void;
		onOpenSchedule: () => void;
		onOpenTimeline: () => void;
	}

	let {
		profile,
		characterState,
		workspaceName,
		pulse = 0,
		onOpenState,
		onOpenWardrobe,
		onOpenSchedule,
		onOpenTimeline
	}: Props = $props();

	const displayName = $derived(profile.name.trim() || '未命名角色');
	const avatarText = $derived([...displayName][0] ?? '角');

	const promptRows = $derived([
		{ label: '系统提示词', value: profile.systemPrompt?.trim() ?? '', fallback: '内置默认模板' },
		{ label: '人物提示词', value: profile.characterPrompt?.trim() ?? '', fallback: '未填写' },
		{ label: '用户提示词', value: profile.userPrompt?.trim() ?? '', fallback: '未填写' },
		{ label: '世界观提示词', value: profile.worldPrompt?.trim() ?? '', fallback: '未填写' },
		{ label: '风格提示词', value: profile.stylePrompt?.trim() ?? '', fallback: '未填写' }
	]);

	const promptFilledCount = $derived(promptRows.filter((row) => row.value !== '').length);

	const attributeEntries = $derived(Object.entries(characterState.attributes));

	function preview(value: string, fallback: string): string {
		if (value === '') {
			return fallback;
		}
		const singleLine = value.replace(/\s+/g, ' ').trim();
		return singleLine.length > 88 ? `${singleLine.slice(0, 88)}…` : singleLine;
	}
</script>

<div class="panel character-panel">
	<PageHeader
		title="角色档案"
		subtitle="当前工作区只维护这一位角色。提示词与角色卡导入导出在二级导航中维护，其余能力从下方进入各自完整面板。"
		badge={workspaceName}
	/>

	<div class="character-grid">
		<section class="card character-profile-card">
			<div class="character-hero">
				<span class="character-avatar" aria-hidden="true">{avatarText}</span>
				<div class="character-hero-text">
					<h3>{displayName}</h3>
					<p class="muted">当前工作区的单角色档案 · 跟随工作区隔离保存</p>
					<div class="character-badges">
						<span class="badge-pill accent">{attributeEntries.length} 项属性</span>
						<span class="badge-pill">{characterState.outfit.wardrobe.length} 件衣柜</span>
						<span class="badge-pill">{characterState.schedule.entries.length} 条日程</span>
						<span class="badge-pill ok">{promptFilledCount} / 5 段提示词已填写</span>
					</div>
				</div>
			</div>

			<div class="character-prompt-summary">
				{#each promptRows as row (row.label)}
					<div class="character-prompt-row">
						<span class="character-prompt-label">{row.label}</span>
						<span class="character-prompt-value" class:empty={row.value === ''}>
							{preview(row.value, row.fallback)}
						</span>
					</div>
				{/each}
			</div>
		</section>

		<section class="card character-state-card">
			<div class="character-section-head">
				<div>
					<h3 class="card-title">当前状态摘要</h3>
					<p class="muted">来自当前工作区真实状态；修改请进入「状态」编辑，变更会生成快照。</p>
				</div>
			</div>
			<div class="character-state-preview">
				<StatePreview characterState={characterState} {pulse} />
			</div>

			<div class="character-capabilities" aria-label="角色相关能力">
				<button class="character-capability" aria-label="状态" onclick={onOpenState}>
					<span class="character-capability-ico"><Icon name="user" size={15} /></span>
					<span>
						<strong>状态</strong>
						<small>编辑穿着、属性与当前状态</small>
					</span>
				</button>
				<button class="character-capability" aria-label="衣柜" onclick={onOpenWardrobe}>
					<span class="character-capability-ico"><Icon name="shirt" size={15} /></span>
					<span>
						<strong>衣柜</strong>
						<small>维护真实衣柜条目与当前穿着</small>
					</span>
				</button>
				<button class="character-capability" aria-label="日程" onclick={onOpenSchedule}>
					<span class="character-capability-ico"><Icon name="calendar-days" size={15} /></span>
					<span>
						<strong>日程</strong>
						<small>时间推进与周期性日程表</small>
					</span>
				</button>
				<button class="character-capability" aria-label="时间线" onclick={onOpenTimeline}>
					<span class="character-capability-ico"><Icon name="git-branch" size={15} /></span>
					<span>
						<strong>时间线</strong>
						<small>查看快照、分支与回退</small>
					</span>
				</button>
			</div>
		</section>
	</div>
</div>
