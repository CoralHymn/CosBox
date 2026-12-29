import { checkMobileUpdate, downloadMobileUpdate } from './mobile-updater';
import {
	APP_VERSION,
	checkForUpdate,
	downloadUpdate,
	installUpdate,
	isAndroidTauri,
	isDesktopTauri,
	type InstallProgress,
	type UpdateInfo
} from './updater';

export type UpdatePlatform = 'desktop' | 'android' | 'web';
export type UpdatePhase =
	| 'idle'
	| 'checking'
	| 'available'
	| 'downloading'
	| 'ready'
	| 'installing'
	| 'installer_opened'
	| 'permission_required'
	| 'up_to_date'
	| 'unsupported'
	| 'reloading'
	| 'error';

export interface MobileDownloadStatus {
	status: 'installer_opened' | 'permission_required';
}

export interface UpdateControllerDependencies {
	getPlatform: () => UpdatePlatform;
	check: () => Promise<UpdateInfo | null>;
	download: (
		platform: UpdatePlatform,
		onProgress: (progress: InstallProgress) => void
	) => Promise<MobileDownloadStatus | UpdateInfo | void>;
	install: () => Promise<void>;
	reload: () => void;
}

export class UpdateController {
	phase = $state<UpdatePhase>('idle');
	platform = $state<UpdatePlatform>('web');
	info = $state<UpdateInfo | null>(null);
	progress = $state<InstallProgress>({ downloaded: 0, total: null });
	error = $state('');
	dialogOpen = $state(false);
	private retryAction = $state<'check' | 'download' | 'install'>('check');
	private dependencies: UpdateControllerDependencies;

	constructor(dependencies?: Partial<UpdateControllerDependencies>) {
		this.dependencies = {
			getPlatform: () => (isDesktopTauri() ? 'desktop' : isAndroidTauri() ? 'android' : 'web'),
			check: async () => (isAndroidTauri() ? checkMobileUpdate() : checkForUpdate()),
			download: async (platform, onProgress) => {
				if (platform === 'android') return downloadMobileUpdate(onProgress);
				if (platform === 'desktop') return downloadUpdate(onProgress);
				throw new Error('Web 版无需下载更新包');
			},
			install: installUpdate,
			reload: () => window.location.reload(),
			...dependencies
		};
	}

	get currentVersion(): string {
		return APP_VERSION;
	}

	get busy(): boolean {
		return this.phase === 'checking' || this.phase === 'downloading' || this.phase === 'installing';
	}

	get percent(): number | null {
		if (this.progress.total === null || this.progress.total <= 0) return null;
		return Math.min(
			100,
			Math.max(0, Math.round((this.progress.downloaded / this.progress.total) * 100))
		);
	}

	open(): void {
		if (this.phase === 'installing' || this.phase === 'reloading') return;
		this.dialogOpen = true;
	}

	dismiss(): void {
		if (this.phase === 'installing' || this.phase === 'reloading') return;
		this.dialogOpen = false;
	}

	async check(openWhenAvailable = false): Promise<void> {
		if (this.busy) return;
		this.platform = this.dependencies.getPlatform();
		if (this.platform === 'web') {
			this.info = null;
			this.error = '';
			this.phase = 'unsupported';
			if (openWhenAvailable) this.dialogOpen = true;
			return;
		}
		this.phase = 'checking';
		this.error = '';
		this.progress = { downloaded: 0, total: null };
		this.retryAction = 'check';
		try {
			const info = await this.dependencies.check();
			this.info = info;
			this.phase = info === null ? 'up_to_date' : 'available';
			if (info !== null && openWhenAvailable) this.dialogOpen = true;
		} catch (cause) {
			this.phase = 'error';
			this.error = cause instanceof Error ? cause.message : '检查更新失败';
		}
	}

	async download(): Promise<void> {
		if (
			this.phase !== 'available' &&
			this.phase !== 'error' &&
			this.phase !== 'permission_required'
		) {
			return;
		}
		if (this.phase === 'error' && this.retryAction !== 'download') return;
		this.phase = 'downloading';
		this.error = '';
		this.progress = { downloaded: 0, total: null };
		this.retryAction = 'download';
		try {
			const result = await this.dependencies.download(this.platform, (progress) => {
				this.progress = progress;
			});
			if (this.platform === 'android') {
				const status = result as MobileDownloadStatus;
				this.phase = status.status;
			} else {
				if (result !== undefined && 'version' in result) this.info = result;
				this.phase = 'ready';
			}
		} catch (cause) {
			this.phase = 'error';
			this.error = cause instanceof Error ? cause.message : '更新包下载失败';
		}
	}

	async install(): Promise<void> {
		if (this.phase !== 'ready' && !(this.phase === 'error' && this.retryAction === 'install'))
			return;
		this.phase = 'installing';
		this.error = '';
		this.retryAction = 'install';
		try {
			await this.dependencies.install();
		} catch (cause) {
			this.phase = 'error';
			this.error = cause instanceof Error ? cause.message : '更新安装失败';
		}
	}

	async reload(): Promise<void> {
		if (this.phase !== 'unsupported') return;
		this.phase = 'reloading';
		this.dependencies.reload();
	}

	async retry(): Promise<void> {
		if (this.retryAction === 'download') await this.download();
		else if (this.retryAction === 'install') await this.install();
		else await this.check();
	}
}

export const updateController = new UpdateController();
