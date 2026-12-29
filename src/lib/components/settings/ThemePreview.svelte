<script lang="ts">
	export interface ThemePreviewPalette {
		surface: {
			background: string;
			foreground: string;
			muted: string;
			mutedForeground: string;
			elevated: string;
		};
		primary: { base: string };
		interactive: { border: string };
		status: { success: string; info: string; error: string; warning: string };
		chat?: { userMessageBackground?: string };
	}

	interface Props {
		theme: { colors: ThemePreviewPalette };
		splitWith?: { colors: ThemePreviewPalette };
		layout?: 'desktop' | 'phone';
	}

	let { theme, splitWith, layout = 'desktop' }: Props = $props();

	const size = $derived.by(() => (layout === 'desktop' ? { w: 240, h: 150 } : { w: 100, h: 180 }));
	const colors = $derived.by(() => {
		const { surface, primary, interactive, status } = theme.colors;
		return {
			background: surface.background,
			foreground: surface.foreground,
			muted: surface.muted,
			mutedForeground: surface.mutedForeground,
			elevated: surface.elevated,
			border: interactive.border,
			primary: primary.base,
			success: status.success,
			info: status.info,
			user: theme.colors.chat?.userMessageBackground ?? surface.elevated
		};
	});
</script>

<svg viewBox={`0 0 ${size.w} ${size.h}`} aria-hidden="true" class="theme-preview">
	{#if layout === 'desktop'}
		<rect width="240" height="150" fill={colors.background} />
		<rect width="64" height="150" fill={colors.muted} />
		<rect x="64" width="176" height="14" fill={colors.elevated} />
		<rect x="184" y="14" width="56" height="136" fill={colors.muted} />
		<rect x="8" y="10" width="26" height="3" rx="1.5" fill={colors.mutedForeground} />
		{#each [24, 34, 44, 62, 72, 82] as y, index (y)}
			<rect
				x="8"
				{y}
				width={index === 1 ? 40 : 32}
				height="3"
				rx="1.5"
				fill={index === 1 ? colors.primary : colors.mutedForeground}
			/>
		{/each}
		<rect x="72" y="22" width="48" height="3" rx="1.5" fill={colors.foreground} />
		<rect x="72" y="30" width="76" height="2" rx="1" fill={colors.border} />
		<rect x="72" y="42" width="70" height="18" rx="4" fill={colors.elevated} />
		<rect x="78" y="48" width="42" height="2" rx="1" fill={colors.mutedForeground} />
		<rect x="78" y="53" width="54" height="2" rx="1" fill={colors.mutedForeground} />
		<rect x="126" y="66" width="46" height="16" rx="4" fill={colors.user} />
		<rect x="134" y="72" width="30" height="2" rx="1" fill={colors.primary} />
		<rect x="190" y="22" width="30" height="3" rx="1.5" fill={colors.foreground} />
		<rect x="190" y="32" width="42" height="2" rx="1" fill={colors.border} />
		<rect x="190" y="38" width="30" height="2" rx="1" fill={colors.success} />
		{#each [50, 60, 70, 80, 90] as y (y)}
			<rect x="190" {y} width="34" height="2" rx="1" fill={colors.mutedForeground} />
		{/each}
		<rect x="72" y="112" width="104" height="24" rx="6" fill={colors.elevated} />
		<rect x="80" y="120" width="58" height="2" rx="1" fill={colors.mutedForeground} />
		<circle cx="166" cy="124" r="5" fill={colors.primary} />
	{:else}
		<rect width="100" height="180" fill={colors.background} />
		<rect width="100" height="18" fill={colors.elevated} />
		<rect x="8" y="7" width="28" height="3" rx="1.5" fill={colors.foreground} />
		<rect x="8" y="28" width="84" height="34" rx="7" fill={colors.muted} />
		<rect x="16" y="36" width="42" height="3" rx="1.5" fill={colors.foreground} />
		<rect x="16" y="44" width="60" height="2" rx="1" fill={colors.mutedForeground} />
		<rect x="16" y="50" width="48" height="2" rx="1" fill={colors.mutedForeground} />
		<rect x="20" y="72" width="60" height="24" rx="7" fill={colors.elevated} />
		<rect x="28" y="80" width="38" height="2" rx="1" fill={colors.mutedForeground} />
		<rect x="28" y="86" width="44" height="2" rx="1" fill={colors.mutedForeground} />
		<rect x="36" y="104" width="56" height="22" rx="7" fill={colors.user} />
		<rect x="44" y="112" width="34" height="2" rx="1" fill={colors.primary} />
		<rect x="8" y="140" width="84" height="26" rx="8" fill={colors.elevated} />
		<rect x="16" y="150" width="48" height="2" rx="1" fill={colors.mutedForeground} />
		<circle cx="84" cy="153" r="5" fill={colors.primary} />
	{/if}
	{#if splitWith}
		<g style="clip-path: polygon(0 0, 62% 0, 38% 100%, 0 100%)">
			{@render preview(splitWith)}
		</g>
	{/if}
</svg>

{#snippet preview(item: { colors: ThemePreviewPalette })}
	<rect width={size.w} height={size.h} fill={item.colors.surface.background} />
	<rect width={layout === 'desktop' ? 64 : 100} height={size.h} fill={item.colors.surface.muted} />
	<rect
		x={layout === 'desktop' ? 64 : 0}
		width={layout === 'desktop' ? 176 : 100}
		height="14"
		fill={item.colors.surface.elevated}
	/>
	<rect x="8" y="24" width="40" height="3" rx="1.5" fill={item.colors.surface.foreground} />
	<rect x="8" y="34" width="56" height="2" rx="1" fill={item.colors.interactive.border} />
	<rect x="8" y="44" width="48" height="14" rx="4" fill={item.colors.surface.elevated} />
	<rect x="14" y="50" width="30" height="2" rx="1" fill={item.colors.primary.base} />
{/snippet}

<style>
	.theme-preview {
		display: block;
		width: 100%;
		height: auto;
	}
</style>
