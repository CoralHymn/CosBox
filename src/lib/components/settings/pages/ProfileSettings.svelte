<script lang="ts">
	import { DEFAULT_PROFILE, type AppProfile } from '../../../stores/settings.svelte';
	import SettingsPageLayout from '../SettingsPageLayout.svelte';
	import SettingsSection from '../SettingsSection.svelte';
	import SettingsFieldRow from '../SettingsFieldRow.svelte';
	import SettingsCheckboxRow from '../SettingsCheckboxRow.svelte';

	interface Props {
		profile: AppProfile;
		developerMode: boolean;
		onSaveProfile: (profile: AppProfile) => Promise<void>;
		onSaveDeveloperMode: (enabled: boolean) => Promise<void>;
	}

	let { profile, developerMode, onSaveProfile, onSaveDeveloperMode }: Props = $props();

	let name = $derived(profile.name);
	let savingName = $state(false);

	async function saveName(): Promise<void> {
		const nextName = name.trim() || DEFAULT_PROFILE.name;
		if (savingName || nextName === profile.name) {
			name = nextName;
			return;
		}
		savingName = true;
		try {
			await onSaveProfile({ ...profile, name: nextName });
			name = nextName;
		} finally {
			savingName = false;
		}
	}

	async function saveDeveloperMode(enabled: boolean): Promise<void> {
		await onSaveDeveloperMode(enabled);
	}
</script>

<SettingsPageLayout title="角色与开发">
	<div class="profile-sections">
		<SettingsSection title="角色">
			<SettingsFieldRow label="角色名" id="profile.name">
				<input
					id="profile-name"
					class="input"
					value={name}
					aria-label="角色名"
					disabled={savingName}
					oninput={(event) => (name = event.currentTarget.value)}
					onblur={() => void saveName()}
					onkeydown={(event) => {
						if (event.key === 'Enter') {
							event.preventDefault();
							void saveName();
						}
					}}
				/>
			</SettingsFieldRow>
		</SettingsSection>

		<SettingsSection title="开发者">
			<SettingsCheckboxRow
				checked={developerMode}
				label="开发者模式"
				description="显示提示词预览与日志导出"
				id="profile.developer"
				inputId="dev-mode-enabled"
				onchange={(enabled) => void saveDeveloperMode(enabled)}
			/>
		</SettingsSection>
	</div>
</SettingsPageLayout>

<style>
	.profile-sections > :global(.settings-section + .settings-section) {
		margin-top: 34px;
		border-top: 1px solid var(--border-1);
	}
</style>
