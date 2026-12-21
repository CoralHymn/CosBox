import { describe, expect, it } from 'vitest';
import { isNewerVersion } from './mobile-updater';

describe('mobile update version comparison', () => {
	it('识别更新的 x.y.z 版本', () => {
		expect(isNewerVersion('0.0.6', '0.0.5')).toBe(true);
		expect(isNewerVersion('0.1.0', '0.0.9')).toBe(true);
		expect(isNewerVersion('1.0.0', '0.9.9')).toBe(true);
	});

	it('相同或更旧版本不提示更新', () => {
		expect(isNewerVersion('0.0.5', '0.0.5')).toBe(false);
		expect(isNewerVersion('0.0.4', '0.0.5')).toBe(false);
	});

	it('兼容带 v 前缀的版本并拒绝非法版本', () => {
		expect(isNewerVersion('v0.0.6', 'v0.0.5')).toBe(true);
		expect(isNewerVersion('0.0.6-beta.1', '0.0.5')).toBe(false);
		expect(isNewerVersion('not-a-version', '0.0.5')).toBe(false);
	});
});
