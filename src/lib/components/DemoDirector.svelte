<script lang="ts">
	import { onMount } from 'svelte';
	import {
		ArrowUpRight,
		Check,
		ChevronLeft,
		ChevronRight,
		Clock3,
		Copy,
		MapPin,
		Maximize2,
		Minimize2,
		Pause,
		Play,
		RotateCcw,
		Send,
		SkipForward,
		X
	} from '@lucide/svelte';
	import { GUIDED_DEMO_STEPS } from '../workspace/guided-demo';

	interface Props {
		phase: 'opening' | 'guided';
		step: number;
		playing: boolean;
		isMobile: boolean;
		sawReasoning: boolean;
		sawTool: boolean;
		busy: boolean;
		worldTime: string;
		location: string;
		viewKey: string;
		onBegin: () => void;
		onTogglePlay: () => void;
		onNext: () => void;
		onPrev: () => void;
		onStep: (index: number) => void;
		onLocate: () => void;
		onFillMessage: () => void;
		onOpenMemory: () => void;
		onComplete: () => void;
		onSkip: () => void;
		onReplay: () => void;
		onCopyLink: () => void;
		onInteract: () => void;
	}

	let {
		phase,
		step,
		playing,
		isMobile,
		sawReasoning,
		sawTool,
		busy,
		worldTime,
		location,
		viewKey,
		onBegin,
		onTogglePlay,
		onNext,
		onPrev,
		onStep,
		onLocate,
		onFillMessage,
		onOpenMemory,
		onComplete,
		onSkip,
		onReplay,
		onCopyLink,
		onInteract
	}: Props = $props();

	const chapterSeconds = 26;
	const task = $derived(GUIDED_DEMO_STEPS[step] ?? GUIDED_DEMO_STEPS[0]!);
	const finished = $derived(step >= GUIDED_DEMO_STEPS.length - 1);
	let chapterElapsed = $state(0);
	let minimized = $state(false);
	let focusRect = $state<{ left: number; top: number; width: number; height: number } | null>(null);

	function focusSelector(): string {
		if (step === 2 && sawTool) return isMobile ? '.mp-sheet' : '.inspector';
		if (step === 3) return '#svc-protocol';
		return task.target;
	}

	$effect(() => {
		if (phase !== 'guided') {
			focusRect = null;
			return;
		}
		void viewKey;
		let disposed = false;
		const measure = (): void => {
			if (disposed) return;
			const element = document.querySelector<HTMLElement>(focusSelector());
			if (element === null) return;
			const box = element.getBoundingClientRect();
			if (box.width <= 0 || box.height <= 0) return;
			focusRect = { left: box.left, top: box.top, width: box.width, height: box.height };
		};
		measure();
		const timer = window.setInterval(measure, 240);
		window.addEventListener('resize', measure);
		return () => {
			disposed = true;
			window.clearInterval(timer);
			window.removeEventListener('resize', measure);
		};
	});

	$effect(() => {
		chapterElapsed = 0;
		if (phase !== 'guided' || !playing) return;
		let last = performance.now();
		const timer = window.setInterval(() => {
			const now = performance.now();
			chapterElapsed += (now - last) / 1000;
			last = now;
			if (chapterElapsed >= chapterSeconds) {
				chapterElapsed = 0;
				onAutoNext();
			}
		}, 100);
		return () => window.clearInterval(timer);
	});

	function onAutoNext(): void {
		if (finished) onComplete();
		else onNext();
	}

	onMount(() => {
		const pauseForProduct = (event: Event): void => {
			const target = event.target as HTMLElement | null;
			if (target?.closest('.director-layer, .director-opening') === null) onInteract();
		};
		window.addEventListener('pointerdown', pauseForProduct, true);
		window.addEventListener('keydown', pauseForProduct, true);
		return () => {
			window.removeEventListener('pointerdown', pauseForProduct, true);
			window.removeEventListener('keydown', pauseForProduct, true);
		};
	});
</script>

{#if phase === 'opening'}
	<div class="director-opening" role="dialog" aria-modal="true" aria-label="CosBox 三分钟导览">
		<div class="opening-atmosphere" aria-hidden="true">
			<i></i><i></i><i></i>
			<div class="opening-grid"></div>
		</div>
		<div class="opening-shade" aria-hidden="true"></div>
		<div class="opening-content">
			<div class="opening-brand">
				<img src="/cosbox-mark.svg" alt="" width="44" height="44" />
				<span>CosBox</span>
				<b>PRODUCT TOUR · 03:00</b>
			</div>
			<p class="opening-kicker"><span></span> YOUR AI CHARACTER · YOUR WORLD · YOUR STORY</p>
			<h1>让故事<br /><em>拥有记忆</em></h1>
			<p class="opening-lede">走进真实工作台，认识一个会记住约定、状态与每次选择的世界。</p>
			<div class="opening-actions">
				<button type="button" class="opening-start" onclick={onBegin}>
					<Play size={16} fill="currentColor" />开始三分钟导览
				</button>
				<button type="button" class="opening-direct" onclick={onSkip}>
					直接进入工作台 <ArrowUpRight size={16} />
				</button>
			</div>
			<div class="opening-meta">
				<span><Clock3 size={13} /> 自定节奏，可随时暂停</span>
				<span><MapPin size={13} /> 从「校庆前夜」开始</span>
			</div>
		</div>
		<div class="opening-caption" aria-hidden="true">
			<span>REAL WORKSPACE</span>
			<b>角色 · 世界 · 记忆 · 时间线</b>
		</div>
	</div>
{:else}
	<div
		class="director-layer"
		class:minimized
		style:--focus-x="{focusRect ? focusRect.left + focusRect.width / 2 : 50}vw"
		style:--focus-y="{focusRect ? focusRect.top + focusRect.height / 2 : 50}vh"
	>
		<div class="director-atmosphere" aria-hidden="true"><i></i><i></i></div>
		{#if focusRect !== null}
			<div
				class="director-lens"
				style="left: {focusRect.left - 10}px; top: {focusRect.top - 10}px; width: {focusRect.width +
					20}px; height: {focusRect.height + 20}px;"
				aria-hidden="true"
			></div>
		{/if}

		{#key step}
			<section class="director-card" aria-label="当前导览章节" data-guided-step={step + 1}>
				<div class="director-card-head">
					<span class="director-kicker">{task.eyebrow}</span>
					<span class="director-count">0{step + 1} <i>/ 0{GUIDED_DEMO_STEPS.length}</i></span>
					<button
						class="director-minimize"
						type="button"
						onclick={() => (minimized = !minimized)}
						aria-label={minimized ? '展开章节说明' : '收起章节说明'}
					>
						{#if minimized}<Maximize2 size={14} />{:else}<Minimize2 size={14} />{/if}
					</button>
				</div>
				<div class="director-card-body" hidden={minimized}>
					<h2>{task.title}</h2>
					<p>{task.description}</p>
					<small>{task.hint}</small>
					<div class="live-context" aria-label="当前工作区状态">
						<span><Clock3 size={12} />{worldTime}</span>
						<span><MapPin size={12} />{location}</span>
						{#if busy}<b><i></i>流式生成中</b>{/if}
					</div>
					{#if step === 2}
						<div class="observation-list" aria-label="本轮观察进度">
							<span class:seen={sawTool}><i>{sawTool ? '✓' : '1'}</i>工具与状态</span>
							<span class:seen={sawReasoning}><i>{sawReasoning ? '✓' : '2'}</i>流式思考</span>
						</div>
					{/if}
				</div>
				<div class="director-card-actions" hidden={minimized}>
					{#if !finished}
						<button type="button" class="director-primary" onclick={onNext}>
							继续 <ChevronRight size={14} />
						</button>
						{#if step === 2}
							<button type="button" class="director-secondary" onclick={onFillMessage}>
								<Send size={13} />{sawTool ? '再发一次' : '填入示例'}
							</button>
							<button type="button" class="director-secondary" onclick={onOpenMemory}>记忆</button>
						{/if}
						<button type="button" class="director-text" onclick={onLocate}
							>{step === 2 && sawTool ? '查看版本' : '定位'}</button
						>
					{:else}
						<button type="button" class="director-primary" onclick={onComplete}
							><Check size={14} />完成导览</button
						>
						{#if !isMobile}
							<button type="button" class="director-secondary" onclick={onCopyLink}
								><Copy size={13} />手机入口</button
							>
						{/if}
					{/if}
				</div>
				<div class="director-card-foot" hidden={minimized}>
					<button type="button" onclick={onReplay}><RotateCcw size={12} />重播</button>
					<button type="button" onclick={onSkip}><X size={12} />跳过导览</button>
				</div>
			</section>
		{/key}

		<div class="director-mobile-controls">
			<button type="button" onclick={onPrev} disabled={step === 0} aria-label="上一章"
				><ChevronLeft size={17} /></button
			>
			<button type="button" onclick={onTogglePlay} aria-label={playing ? '暂停运镜' : '自动运镜'}
				>{#if playing}<Pause size={15} fill="currentColor" />{:else}<Play
						size={15}
						fill="currentColor"
					/>{/if}</button
			>
			<button type="button" onclick={onNext} disabled={finished} aria-label="下一章"
				><ChevronRight size={17} /></button
			>
		</div>

		<footer class="director-player" aria-label="导览播放控制">
			<div class="player-buttons">
				<button type="button" onclick={onTogglePlay} aria-label={playing ? '暂停运镜' : '自动运镜'}>
					{#if playing}<Pause size={16} fill="currentColor" />{:else}<Play
							size={16}
							fill="currentColor"
						/>{/if}
				</button>
				<button type="button" onclick={onPrev} disabled={step === 0} aria-label="上一章"
					><ChevronLeft size={17} /></button
				>
				<button type="button" onclick={onNext} disabled={finished} aria-label="下一章"
					><ChevronRight size={17} /></button
				>
			</div>
			<div class="chapter-track">
				{#each GUIDED_DEMO_STEPS as item, index (item.id)}
					<button
						type="button"
						class:active={index === step}
						class:done={index < step}
						aria-label={`第 ${index + 1} 章：${item.title}`}
						aria-current={index === step ? 'step' : undefined}
						onclick={() => onStep(index)}
					>
						<span class="chapter-label">{item.eyebrow}</span>
						<span class="chapter-line"><i class:playing={index === step && playing}></i></span>
					</button>
				{/each}
			</div>
			<span class="player-time">03:00</span>
			<button class="player-skip" type="button" onclick={onSkip} aria-label="跳过导览"
				><SkipForward size={16} /></button
			>
		</footer>
	</div>
{/if}

<style>
	.director-opening,
	.director-layer {
		position: fixed;
		inset: 0;
		z-index: 120;
		font-family: 'Inter', 'PingFang SC', 'Microsoft YaHei', system-ui, sans-serif;
	}
	.director-opening button:focus-visible,
	.director-layer button:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 3px;
	}

	/* Opening: a launch composition over the real workspace, not a chapter page. */
	.director-opening {
		overflow: hidden;
		color: var(--text-1);
		animation: opening-in 520ms ease-out both;
	}
	.opening-atmosphere,
	.opening-atmosphere > *,
	.opening-shade {
		position: absolute;
		inset: 0;
		pointer-events: none;
	}
	.opening-atmosphere {
		overflow: hidden;
	}
	.opening-atmosphere > i {
		position: absolute;
		width: 52vw;
		height: 52vw;
		border-radius: 50%;
		filter: blur(100px);
		opacity: 0.22;
		background: var(--accent-2);
		animation: aurora-a 15s ease-in-out infinite alternate;
	}
	.opening-atmosphere > i:nth-child(1) {
		left: -18vw;
		top: -24vw;
	}
	.opening-atmosphere > i:nth-child(2) {
		right: -22vw;
		bottom: -30vw;
		background: var(--accent);
		animation-delay: -7s;
	}
	.opening-atmosphere > i:nth-child(3) {
		left: 42%;
		top: 24%;
		width: 26vw;
		height: 26vw;
		opacity: 0.1;
	}
	.opening-grid {
		position: absolute;
		left: -20%;
		right: -20%;
		top: 42%;
		bottom: -42%;
		background-image:
			linear-gradient(color-mix(in srgb, var(--text-1) 7%, transparent) 1px, transparent 1px),
			linear-gradient(90deg, color-mix(in srgb, var(--text-1) 7%, transparent) 1px, transparent 1px);
		background-size: 64px 64px;
		transform: perspective(640px) rotateX(62deg) scale(1.35);
		transform-origin: center top;
		mask-image: linear-gradient(to bottom, transparent, black 28%, transparent 86%);
		animation: grid-drift 20s linear infinite;
	}
	.opening-shade {
		background:
			linear-gradient(
				90deg,
				color-mix(in srgb, var(--bg) 96%, transparent) 0%,
				color-mix(in srgb, var(--bg) 88%, transparent) 36%,
				color-mix(in srgb, var(--bg) 28%, transparent) 72%,
				color-mix(in srgb, var(--bg) 44%, transparent) 100%
			),
			radial-gradient(
				ellipse at 75% 45%,
				transparent 0%,
				color-mix(in srgb, var(--bg) 30%, transparent) 70%
			);
	}
	.opening-content {
		position: relative;
		z-index: 2;
		display: flex;
		flex-direction: column;
		justify-content: center;
		width: min(620px, 54vw);
		height: 100%;
		padding: 6vh 0 8vh 6vw;
	}
	.opening-brand {
		display: flex;
		align-items: center;
		gap: 11px;
		margin-bottom: clamp(36px, 7vh, 76px);
		font-size: 19px;
		font-weight: 750;
		letter-spacing: -0.03em;
		animation: copy-in 700ms 80ms both;
	}
	.opening-brand img {
		filter: drop-shadow(0 0 18px color-mix(in srgb, var(--accent) 40%, transparent));
	}
	.opening-brand b {
		margin-left: 8px;
		padding-left: 16px;
		border-left: 1px solid var(--border-2);
		color: var(--text-3);
		font-family: var(--font-mono);
		font-size: 8px;
		font-weight: 500;
		letter-spacing: 0.13em;
	}
	.opening-kicker {
		display: flex;
		align-items: center;
		gap: 8px;
		margin: 0 0 20px;
		color: var(--text-2);
		font-family: var(--font-mono);
		font-size: 9px;
		letter-spacing: 0.12em;
		animation: copy-in 700ms 160ms both;
	}
	.opening-kicker span {
		width: 6px;
		height: 6px;
		border-radius: 50%;
		background: var(--accent);
		box-shadow: 0 0 12px var(--accent);
	}
	.opening-content h1 {
		margin: 0;
		font-size: clamp(58px, 7.2vw, 108px);
		font-weight: 780;
		line-height: 0.98;
		letter-spacing: -0.065em;
		animation: title-in 900ms 220ms cubic-bezier(0.16, 1, 0.3, 1) both;
	}
	.opening-content h1 em {
		color: transparent;
		background: linear-gradient(105deg, var(--text-1) 4%, var(--accent) 58%, var(--accent-2) 100%);
		background-clip: text;
		-webkit-background-clip: text;
		font-style: normal;
	}
	.opening-lede {
		max-width: 470px;
		margin: 28px 0 0;
		color: var(--text-2);
		font-size: clamp(14px, 1.2vw, 17px);
		line-height: 1.8;
		animation: copy-in 700ms 360ms both;
	}
	.opening-actions {
		display: flex;
		align-items: center;
		gap: 20px;
		margin-top: 34px;
		animation: copy-in 700ms 440ms both;
	}
	.opening-start,
	.opening-direct {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 9px;
		min-height: 46px;
		border-radius: 999px;
		font-size: 12px;
		font-weight: 650;
		transition:
			transform 180ms,
			box-shadow 180ms,
			border-color 180ms;
	}
	.opening-start {
		padding: 0 21px;
		border: 1px solid color-mix(in srgb, var(--accent) 60%, var(--border));
		color: var(--on-accent);
		background: var(--accent);
		box-shadow: 0 12px 38px color-mix(in srgb, var(--accent) 20%, transparent);
	}
	.opening-start:hover {
		transform: translateY(-2px);
		box-shadow: 0 16px 46px color-mix(in srgb, var(--accent) 34%, transparent);
	}
	.opening-direct {
		padding: 0 2px;
		border: 0;
		color: var(--text-2);
		background: transparent;
	}
	.opening-direct:hover {
		color: var(--text-1);
	}
	.opening-meta {
		display: flex;
		gap: 20px;
		margin-top: 24px;
		color: var(--text-3);
		font-size: 9px;
		animation: copy-in 700ms 520ms both;
	}
	.opening-meta span {
		display: inline-flex;
		align-items: center;
		gap: 6px;
	}
	.opening-caption {
		position: absolute;
		right: 4vw;
		bottom: 5vh;
		display: flex;
		flex-direction: column;
		gap: 5px;
		padding: 12px 15px;
		border: 1px solid var(--border-2);
		border-radius: var(--radius-md);
		background: color-mix(in srgb, var(--surface-card) 82%, transparent);
		box-shadow: var(--shadow-floating);
		backdrop-filter: blur(14px);
		animation: copy-in 700ms 620ms both;
	}
	.opening-caption span {
		color: var(--accent);
		font-family: var(--font-mono);
		font-size: 7px;
		letter-spacing: 0.14em;
	}
	.opening-caption b {
		color: var(--text-2);
		font-size: 9px;
		font-weight: 500;
	}

	/* Guided director: product stays visible through a moving focus lens. */
	.director-layer {
		pointer-events: none;
	}
	.director-atmosphere,
	.director-atmosphere i {
		position: absolute;
		inset: 0;
		pointer-events: none;
	}
	.director-atmosphere {
		opacity: 0.16;
		background: radial-gradient(
			circle at var(--focus-x) var(--focus-y),
			color-mix(in srgb, var(--accent) 32%, transparent),
			transparent 34%
		);
		transition: background 500ms ease;
	}
	.director-atmosphere i {
		width: 38vw;
		height: 38vw;
		border-radius: 50%;
		filter: blur(80px);
		background: var(--accent-2);
		animation: aurora-a 18s ease-in-out infinite alternate;
	}
	.director-atmosphere i:first-child {
		left: -16vw;
		top: -20vw;
	}
	.director-atmosphere i:last-child {
		right: -18vw;
		bottom: -24vw;
		background: var(--accent);
		animation-delay: -8s;
	}
	.director-lens {
		position: fixed;
		border: 1px solid color-mix(in srgb, var(--accent) 78%, var(--text-1));
		border-radius: var(--radius-lg);
		box-shadow:
			0 0 0 9999px color-mix(in srgb, var(--bg) 56%, transparent),
			0 0 34px color-mix(in srgb, var(--accent) 28%, transparent),
			inset 0 0 26px color-mix(in srgb, var(--accent) 8%, transparent);
		transition:
			left 620ms cubic-bezier(0.22, 1, 0.36, 1),
			top 620ms cubic-bezier(0.22, 1, 0.36, 1),
			width 620ms cubic-bezier(0.22, 1, 0.36, 1),
			height 620ms cubic-bezier(0.22, 1, 0.36, 1),
			box-shadow 400ms;
		animation: lens-in 620ms cubic-bezier(0.22, 1, 0.36, 1) both;
	}
	.director-lens::before,
	.director-lens::after {
		content: '';
		position: absolute;
		width: 18px;
		height: 18px;
		border-color: var(--accent);
		border-style: solid;
		opacity: 0.9;
	}
	.director-lens::before {
		left: -2px;
		top: -2px;
		border-width: 2px 0 0 2px;
		border-radius: var(--radius-lg) 0 0;
	}
	.director-lens::after {
		right: -2px;
		bottom: -2px;
		border-width: 0 2px 2px 0;
		border-radius: 0 0 var(--radius-lg);
	}
	.director-card {
		position: fixed;
		left: 24px;
		bottom: 88px;
		width: min(370px, calc(100vw - 48px));
		overflow: hidden;
		border: 1px solid color-mix(in srgb, var(--accent) 30%, var(--border-2));
		border-radius: var(--radius-xl);
		background: color-mix(in srgb, var(--surface-card) 92%, transparent);
		box-shadow: var(--shadow-lg);
		backdrop-filter: blur(22px);
		pointer-events: none;
		animation: card-in 520ms cubic-bezier(0.16, 1, 0.3, 1) both;
	}
	.director-card-head {
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 13px 15px 0;
	}
	.director-kicker {
		color: var(--accent);
		font-family: var(--font-mono);
		font-size: 8px;
		letter-spacing: 0.13em;
	}
	.director-count {
		margin-left: auto;
		color: var(--text-2);
		font-family: var(--font-mono);
		font-size: 9px;
	}
	.director-count i {
		color: var(--text-3);
		font-style: normal;
	}
	.director-minimize {
		display: grid;
		place-items: center;
		width: 24px;
		height: 24px;
		border: 0;
		border-radius: 50%;
		color: var(--text-3);
		background: var(--bg-hover);
	}
	.director-card-body {
		padding: 11px 15px 0;
	}
	.director-card-body h2 {
		margin: 0;
		color: var(--text-1);
		font-size: 23px;
		font-weight: 740;
		line-height: 1.25;
		letter-spacing: -0.035em;
	}
	.director-card-body p {
		margin: 9px 0 0;
		color: var(--text-2);
		font-size: 11px;
		line-height: 1.65;
	}
	.director-card-body small {
		display: block;
		margin-top: 7px;
		color: var(--text-3);
		font-size: 9px;
		line-height: 1.55;
	}
	.live-context {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		margin-top: 12px;
	}
	.live-context span,
	.live-context b {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		min-height: 24px;
		padding: 0 8px;
		border: 1px solid var(--border-1);
		border-radius: 999px;
		color: var(--text-2);
		background: color-mix(in srgb, var(--text-1) 3%, transparent);
		font-size: 8px;
		font-weight: 500;
	}
	.live-context b {
		border-color: color-mix(in srgb, var(--accent) 30%, var(--border));
		color: var(--accent);
	}
	.live-context b i {
		width: 5px;
		height: 5px;
		border-radius: 50%;
		background: var(--accent);
		animation: blink 1s ease-in-out infinite;
	}
	.observation-list {
		display: flex;
		gap: 12px;
		margin-top: 10px;
	}
	.observation-list span {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		color: var(--text-3);
		font-size: 8px;
	}
	.observation-list i {
		display: grid;
		place-items: center;
		width: 15px;
		height: 15px;
		border: 1px solid var(--border-2);
		border-radius: 50%;
		font-family: var(--font-mono);
		font-size: 7px;
		font-style: normal;
	}
	.observation-list span.seen {
		color: var(--ok);
	}
	.observation-list span.seen i {
		border-color: color-mix(in srgb, var(--ok) 50%, transparent);
		background: color-mix(in srgb, var(--ok) 12%, transparent);
	}
	.director-card-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 7px;
		padding: 13px 15px 10px;
	}
	.director-card button {
		pointer-events: auto;
	}
	.director-card-actions button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 5px;
		min-height: 31px;
		border-radius: var(--radius-sm);
		font-size: 9px;
		transition:
			transform 140ms,
			background 140ms,
			border-color 140ms;
	}
	.director-card-actions button:active {
		transform: scale(0.97);
	}
	.director-primary {
		padding: 0 12px;
		border: 1px solid color-mix(in srgb, var(--accent) 55%, var(--border));
		color: var(--on-accent);
		background: var(--accent);
		font-weight: 650;
	}
	.director-secondary {
		padding: 0 9px;
		border: 1px solid var(--border-2);
		color: var(--text-2);
		background: var(--bg-hover);
	}
	.director-secondary:hover {
		color: var(--text-1);
		border-color: color-mix(in srgb, var(--accent) 40%, var(--border));
	}
	.director-text {
		padding: 0 6px;
		border: 0;
		color: var(--text-3);
		background: transparent;
	}
	.director-text:hover {
		color: var(--accent);
	}
	.director-card-foot {
		display: flex;
		justify-content: flex-end;
		gap: 12px;
		padding: 0 15px 10px;
	}
	.director-card-foot button {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		padding: 2px 0;
		border: 0;
		color: var(--text-3);
		background: transparent;
		font-size: 8px;
	}
	.director-card-foot button:hover {
		color: var(--text-1);
	}
	.director-card-body[hidden],
	.director-card-actions[hidden],
	.director-card-foot[hidden] {
		display: none;
	}

	.director-player {
		position: fixed;
		left: 50%;
		top: 18px;
		bottom: auto;
		display: flex;
		align-items: center;
		gap: 16px;
		width: min(860px, calc(100vw - 48px));
		padding: 9px 13px;
		border: 1px solid var(--border-2);
		border-radius: 999px;
		background: color-mix(in srgb, var(--surface-card) 90%, transparent);
		box-shadow: var(--shadow-floating);
		backdrop-filter: blur(20px);
		pointer-events: none;
		transform: translateX(-50%);
		animation: player-in 600ms 180ms both;
	}
	.player-buttons {
		display: flex;
		align-items: center;
		gap: 3px;
	}
	.player-buttons button,
	.chapter-track button,
	.player-skip {
		pointer-events: auto;
	}

	.player-buttons button,
	.player-skip {
		display: grid;
		place-items: center;
		width: 29px;
		height: 29px;
		border: 0;
		border-radius: 50%;
		color: var(--text-2);
		background: transparent;
	}
	.player-buttons button:first-child {
		color: var(--on-accent);
		background: var(--accent);
	}
	.player-buttons button:hover:not(:disabled),
	.player-skip:hover {
		color: var(--text-1);
		background: var(--bg-hover);
	}
	.chapter-track {
		display: grid;
		grid-template-columns: repeat(6, 1fr);
		flex: 1;
		gap: 7px;
	}
	.chapter-track button {
		min-width: 0;
		padding: 0;
		border: 0;
		color: var(--text-3);
		background: transparent;
		text-align: left;
	}
	.chapter-label {
		display: block;
		overflow: hidden;
		margin-bottom: 5px;
		font-family: var(--font-mono);
		font-size: 6px;
		letter-spacing: 0.06em;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.chapter-line {
		display: block;
		position: relative;
		height: 2px;
		overflow: hidden;
		border-radius: 2px;
		background: color-mix(in srgb, var(--text-1) 9%, transparent);
	}
	.chapter-line i {
		position: absolute;
		inset: 0;
		background: linear-gradient(90deg, var(--accent), var(--accent-2));
		transform: scaleX(0);
		transform-origin: left;
	}
	.chapter-track button.done .chapter-line i {
		transform: scaleX(1);
	}
	.chapter-track button.active .chapter-label {
		color: var(--accent);
	}
	.chapter-track button.active .chapter-line i.playing {
		animation: chapter-progress 26s linear both;
	}
	.player-time {
		color: var(--text-3);
		font-family: var(--font-mono);
		font-size: 8px;
	}
	.director-mobile-controls {
		display: none;
	}

	@keyframes opening-in {
		from {
			opacity: 0;
		}
		to {
			opacity: 1;
		}
	}
	@keyframes title-in {
		from {
			opacity: 0;
			transform: translateY(28px);
			filter: blur(8px);
		}
		to {
			opacity: 1;
			transform: none;
			filter: blur(0);
		}
	}
	@keyframes copy-in {
		from {
			opacity: 0;
			transform: translateY(12px);
		}
		to {
			opacity: 1;
			transform: none;
		}
	}
	@keyframes card-in {
		from {
			opacity: 0;
			transform: translateY(14px) scale(0.98);
		}
		to {
			opacity: 1;
			transform: none;
		}
	}
	@keyframes player-in {
		from {
			opacity: 0;
			transform: translate(-50%, 10px);
		}
		to {
			opacity: 1;
			transform: translate(-50%, 0);
		}
	}
	@keyframes lens-in {
		from {
			opacity: 0;
			transform: scale(1.04);
		}
		to {
			opacity: 1;
			transform: scale(1);
		}
	}
	@keyframes aurora-a {
		from {
			transform: translate3d(-3%, -2%, 0) scale(1);
		}
		to {
			transform: translate3d(10%, 8%, 0) scale(1.12);
		}
	}
	@keyframes grid-drift {
		to {
			background-position:
				0 640px,
				640px 0;
		}
	}
	@keyframes blink {
		0%,
		100% {
			opacity: 1;
		}
		50% {
			opacity: 0.25;
		}
	}
	@keyframes chapter-progress {
		from {
			transform: scaleX(0);
		}
		to {
			transform: scaleX(1);
		}
	}

	@media (max-width: 900px) {
		.opening-content {
			width: min(600px, 72vw);
			padding-left: 5vw;
		}
		.opening-content h1 {
			font-size: clamp(54px, 9vw, 82px);
		}
		.opening-caption {
			display: none;
		}
		.director-card {
			width: 330px;
		}
		.chapter-label {
			display: none;
		}
	}

	@media (max-width: 768px) {
		.director-opening {
			overflow-y: auto;
		}
		.opening-shade {
			background:
				linear-gradient(
					180deg,
					color-mix(in srgb, var(--bg) 92%, transparent) 0%,
					color-mix(in srgb, var(--bg) 82%, transparent) 48%,
					color-mix(in srgb, var(--bg) 58%, transparent) 100%
				),
				radial-gradient(
					ellipse at 70% 25%,
					color-mix(in srgb, var(--accent-2) 16%, transparent),
					transparent 55%
				);
		}
		.opening-content {
			width: 100%;
			min-height: 100dvh;
			padding: 28px 22px 34px;
		}
		.opening-brand {
			margin-bottom: clamp(54px, 12vh, 110px);
			font-size: 17px;
		}
		.opening-brand b {
			font-size: 6px;
		}
		.opening-kicker {
			font-size: 7px;
			letter-spacing: 0.08em;
		}
		.opening-content h1 {
			font-size: clamp(54px, 16vw, 78px);
		}
		.opening-lede {
			max-width: 420px;
			margin-top: 22px;
			font-size: 13px;
		}
		.opening-actions {
			align-items: stretch;
			flex-direction: column;
			gap: 10px;
			margin-top: 28px;
		}
		.opening-start,
		.opening-direct {
			width: 100%;
		}
		.opening-meta {
			flex-direction: column;
			gap: 8px;
			margin-top: 18px;
		}
		.director-card {
			left: 12px;
			right: 12px;
			top: 64px;
			bottom: auto;
			width: auto;
			border-radius: var(--radius-lg);
		}
		.director-card-head {
			padding: 10px 12px 0;
		}
		.director-card-body {
			padding: 8px 12px 0;
		}
		.director-card-body h2 {
			font-size: 18px;
		}
		.director-card-body p {
			margin-top: 6px;
			font-size: 10px;
		}
		.director-card-body small {
			font-size: 8px;
		}
		.live-context {
			margin-top: 8px;
		}
		.director-card-actions {
			padding: 10px 12px 8px;
		}
		.director-card-foot {
			display: none;
		}
		.director-player {
			display: none;
		}
		.director-mobile-controls {
			position: fixed;
			right: 12px;
			bottom: calc(78px + env(safe-area-inset-bottom));
			display: flex;
			gap: 5px;
			padding: 5px;
			border: 1px solid var(--border-2);
			border-radius: 999px;
			background: color-mix(in srgb, var(--surface-card) 92%, transparent);
			box-shadow: var(--shadow-floating);
			backdrop-filter: blur(18px);
			pointer-events: none;
		}
		.director-mobile-controls button {
			pointer-events: auto;
			display: grid;
			place-items: center;
			width: 30px;
			height: 30px;
			border: 0;
			border-radius: 50%;
			color: var(--text-2);
			background: transparent;
		}
		.director-mobile-controls button:nth-child(2) {
			color: var(--on-accent);
			background: var(--accent);
		}
	}

	@media (max-width: 420px) {
		.opening-brand b {
			display: none;
		}
		.director-card-body small {
			display: none;
		}
		.live-context span:nth-child(2) {
			display: none;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.director-opening,
		.director-opening *,
		.director-layer,
		.director-layer *,
		.director-layer *::before,
		.director-layer *::after {
			animation: none !important;
			transition: none !important;
		}
	}
</style>
