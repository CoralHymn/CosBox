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
		onOpenWardrobe: () => void;
		onOpenSchedule: () => void;
		onOpenTimeline: () => void;
	}

	let {
		profile,
		characterState,
		workspaceName,
		pulse = 0,
		onOpenWardrobe,
		onOpenSchedule,
		onOpenTimeline
	}: Props = $props();

	const displayName = $derived(profile.name.trim() || '未命名角色');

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
		badge={workspaceName}
	/>

	<div class="character-grid">
		<section class="card character-profile-card">
			<div class="character-hero">
				<div class="character-hero-text">
					<h3>{displayName}</h3>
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
				</div>
			</div>
			<div class="character-state-preview">
				<StatePreview characterState={characterState} {pulse} />
			</div>

			<div class="character-capabilities" aria-label="角色相关能力">
				<button class="character-capability" aria-label="衣柜" onclick={onOpenWardrobe}>
					<span class="character-capability-ico"><Icon name="shirt" size={15} /></span>
					<span>
						<strong>衣柜</strong>
					</span>
				</button>
				<button class="character-capability" aria-label="日程" onclick={onOpenSchedule}>
					<span class="character-capability-ico"><Icon name="calendar-days" size={15} /></span>
					<span>
						<strong>日程</strong>
					</span>
				</button>
				<button class="character-capability" aria-label="时间线" onclick={onOpenTimeline}>
					<span class="character-capability-ico"><Icon name="git-branch" size={15} /></span>
					<span>
						<strong>时间线</strong>
					</span>
				</button>
			</div>
		</section>
	</div>
</div>
