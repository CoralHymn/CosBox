import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfigFromFile } from 'vite';

const root = fileURLToPath(new URL('../', import.meta.url));

test('Vite 与 Tauri 使用同一个专用开发端口', async () => {
	const loaded = await loadConfigFromFile(
		{ command: 'serve', mode: 'development' },
		resolve(root, 'vite.config.ts')
	);
	assert.ok(loaded);
	assert.equal(loaded.config.server?.host, '127.0.0.1');
	assert.equal(loaded.config.server?.port, 5199);
	assert.equal(loaded.config.server?.strictPort, true);

	const tauri = JSON.parse(await readFile(resolve(root, 'src-tauri/tauri.conf.json'), 'utf8'));
	assert.equal(tauri.build.devUrl, 'http://127.0.0.1:5199');
	assert.equal(tauri.build.beforeDevCommand, 'npm run dev');
});
