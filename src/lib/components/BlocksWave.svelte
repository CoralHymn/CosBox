<script lang="ts">
	interface Props {
		size?: number;
	}

	let { size = 16 }: Props = $props();
	const instanceId = $props.id();
	const firstId = `${instanceId}-first`;
	const lastId = `${instanceId}-last`;
	let reducedMotion = $state(false);

	$effect(() => {
		if (typeof window.matchMedia !== 'function') {
			return;
		}
		const query = window.matchMedia('(prefers-reduced-motion: reduce)');
		const sync = (): void => {
			reducedMotion = query.matches;
		};
		sync();
		query.addEventListener('change', sync);
		return () => query.removeEventListener('change', sync);
	});
</script>

<svg
	class="blocks-wave"
	width={size}
	height={size}
	viewBox="0 0 24 24"
	fill="currentColor"
	aria-hidden="true"
	focusable="false"
>
	<rect width="7.33" height="7.33" x="1" y="1">
		{#if !reducedMotion}
			<animate
				id={firstId}
				attributeName="x"
				begin={`0;${lastId}.end+0.2s`}
				dur="0.6s"
				values="1;4;1"
			/>
			<animate attributeName="y" begin={`0;${lastId}.end+0.2s`} dur="0.6s" values="1;4;1" />
			<animate
				attributeName="width"
				begin={`0;${lastId}.end+0.2s`}
				dur="0.6s"
				values="7.33;1.33;7.33"
			/>
			<animate
				attributeName="height"
				begin={`0;${lastId}.end+0.2s`}
				dur="0.6s"
				values="7.33;1.33;7.33"
			/>
		{/if}
	</rect>
	<rect width="7.33" height="7.33" x="8.33" y="1">
		{#if !reducedMotion}
			<animate
				attributeName="x"
				begin={`${firstId}.begin+0.1s`}
				dur="0.6s"
				values="8.33;11.33;8.33"
			/>
			<animate attributeName="y" begin={`${firstId}.begin+0.1s`} dur="0.6s" values="1;4;1" />
			<animate
				attributeName="width"
				begin={`${firstId}.begin+0.1s`}
				dur="0.6s"
				values="7.33;1.33;7.33"
			/>
			<animate
				attributeName="height"
				begin={`${firstId}.begin+0.1s`}
				dur="0.6s"
				values="7.33;1.33;7.33"
			/>
		{/if}
	</rect>
	<rect width="7.33" height="7.33" x="1" y="8.33">
		{#if !reducedMotion}
			<animate attributeName="x" begin={`${firstId}.begin+0.1s`} dur="0.6s" values="1;4;1" />
			<animate
				attributeName="y"
				begin={`${firstId}.begin+0.1s`}
				dur="0.6s"
				values="8.33;11.33;8.33"
			/>
			<animate
				attributeName="width"
				begin={`${firstId}.begin+0.1s`}
				dur="0.6s"
				values="7.33;1.33;7.33"
			/>
			<animate
				attributeName="height"
				begin={`${firstId}.begin+0.1s`}
				dur="0.6s"
				values="7.33;1.33;7.33"
			/>
		{/if}
	</rect>
	<rect width="7.33" height="7.33" x="15.66" y="1">
		{#if !reducedMotion}
			<animate
				attributeName="x"
				begin={`${firstId}.begin+0.2s`}
				dur="0.6s"
				values="15.66;18.66;15.66"
			/>
			<animate attributeName="y" begin={`${firstId}.begin+0.2s`} dur="0.6s" values="1;4;1" />
			<animate
				attributeName="width"
				begin={`${firstId}.begin+0.2s`}
				dur="0.6s"
				values="7.33;1.33;7.33"
			/>
			<animate
				attributeName="height"
				begin={`${firstId}.begin+0.2s`}
				dur="0.6s"
				values="7.33;1.33;7.33"
			/>
		{/if}
	</rect>
	<rect width="7.33" height="7.33" x="8.33" y="8.33">
		{#if !reducedMotion}
			<animate
				attributeName="x"
				begin={`${firstId}.begin+0.2s`}
				dur="0.6s"
				values="8.33;11.33;8.33"
			/>
			<animate
				attributeName="y"
				begin={`${firstId}.begin+0.2s`}
				dur="0.6s"
				values="8.33;11.33;8.33"
			/>
			<animate
				attributeName="width"
				begin={`${firstId}.begin+0.2s`}
				dur="0.6s"
				values="7.33;1.33;7.33"
			/>
			<animate
				attributeName="height"
				begin={`${firstId}.begin+0.2s`}
				dur="0.6s"
				values="7.33;1.33;7.33"
			/>
		{/if}
	</rect>
	<rect width="7.33" height="7.33" x="1" y="15.66">
		{#if !reducedMotion}
			<animate attributeName="x" begin={`${firstId}.begin+0.2s`} dur="0.6s" values="1;4;1" />
			<animate
				attributeName="y"
				begin={`${firstId}.begin+0.2s`}
				dur="0.6s"
				values="8.33;11.33;8.33"
			/>
			<animate
				attributeName="width"
				begin={`${firstId}.begin+0.2s`}
				dur="0.6s"
				values="7.33;1.33;7.33"
			/>
			<animate
				attributeName="height"
				begin={`${firstId}.begin+0.2s`}
				dur="0.6s"
				values="7.33;1.33;7.33"
			/>
		{/if}
	</rect>
	<rect width="7.33" height="7.33" x="15.66" y="8.33">
		{#if !reducedMotion}
			<animate
				attributeName="x"
				begin={`${firstId}.begin+0.3s`}
				dur="0.6s"
				values="15.66;18.66;15.66"
			/>
			<animate
				attributeName="y"
				begin={`${firstId}.begin+0.3s`}
				dur="0.6s"
				values="8.33;11.33;8.33"
			/>
			<animate
				attributeName="width"
				begin={`${firstId}.begin+0.3s`}
				dur="0.6s"
				values="7.33;1.33;7.33"
			/>
			<animate
				attributeName="height"
				begin={`${firstId}.begin+0.3s`}
				dur="0.6s"
				values="7.33;1.33;7.33"
			/>
		{/if}
	</rect>
	<rect width="7.33" height="7.33" x="8.33" y="15.66">
		{#if !reducedMotion}
			<animate
				attributeName="x"
				begin={`${firstId}.begin+0.3s`}
				dur="0.6s"
				values="8.33;11.33;8.33"
			/>
			<animate
				attributeName="y"
				begin={`${firstId}.begin+0.3s`}
				dur="0.6s"
				values="8.33;11.33;8.33"
			/>
			<animate
				attributeName="width"
				begin={`${firstId}.begin+0.3s`}
				dur="0.6s"
				values="7.33;1.33;7.33"
			/>
			<animate
				attributeName="height"
				begin={`${firstId}.begin+0.3s`}
				dur="0.6s"
				values="7.33;1.33;7.33"
			/>
		{/if}
	</rect>
	<rect width="7.33" height="7.33" x="15.66" y="15.66">
		{#if !reducedMotion}
			<animate
				id={lastId}
				attributeName="x"
				begin={`${firstId}.begin+0.4s`}
				dur="0.6s"
				values="15.66;18.66;15.66"
			/>
			<animate
				attributeName="y"
				begin={`${firstId}.begin+0.4s`}
				dur="0.6s"
				values="15.66;18.66;15.66"
			/>
			<animate
				attributeName="width"
				begin={`${firstId}.begin+0.4s`}
				dur="0.6s"
				values="7.33;1.33;7.33"
			/>
			<animate
				attributeName="height"
				begin={`${firstId}.begin+0.4s`}
				dur="0.6s"
				values="7.33;1.33;7.33"
			/>
		{/if}
	</rect>
</svg>
