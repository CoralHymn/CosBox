/**
 * 弹窗/浮层 Esc 栈：只允许最上层响应 ESC，避免多个浮层同时打开时一次关闭所有层。
 * 组件挂载时 pushOverlay()，卸载时 dispose()；键盘处理器通过 handle.isTop() 判断。
 */
export interface OverlayHandle {
	isTop(): boolean;
	dispose(): void;
}

const stack: symbol[] = [];

export function pushOverlay(): OverlayHandle {
	const token = Symbol('overlay');
	stack.push(token);
	return {
		isTop(): boolean {
			return stack[stack.length - 1] === token;
		},
		dispose(): void {
			const index = stack.lastIndexOf(token);
			if (index >= 0) {
				stack.splice(index, 1);
			}
		}
	};
}
