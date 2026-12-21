#!/usr/bin/env node
/**
 * 生成 Android 更新清单，作为 Release 附件 latest-mobile.json 上传。
 *
 * 用法：
 *   node scripts/make-mobile-update-manifest.mjs \
 *     --version 0.0.6 \
 *     --notes "修复了若干问题" \
 *     --file dist/CosBox_0.0.6_arm64.apk \
 *     --base-url https://github.com/CoralHymn/CosBox/releases/download/v0.0.6
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { basename } from 'node:path';

const args = process.argv.slice(2);
function arg(name) {
	const index = args.indexOf(`--${name}`);
	return index >= 0 ? args[index + 1] : undefined;
}

const version = arg('version');
const notes = arg('notes') ?? '';
const file = arg('file');

if (!version || !file) {
	console.error(
		'用法：node scripts/make-mobile-update-manifest.mjs --version <semver> --file <apk> [--notes <text>] [--base-url <url>]'
	);
	process.exit(1);
}

const normalizedVersion = version.replace(/^v/, '');
if (!/^\d+\.\d+\.\d+/.test(normalizedVersion)) {
	console.error(`版本号必须是 SemVer（如 0.0.6）：${version}`);
	process.exit(1);
}
if (!existsSync(file)) {
	console.error(`找不到 Android 安装包：${file}`);
	process.exit(1);
}

const tag = `v${normalizedVersion}`;
const baseUrl =
	arg('base-url') ?? `https://github.com/CoralHymn/CosBox/releases/download/${tag}`;
const sha256 = createHash('sha256').update(readFileSync(file)).digest('hex');
const manifest = {
	version: normalizedVersion,
	...(notes !== '' ? { notes } : {}),
	pub_date: new Date().toISOString(),
	platforms: {
		'android-arm64': {
			url: `${baseUrl.replace(/\/+$/, '')}/${basename(file)}`,
			sha256
		}
	}
};

process.stdout.write(`${JSON.stringify(manifest, null, 2)}\n`);
