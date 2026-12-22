<script lang="ts">
	import { ExternalLink, RefreshCw } from '@lucide/svelte';
	import { getCreditGroups } from '../../../legal/credits';
	import {
		APP_VERSION,
		checkForUpdate,
		downloadAndInstall,
		isAndroidTauri,
		isDesktopTauri,
		type UpdateInfo
	} from '../../../platform/updater';
	import { checkMobileUpdate, downloadMobileUpdate } from '../../../platform/mobile-updater';
	import { pushOverlay, type OverlayHandle } from '../../../utils/overlay-stack';
	import SettingsPageLayout from '../SettingsPageLayout.svelte';
	import SettingsCard from '../SettingsCard.svelte';

	let updateBusy = $state(false);
	let updateStatus = $state('');
	let updateInfo = $state<UpdateInfo | null>(null);
	let installProgress = $state('');
	let showCredits = $state(false);
	let overlay: OverlayHandle | null = null;

	$effect(() => {
		if (!showCredits) {
			return;
		}
		const handle = pushOverlay();
		overlay = handle;
		const onKeydown = (event: KeyboardEvent): void => {
			if (event.key === 'Escape' && handle.isTop()) {
				event.preventDefault();
				showCredits = false;
			}
		};
		window.addEventListener('keydown', onKeydown);
		return () => {
			window.removeEventListener('keydown', onKeydown);
			handle.dispose();
			if (overlay === handle) {
				overlay = null;
			}
		};
	});

	async function checkUpdates(): Promise<void> {
		updateBusy = true;
		updateStatus = '';
		updateInfo = null;
		installProgress = '';
		try {
			const info = isAndroidTauri() ? await checkMobileUpdate() : await checkForUpdate();
			if (info === null) {
				updateStatus = '已是最新版本';
			} else {
				updateInfo = info;
				updateStatus = `发现新版本 v${info.version}`;
			}
		} catch (err) {
			updateStatus = `检查更新失败：${err instanceof Error ? err.message : '未知错误'}`;
		} finally {
			updateBusy = false;
		}
	}

	async function installUpdateNow(): Promise<void> {
		updateBusy = true;
		installProgress = isAndroidTauri() ? '正在下载更新包…' : '正在下载并安装…';
		updateStatus = '';
		const onProgress = (progress: { downloaded: number; total: number | null }): void => {
			if (progress.total !== null && progress.total > 0) {
				const percent = Math.min(100, Math.round((progress.downloaded / progress.total) * 100));
				installProgress = `${isAndroidTauri() ? '正在下载更新包' : '正在下载并安装'}… ${percent}%`;
			}
		};
		try {
			if (isAndroidTauri()) {
				const result = await downloadMobileUpdate(onProgress);
				installProgress = '';
				updateStatus =
					result.status === 'permission_required'
						? '请允许安装未知应用后再次点击更新'
						: '已打开安装程序';
			} else {
				await downloadAndInstall(onProgress);
			}
		} catch (err) {
			installProgress = '';
			updateStatus = `更新失败：${err instanceof Error ? err.message : '未知错误'}`;
		} finally {
			updateBusy = false;
		}
	}
</script>

<SettingsPageLayout title="关于">
	<div class="about-cards">
		<SettingsCard id="about.version">
			<div class="about-brand">
				<img class="about-brand-mark" src="/cosbox-mark.svg" alt="CosBox" />
				<div>
					<div class="about-brand-name">CosBox</div>
					<div class="about-brand-version">
						v{APP_VERSION} · {isDesktopTauri() ? 'Desktop' : isAndroidTauri() ? 'Android' : 'Web'}
					</div>
				</div>
			</div>
			{#if isDesktopTauri() || isAndroidTauri()}
				<div class="about-actions">
					<button class="btn" onclick={() => void checkUpdates()} disabled={updateBusy}>
						<RefreshCw size={13} class={updateBusy && updateInfo === null ? 'spin' : ''} />
						{updateBusy && updateInfo === null ? '检查中…' : '检查更新'}
					</button>
					{#if updateInfo !== null}
						<button
							class="btn btn-primary"
							onclick={() => void installUpdateNow()}
							disabled={updateBusy}
						>
							{installProgress !== ''
								? installProgress
								: isAndroidTauri()
									? '更新'
									: `立即更新到 v${updateInfo.version}`}
						</button>
					{/if}
				</div>
				{#if updateStatus !== ''}
					<p class="about-status" role="status">{updateStatus}</p>
				{/if}
				{#if updateInfo !== null && updateInfo.notes !== ''}
					<p class="about-status">更新说明：{updateInfo.notes}</p>
				{/if}
			{/if}
		</SettingsCard>

		<SettingsCard id="about.license">
			<div class="about-license-head">
				<div>
					<h2 class="about-license-title">开源协议</h2>
					<p class="about-license-description">Apache-2.0 协议与第三方声明</p>
				</div>
				<button class="btn" onclick={() => (showCredits = true)}>
					<ExternalLink size={13} />
					查看声明
				</button>
			</div>
		</SettingsCard>
	</div>
</SettingsPageLayout>

{#if showCredits}
	<div
		class="prompt-backdrop"
		role="presentation"
		onclick={(event) => {
			if (event.target === event.currentTarget) {
				showCredits = false;
			}
		}}
	>
		<div
			class="prompt-modal credits-modal"
			role="dialog"
			aria-modal="true"
			aria-label="开源协议声明"
		>
			<div class="prompt-modal-head">
				<span class="prompt-modal-title credits-title">开源协议声明</span>
				<button class="btn btn-small" onclick={() => (showCredits = false)}>关闭</button>
			</div>
			<div class="prompt-modal-body">
				{#each getCreditGroups() as group (group.label)}
					{#if group.items.length > 0}
						<h4 class="credit-group-title">{group.label}</h4>
						<div class="credit-list">
							{#each group.items as item (item.name)}
								<div class="credit-row">
									<a class="credit-name" href={item.url} target="_blank" rel="external noreferrer"
										>{item.name}</a
									>
									<span class="license-badge">{item.license}</span>
									<span class="muted credit-usage">{item.usage}</span>
								</div>
							{/each}
						</div>
					{/if}
				{/each}
			</div>
		</div>
	</div>
{/if}

<style>
	.about-brand {
		display: flex;
		align-items: center;
		gap: 14px;
	}

	.about-brand-mark {
		width: 46px;
		height: 46px;
		flex: none;
		object-fit: contain;
		border-radius: 12px;
	}

	.about-brand-name {
		font-size: 16px;
		font-weight: 650;
	}

	.about-brand-version {
		margin-top: 2px;
		color: var(--text-3);
		font: 12px var(--font-mono);
	}

	.about-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		margin-top: 18px;
	}

	.about-status {
		margin: 10px 0 0;
		color: var(--text-3);
		font-size: 12.5px;
		line-height: 1.5;
	}

	.about-license-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 16px;
	}

	.about-license-title {
		margin: 0;
		font-size: 14px;
		font-weight: 600;
	}

	.about-license-description {
		margin: 4px 0 0;
		color: var(--text-3);
		font-size: 12.5px;
	}

	.about-cards > :global(.settings-card + .settings-card) {
		margin-top: 12px;
	}

	.credits-modal {
		width: min(720px, 94vw);
		border-color: var(--border-2);
		background: var(--surface-popover);
		color: var(--text-1);
	}

	.credits-title {
		color: var(--text-1);
		font-size: 14px;
		font-weight: 650;
	}

	.credit-group-title {
		margin: 14px 0 6px;
		color: var(--text-2);
		font-size: 13px;
		font-weight: 650;
	}

	.credit-list {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	.credit-row {
		display: flex;
		align-items: baseline;
		gap: 8px;
		flex-wrap: wrap;
		padding: 4px 0;
		border-bottom: 1px solid var(--border-1);
	}

	.credit-row:last-child {
		border-bottom: none;
	}

	.credit-name {
		color: var(--accent);
		font-weight: 600;
		text-decoration: none;
	}

	.credit-name:hover {
		color: var(--text-1);
		text-decoration: underline;
	}

	.license-badge {
		padding: 1px 8px;
		border: 1px solid color-mix(in srgb, var(--accent) 40%, transparent);
		border-radius: 999px;
		background: color-mix(in srgb, var(--accent) 15%, transparent);
		color: var(--accent);
		font-size: 11px;
		white-space: nowrap;
	}

	.credit-usage {
		flex: 1;
		min-width: 180px;
		color: var(--text-3);
		font-size: 12px;
	}

	:global(.spin) {
		animation: spin 0.9s linear infinite;
	}

	@keyframes spin {
		to {
			transform: rotate(360deg);
		}
	}
</style>
