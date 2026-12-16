let toastTimer: ReturnType<typeof setTimeout> | undefined;
let pushToast: ((s: string | null) => void) | null = null;

export const toast = (s: string) => {
  pushToast?.(s);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => pushToast?.(null), 2600);
};

export const registerToastHost = (fn: ((s: string | null) => void) | null) => { pushToast = fn; };
