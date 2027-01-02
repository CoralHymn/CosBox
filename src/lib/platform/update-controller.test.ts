import { describe, expect, it, vi } from 'vitest';
import { UpdateController, type UpdateControllerDependencies } from './update-controller.svelte';

function harness(overrides: Partial<UpdateControllerDependencies> = {}) {
	const dependencies: UpdateControllerDependencies = {
		getPlatform: () => 'desktop',
		check: vi.fn(async () => ({ version: '0.2.0', notes: '## New\n- 新功能' })),
		download: vi.fn(async (_platform, onProgress) => {
			onProgress({ downloaded: 25, total: 100 });
			onProgress({ downloaded: 100, total: 100 });
		}),
		install: vi.fn(async () => undefined),
		reload: vi.fn(),
		...overrides
	};
	return { controller: new UpdateController(dependencies), dependencies };
}

describe('UpdateController', () => {
	it('桌面端完成检查、下载、就绪与重启，并忽略重复安装', async () => {
		const { controller, dependencies } = harness();
		await controller.check(true);
		expect(controller.phase).toBe('available');
		expect(controller.dialogOpen).toBe(true);
		await controller.download();
		expect(controller.percent).toBe(100);
		expect(controller.phase).toBe('ready');
		await Promise.all([controller.install(), controller.install()]);
		expect(dependencies.install).toHaveBeenCalledTimes(1);
	});

	it('下载中可以稍后关闭，进度与就绪状态保留', async () => {
		let finish: (() => void) | undefined;
		const { controller } = harness({
			download: vi.fn(async (_platform, onProgress) => {
				onProgress({ downloaded: 40, total: 100 });
				await new Promise<void>((resolve) => (finish = resolve));
			})
		});
		await controller.check();
		const downloading = controller.download();
		controller.dismiss();
		expect(controller.dialogOpen).toBe(false);
		expect(controller.percent).toBe(40);
		finish?.();
		await downloading;
		expect(controller.phase).toBe('ready');
		expect(controller.info?.version).toBe('0.2.0');
	});

	it('下载失败保留更新信息并允许重试', async () => {
		const download = vi
			.fn<UpdateControllerDependencies['download']>()
			.mockRejectedValueOnce(new Error('网络中断'))
			.mockResolvedValueOnce(undefined);
		const { controller } = harness({ download });
		await controller.check();
		await controller.download();
		expect(controller.phase).toBe('error');
		expect(controller.error).toBe('网络中断');
		expect(controller.info?.version).toBe('0.2.0');
		await controller.retry();
		expect(controller.phase).toBe('ready');
		expect(download).toHaveBeenCalledTimes(2);
	});

	it('安装失败后重试安装而不是重新下载', async () => {
		const install = vi
			.fn()
			.mockRejectedValueOnce(new Error('安装被拒绝'))
			.mockResolvedValueOnce(undefined);
		const download = vi.fn(async () => undefined);
		const { controller } = harness({ install, download });
		await controller.check();
		await controller.download();
		await controller.install();
		expect(controller.phase).toBe('error');
		await controller.retry();
		expect(controller.phase).toBe('installing');
		expect(install).toHaveBeenCalledTimes(2);
		expect(download).toHaveBeenCalledTimes(1);
	});

	it('Android 区分安装器已打开与需要权限', async () => {
		const permission = harness({
			getPlatform: () => 'android',
			download: vi.fn(async () => ({ status: 'permission_required' as const }))
		});
		await permission.controller.check();
		await permission.controller.download();
		expect(permission.controller.phase).toBe('permission_required');
		await permission.controller.download();
		expect(permission.dependencies.download).toHaveBeenCalledTimes(2);
		expect(permission.controller.phase).toBe('permission_required');

		const opened = harness({
			getPlatform: () => 'android',
			download: vi.fn(async () => ({ status: 'installer_opened' as const }))
		});
		await opened.controller.check();
		await opened.controller.download();
		expect(opened.controller.phase).toBe('installer_opened');
	});

	it('Web 明确进入不支持自动下载状态并可刷新', async () => {
		const { controller, dependencies } = harness({ getPlatform: () => 'web' });
		await controller.check(true);
		expect(controller.phase).toBe('unsupported');
		expect(controller.dialogOpen).toBe(true);
		expect(dependencies.check).not.toHaveBeenCalled();
		await controller.reload();
		expect(controller.phase).toBe('reloading');
		expect(dependencies.reload).toHaveBeenCalledTimes(1);
	});

	it('已是最新版本不打开弹窗', async () => {
		const { controller } = harness({ check: vi.fn(async () => null) });
		await controller.check(true);
		expect(controller.phase).toBe('up_to_date');
		expect(controller.dialogOpen).toBe(false);
	});

	it('检查失败保留错误并可重试检查', async () => {
		const check = vi
			.fn<UpdateControllerDependencies['check']>()
			.mockRejectedValueOnce(new Error('无法连接更新服务器'))
			.mockResolvedValueOnce({ version: '0.2.0', notes: '' });
		const { controller } = harness({ check });
		await controller.check(true);
		expect(controller.phase).toBe('error');
		expect(controller.error).toBe('无法连接更新服务器');
		expect(controller.dialogOpen).toBe(false);
		controller.open();
		expect(controller.dialogOpen).toBe(true);
		await controller.retry();
		expect(controller.phase).toBe('available');
		expect(check).toHaveBeenCalledTimes(2);
	});

	it('安装与刷新期间锁定弹窗关闭', async () => {
		let finishInstall: (() => void) | undefined;
		const { controller } = harness({
			install: vi.fn(
				async () =>
					new Promise<void>((resolve) => {
						finishInstall = resolve;
					})
			)
		});
		await controller.check(true);
		await controller.download();
		const installing = controller.install();
		expect(controller.phase).toBe('installing');
		controller.dismiss();
		expect(controller.dialogOpen).toBe(true);
		finishInstall?.();
		await installing;
	});
});
