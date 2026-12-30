import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	buildCnbManifestUrl,
	extractCnbReleaseTag,
	isDesktopTauri,
	isMainlandCountry
} from './updater';

afterEach(() => vi.unstubAllGlobals());

function stubRuntime(tauri: boolean, userAgent: string): void {
	vi.stubGlobal('window', tauri ? { __TAURI_INTERNALS__: {} } : {});
	vi.stubGlobal('navigator', { userAgent });
}

describe('desktop runtime detection', () => {
	it('rejects browser Web even with a desktop user agent', () => {
		stubRuntime(false, 'Mozilla/5.0 Windows NT 10.0');
		expect(isDesktopTauri()).toBe(false);
	});

	it('accepts a Tauri desktop webview', () => {
		stubRuntime(true, 'Mozilla/5.0 Windows NT 10.0');
		expect(isDesktopTauri()).toBe(true);
	});

	it.each(['Android', 'iPhone', 'iPad', 'iPod'])('rejects Tauri %s webviews', (platform) => {
		stubRuntime(true, `Mozilla/5.0 ${platform}`);
		expect(isDesktopTauri()).toBe(false);
	});
});

describe('updater release routing', () => {
	it('只把 CN 识别为中国大陆', () => {
		expect(isMainlandCountry('CN')).toBe(true);
		expect(isMainlandCountry('cn')).toBe(true);
		expect(isMainlandCountry(' HK ')).toBe(false);
		expect(isMainlandCountry('US')).toBe(false);
		expect(isMainlandCountry(undefined)).toBe(false);
	});

	it('从 CNB 最新 Release 跳转地址提取 tag', () => {
		expect(extractCnbReleaseTag('https://cnb.cool/dynia/CosBox/-/releases/tag/v0.0.6')).toBe(
			'v0.0.6'
		);
		expect(
			extractCnbReleaseTag('https://cnb.cool/dynia/CosBox/-/releases/tag/v0.0.6?from=latest')
		).toBe('v0.0.6');
	});

	it('无法识别 CNB tag 时返回 null', () => {
		expect(extractCnbReleaseTag('https://cnb.cool/dynia/CosBox/-/releases/latest')).toBeNull();
		expect(extractCnbReleaseTag('not a url')).toBeNull();
	});

	it('生成 CNB Release 清单地址', () => {
		expect(buildCnbManifestUrl('v0.0.6')).toBe(
			'https://cnb.cool/dynia/CosBox/-/releases/download/v0.0.6/latest.json'
		);
	});
});
