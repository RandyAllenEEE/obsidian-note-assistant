// Obsidian also shows aria-label as a tooltip. Keep the accessible name
// without a popup over the tree or the native input.
export function labelControl(control: HTMLElement, name: string) {
  const label = control.ownerDocument.createElement('span');
  label.hidden = true;
  label.id = 'na-label-' + crypto.randomUUID();
  label.textContent = name;
  control.before(label);
  control.setAttribute('aria-labelledby', label.id);
}
