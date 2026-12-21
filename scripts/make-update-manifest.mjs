#!/usr/bin/env node
/**
 * 生成 Tauri updater 更新清单，作为 Release 附件 latest.json 上传。
 *
 * 用法：
 *   node scripts/make-update-manifest.mjs \
 *     --version 0.0.6 \
 *     --notes "修复了若干问题" \
 *     --file dist/CosBox_0.0.6_x64-setup.exe \
 *     --base-url https://github.com/CoralHymn/CosBox/releases/download/v0.0.6
 *
 * 说明：
 *   - 依赖构建时自动生成的 <file>.sig 签名文件（构建前设置
 *     TAURI_SIGNING_PRIVATE_KEY，且 tauri.conf.json 中 createUpdaterArtifacts 为 true）。
 *   - 清单输出到 stdout；重定向保存为 latest.json 后上传到同一个 Release。
 *   - --base-url 决定客户端从哪个 Release 下载安装包；CNB 与 GitHub 分别生成。
 */
import { readFileSync, existsSync } from 'node:fs';
import { basename } from 'node:path';

const args = process.argv.slice(2);
function arg(name) {
	const index = args.indexOf(`--${name}`);
	return index >= 0 ? args[index + 1] : undefined;
}

const version = arg('version');
const notes = arg('notes') ?? '';
const file = arg('file');
const target = arg('target') ?? 'windows-x86_64';

if (!version || !file) {
	console.error(
		'用法：node scripts/make-update-manifest.mjs --version <semver> --file <installer> [--notes <text>] [--base-url <url>] [--target <os-arch>]'
	);
	process.exit(1);
}
const normalizedVersion = version.replace(/^v/, '');
if (!/^\d+\.\d+\.\d+/.test(normalizedVersion)) {
	console.error(`版本号必须是 SemVer（如 0.0.2）：${version}`);
	process.exit(1);
}

const tag = `v${normalizedVersion}`;
const baseUrl =
	arg('base-url') ?? `https://github.com/CoralHymn/CosBox/releases/download/${tag}`;
const sigPath = `${file}.sig`;
if (!existsSync(sigPath)) {
	console.error(
		`找不到签名文件：${sigPath}\n请先设置 TAURI_SIGNING_PRIVATE_KEY 后执行 npm run tauri build（会生成 .sig）。`
	);
	process.exit(1);
}

const signature = readFileSync(sigPath, 'utf8').trim();
const manifest = {
	version: normalizedVersion,
	...(notes !== '' ? { notes } : {}),
	pub_date: new Date().toISOString(),
	platforms: {
		[target]: {
			signature,
			url: `${baseUrl}/${basename(file)}`
		}
	}
};

process.stdout.write(`${JSON.stringify(manifest, null, 2)}\n`);
