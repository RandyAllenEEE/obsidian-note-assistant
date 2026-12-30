import { ExtraButtonComponent, SliderComponent } from 'obsidian';
import { t } from '../../i18n/helpers';
import { labelControl } from './labels';

// The range input owns dragging, touch, keyboard and focus. The six dots only
// mark its stops, so the slider has one continuous hit area.
export class OutlineLevels {
  private button: ExtraButtonComponent;
  private slider?: SliderComponent;
  private track?: HTMLElement;
  private ticks: HTMLElement[] = [];
  private level = 0;
  private reapply = false;

  constructor(
    private container: HTMLElement,
    showSlider: boolean,
    toggleAll: () => void,
    setLevel: (level: number) => void
  ) {
    this.button = new ExtraButtonComponent(container).onClick(toggleAll);
    if (!showSlider) return;
    const track = this.track = container.createDiv('na-outline-track');
    const ticks = track.createDiv({ cls: 'na-outline-ticks', attr: { 'aria-hidden': 'true' } });
    for (let i = 0; i <= 5; i++) {
      const tick = ticks.createSpan();
      tick.style.insetInlineStart = i * 20 + '%';
      this.ticks.push(tick);
    }
    this.slider = new SliderComponent(track)
      .setLimits(0, 5, 1)
      .setInstant(true)
      .onChange((n) => {
        // setValue also emits a change when the tree refreshes.
        if (n !== this.level) setLevel(n);
      });
    const input = this.slider.sliderEl;
    labelControl(input, t('outline.sliderLabel'));
    // Search can reveal descendants even with the slider at zero. Let a click
    // on that stop fold the results, without resetting manual folds in a note.
    input.onclick = () => { if (this.reapply) setLevel(this.level); };
  }

  get adjusting() {
    return this.slider?.sliderEl.matches(':focus-visible');
  }
  update(state: {
    visible: boolean;
    enabled: boolean;
    expanded: boolean;
    level: number;
    mixed: boolean;
    searching: boolean;
    text: string;
  }) {
    this.container.toggle(state.visible);
    if (!state.visible) return;
    const { enabled, expanded, level, mixed, text } = state;
    this.button
      .setDisabled(!enabled)
      .setIcon(expanded ? 'chevrons-down-up' : 'chevrons-up-down')
      .setTooltip(t(expanded ? 'outline.collapseAll' : 'outline.unfolded'));
    if (!this.slider || !this.track) return;
    this.level = level;
    this.reapply = state.searching && mixed;
    this.track.style.setProperty('--na-fill', level * 20 + '%');
    this.ticks.forEach((tick, i) => tick.toggleClass('is-filled', i <= level));
    this.slider.setDisabled(!enabled).setValue(level).setDisplayFormat(() => text);
    this.slider.sliderEl.setAttribute('aria-valuetext', mixed ? text + ' · ' + t('outline.mixed') : text);
  }
}
