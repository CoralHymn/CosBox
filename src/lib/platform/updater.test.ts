import { describe, expect, it } from 'vitest';
import {
	buildCnbManifestUrl,
	extractCnbReleaseTag,
	isMainlandCountry
} from './updater';

describe('updater release routing', () => {
	it('只把 CN 识别为中国大陆', () => {
		expect(isMainlandCountry('CN')).toBe(true);
		expect(isMainlandCountry('cn')).toBe(true);
		expect(isMainlandCountry(' HK ')).toBe(false);
		expect(isMainlandCountry('US')).toBe(false);
		expect(isMainlandCountry(undefined)).toBe(false);
	});

	it('从 CNB 最新 Release 跳转地址提取 tag', () => {
		expect(
			extractCnbReleaseTag('https://cnb.cool/dynia/CosBox/-/releases/tag/v0.0.6')
		).toBe('v0.0.6');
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
