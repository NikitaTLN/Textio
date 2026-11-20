let current: HTMLElement | undefined;
let timer: number | undefined;

/** Shows one small, quiet line at the bottom of the window. It replaces any
    earlier notice and goes away on its own unless it offers an action. */
export function notice(text: string, action?: { label: string; run: () => void }): void {
  dismiss();
  const box = document.createElement('div');
  box.className = 'notice';
  box.setAttribute('role', 'status');
  box.append(text);
  if (action) {
    const button = document.createElement('button');
    button.textContent = action.label;
    button.onclick = () => {
      dismiss();
      action.run();
    };
    box.append(button);
  } else {
    timer = window.setTimeout(dismiss, 6000);
  }
  document.body.append(box);
  current = box;
}

export function dismiss(): void {
  clearTimeout(timer);
  current?.remove();
  current = undefined;
}
