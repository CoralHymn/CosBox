export interface ConfirmOptions {
	title: string;
	message: string;
	confirmLabel?: string;
	cancelLabel?: string;
	tone?: 'danger' | 'primary';
}

interface PendingConfirmation extends ConfirmOptions {
	resolve: (confirmed: boolean) => void;
}

let pending = $state<PendingConfirmation | null>(null);

export function getPendingConfirmation(): PendingConfirmation | null {
	return pending;
}

/** 打开应用内确认框；再次请求时自动取消前一个未完成的确认。 */
export function requestConfirmation(options: ConfirmOptions): Promise<boolean> {
	pending?.resolve(false);
	return new Promise((resolve) => {
		pending = { ...options, resolve };
	});
}

export function resolveConfirmation(confirmed: boolean): void {
	const current = pending;
	pending = null;
	current?.resolve(confirmed);
}
