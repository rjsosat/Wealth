export interface ToastMessage { text: string; action?: { label: string; run: () => void } }

let toastTimer: ReturnType<typeof setTimeout> | undefined;
let pushToast: ((m: ToastMessage | null) => void) | null = null;

export const toast = (text: string, action?: ToastMessage['action']) => {
  pushToast?.({ text, action });
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => pushToast?.(null), action ? 7000 : 2600);
};

export const dismissToast = () => { clearTimeout(toastTimer); pushToast?.(null); };

export const registerToastHost = (fn: ((m: ToastMessage | null) => void) | null) => { pushToast = fn; };
