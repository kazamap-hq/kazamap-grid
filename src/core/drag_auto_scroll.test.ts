import { afterEach, describe, expect, it, vi } from 'vitest';
import { AUTO_SCROLL_EDGE, AUTO_SCROLL_MAX_STEP, SCROLLBAR_INSET, autoScrollStep, startDragAutoScroll } from './drag_auto_scroll';

describe('autoScrollStep', () => {
  it('is 0 inside the edge bands', () => {
    expect(autoScrollStep(100, 0, 400)).toBe(0);
    expect(autoScrollStep(AUTO_SCROLL_EDGE, 0, 400)).toBe(0);
    expect(autoScrollStep(400 - AUTO_SCROLL_EDGE, 0, 400)).toBe(0);
  });

  it('is negative at the start and positive at the end, faster further past the edge, up to the cap', () => {
    expect(autoScrollStep(AUTO_SCROLL_EDGE - 1, 0, 400)).toBe(-1);
    expect(autoScrollStep(0, 0, 400)).toBe(-AUTO_SCROLL_EDGE / 4);
    expect(autoScrollStep(-40, 0, 400)).toBeLessThan(autoScrollStep(0, 0, 400));
    expect(autoScrollStep(-10_000, 0, 400)).toBe(-AUTO_SCROLL_MAX_STEP);
    expect(autoScrollStep(400 - AUTO_SCROLL_EDGE + 1, 0, 400)).toBe(1);
    expect(autoScrollStep(400, 0, 400)).toBe(AUTO_SCROLL_EDGE / 4);
    expect(autoScrollStep(10_000, 0, 400)).toBe(AUTO_SCROLL_MAX_STEP);
  });

  it('shrinks the bands to half a narrow span (no movement in the middle)', () => {
    expect(autoScrollStep(20, 0, 40)).toBe(0);
    expect(autoScrollStep(19, 0, 40)).toBe(-1);
    expect(autoScrollStep(21, 0, 40)).toBe(1);
  });
});

describe('startDragAutoScroll', () => {
  const frames: FrameRequestCallback[] = [];
  const runFrame = () => frames.shift()?.(0);
  const setup = (scale = 1) => {
    frames.length = 0;
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb));
    vi.stubGlobal('cancelAnimationFrame', () => {
      frames.length = 0;
    });
    const el = { scrollTop: 0, scrollLeft: 0 } as HTMLElement;
    const onScroll = vi.fn();
    const auto = startDragAutoScroll(el, {
      bounds: () => ({ top: 100, bottom: 500, left: 50, right: 450 }),
      horizontal: true,
      onScroll,
      scale: () => scale,
    });
    return { el, onScroll, auto };
  };
  afterEach(() => vi.unstubAllGlobals());

  it('scrolls every frame near an edge and calls onScroll with the position clamped into the frame; stop ends it', () => {
    const { el, onScroll, auto } = setup();
    auto.move(600, 700);
    expect(el.scrollTop).toBe(AUTO_SCROLL_MAX_STEP);
    expect(el.scrollLeft).toBe(AUTO_SCROLL_MAX_STEP);
    expect(onScroll).toHaveBeenLastCalledWith(450 - SCROLLBAR_INSET, 500 - SCROLLBAR_INSET);
    auto.move(0, 0);
    runFrame();
    // 1px inside at the top and left
    expect(onScroll).toHaveBeenLastCalledWith(51, 101);
    auto.move(600, 700);
    runFrame();
    expect(onScroll).toHaveBeenCalledTimes(3);
    auto.stop();
    expect(frames).toHaveLength(0);
  });

  it('stops when leaving the edge; move while scrolling does not add frames', () => {
    const { el, onScroll, auto } = setup();
    auto.move(200, 90);
    auto.move(200, 95);
    expect(frames).toHaveLength(1);
    expect(el.scrollTop).toBeLessThan(0);
    auto.move(200, 300);
    runFrame();
    expect(frames).toHaveLength(0);
    expect(onScroll).toHaveBeenCalledTimes(1);
    expect(el.scrollLeft).toBe(0);
  });

  it('with probe, uses the mouse position as is inside it (extending vertically over pinned columns)', () => {
    frames.length = 0;
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb));
    vi.stubGlobal('cancelAnimationFrame', () => {
      frames.length = 0;
    });
    const el = { scrollTop: 0, scrollLeft: 0 } as HTMLElement;
    const onScroll = vi.fn();
    const auto = startDragAutoScroll(el, {
      bounds: () => ({ top: 100, bottom: 500, left: 150, right: 450 }),
      probe: () => ({ top: 100, bottom: 500, left: 50, right: 450 }),
      horizontal: true,
      onScroll,
    });
    // Below the frame, over the pinned columns (50 to 150)
    auto.move(80, 700);
    expect(onScroll).toHaveBeenLastCalledWith(80, 500 - SCROLLBAR_INSET);
    // Left of the frame is clamped into it
    auto.move(0, 700);
    runFrame();
    expect(onScroll).toHaveBeenLastCalledWith(51, 500 - SCROLLBAR_INSET);
    auto.stop();
  });

  it('divides the vertical step by scale for compressed scrolling and accumulates sub-pixel amounts', () => {
    const { el, auto } = setup(16);
    auto.move(200, 500);
    // Exactly at the edge: 8px per frame → 0.5px of scrollTop
    expect(el.scrollTop).toBe(0);
    runFrame();
    expect(el.scrollTop).toBe(1);
    for (let i = 0; i < 8; i++) runFrame();
    expect(el.scrollTop).toBe(5);
  });
});
