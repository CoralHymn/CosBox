<script lang="ts">
	import { onDestroy } from 'svelte';
	import Icon from './Icon.svelte';
	import { parseInlineMarkdown, parseMarkdown, type MarkdownInline } from './markdown';

	interface Props {
		text: string;
	}

	let { text }: Props = $props();
	let copied = $state(false);
	let copyTimer: ReturnType<typeof setTimeout> | null = null;
	const blocks = $derived(parseMarkdown(text));

	onDestroy(() => {
		if (copyTimer !== null) clearTimeout(copyTimer);
	});

	async function copyCode(code: string): Promise<void> {
		try {
			await navigator.clipboard.writeText(code);
			copied = true;
			if (copyTimer !== null) clearTimeout(copyTimer);
			copyTimer = setTimeout(() => {
				copied = false;
			}, 1500);
		} catch {
			copied = false;
		}
	}
</script>

{#snippet inline(tokens: MarkdownInline[])}
	{#each tokens as token, index (index)}
		{#if token.kind === 'text'}
			{token.text}
		{:else if token.kind === 'code'}
			<code class="inline-code">{token.text}</code>
		{:else if token.kind === 'strong'}
			<strong>{@render inline(token.children)}</strong>
		{:else if token.kind === 'emphasis'}
			<em>{@render inline(token.children)}</em>
		{:else if token.kind === 'link'}
			<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
			<a href={token.href} target="_blank" rel="noreferrer noopener"
				>{@render inline(token.children)}</a
			>
		{/if}
	{/each}
{/snippet}

<div class="markdown-content">
	{#each blocks as block, index (index)}
		{#if block.kind === 'paragraph'}
			<p>{@render inline(parseInlineMarkdown(block.text))}</p>
		{:else if block.kind === 'heading'}
			<svelte:element this={`h${block.level}`}
				>{@render inline(parseInlineMarkdown(block.text))}</svelte:element
			>
		{:else if block.kind === 'list'}
			{#if block.ordered}
				<ol>
					{#each block.items as item, index (index)}
						<li>{@render inline(parseInlineMarkdown(item))}</li>
					{/each}
				</ol>
			{:else}
				<ul>
					{#each block.items as item, index (index)}
						<li>{@render inline(parseInlineMarkdown(item))}</li>
					{/each}
				</ul>
			{/if}
		{:else if block.kind === 'code'}
			<div class="markdown-code">
				<div class="markdown-code-head">
					<span>{block.language || '代码'}</span>
					<button type="button" onclick={() => copyCode(block.code)}>
						<Icon name="copy" size={13} />
						{copied ? '已复制' : '复制'}
					</button>
				</div>
				<pre><code>{block.code}</code></pre>
			</div>
		{:else if block.kind === 'quote'}
			<blockquote>{@render inline(parseInlineMarkdown(block.text))}</blockquote>
		{:else if block.kind === 'rule'}
			<hr />
		{/if}
	{/each}
</div>

<style>
	.markdown-content {
		white-space: normal;
	}

	.markdown-content > * + * {
		margin-top: 10px;
	}

	.markdown-content p {
		margin: 0;
		white-space: pre-wrap;
	}

	.markdown-content h1,
	.markdown-content h2,
	.markdown-content h3,
	.markdown-content h4,
	.markdown-content h5,
	.markdown-content h6 {
		margin: 16px 0 6px;
		font-size: 1.08em;
		line-height: 1.45;
	}

	.markdown-content > :is(h1, h2, h3, h4, h5, h6):first-child {
		margin-top: 0;
	}

	.markdown-content ul,
	.markdown-content ol {
		margin: 0;
		padding-left: 22px;
	}

	.markdown-content li + li {
		margin-top: 4px;
	}

	.markdown-content a {
		color: var(--markdown-link, var(--accent));
		text-decoration: underline;
		text-underline-offset: 2px;
	}

	.inline-code {
		padding: 2px 5px;
		border-radius: 5px;
		background: var(--bg-2);
		color: var(--accent);
		font-family: var(--font-mono);
		font-size: 0.88em;
	}

	.markdown-code {
		overflow: hidden;
		border: 1px solid var(--border-1);
		border-radius: var(--radius-sm);
		background: var(--bg-0);
	}

	.markdown-code-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		padding: 6px 9px;
		border-bottom: 1px solid var(--border-1);
		background: var(--bg-2);
		color: var(--text-3);
		font-family: var(--font-mono);
		font-size: 10.5px;
	}

	.markdown-code-head button {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		padding: 2px 4px;
		border: 0;
		background: transparent;
		color: var(--text-3);
		font-family: var(--font-ui);
		font-size: 10.5px;
	}

	.markdown-code pre {
		margin: 0;
		padding: 11px 13px;
		overflow-x: auto;
		color: var(--text-1);
		font-family: var(--font-mono);
		font-size: 11.5px;
		line-height: 1.65;
		tab-size: 2;
	}

	.markdown-code code {
		white-space: pre;
	}

	.markdown-content blockquote {
		margin: 0;
		padding-left: 12px;
		border-left: 2px solid var(--border-2);
		color: var(--text-2);
		white-space: pre-wrap;
	}

	.markdown-content hr {
		margin: 14px 0;
		border: 0;
		border-top: 1px solid var(--border-1);
	}
</style>
