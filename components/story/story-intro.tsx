'use client';
import { Fragment, useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import {
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  DoorOpen,
  FileText,
  GraduationCap,
  Home,
  Pause,
  Play,
  QrCode,
  RotateCcw,
  Sun,
  X,
  type LucideIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { chapters, FINALE, STORY_SEEN_KEY } from './story-data';
import type { CampusScene } from './campus-scene';

const chipIcons: LucideIcon[] = [Sun, FileText, Check, QrCode, DoorOpen, Home];

function Words({ text, delay = 0 }: { text: string; delay?: number }) {
  return (
    <>
      {text.split(' ').map((word, i) => (
        <Fragment key={i}>
          <span className="story-word" style={{ '--i': i + delay } as CSSProperties}>
            {word}
          </span>{' '}
        </Fragment>
      ))}
    </>
  );
}

function Copy({ index, leaving }: { index: number; leaving?: boolean }) {
  const c = chapters[index];
  return (
    <div className={cn('story-copy', leaving && 'story-copy-out')} aria-hidden={leaving}>
      <span className="story-eyebrow">
        <i />
        {c.eyebrow}
      </span>
      <h2>
        <Words text={c.title} />
      </h2>
      <p>{c.body}</p>
    </div>
  );
}

export function StoryIntro({ onClose }: { onClose: () => void }) {
  const stage = useRef<HTMLDivElement>(null);
  const scene = useRef<CampusScene | null>(null);
  const skipButton = useRef<HTMLButtonElement>(null);
  const [chapter, setChapter] = useState(0);
  const [previous, setPrevious] = useState<number | null>(null);
  const [run, setRun] = useState(0);
  const [paused, setPaused] = useState(false);
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [closing, setClosing] = useState(false);
  const wheelLock = useRef(0);
  const touchStart = useRef<{ x: number; y: number } | null>(null);

  const go = useCallback(
    (next: number) => {
      const target = Math.max(0, Math.min(FINALE, next));
      if (target === chapter) return;
      setPrevious(chapter < FINALE ? chapter : null);
      setChapter(target);
      setRun((r) => r + 1);
    },
    [chapter]
  );

  const finish = useCallback(() => {
    if (closing) return;
    try {
      sessionStorage.setItem(STORY_SEEN_KEY, '1');
    } catch {
      // Storage unavailable: the story may play again next visit.
    }
    setClosing(true);
    scene.current?.setPaused(true);
    setTimeout(onClose, 1100);
  }, [closing, onClose]);

  // Build the 3D campus lazily so three.js stays out of the main bundle.
  useEffect(() => {
    const el = stage.current;
    let cancelled = false;
    (window as Window & { __cfStory?: boolean }).__cfStory = true;
    document.body.classList.add('story-open');
    skipButton.current?.focus({ preventScroll: true });
    import('./campus-scene')
      .then(({ createCampusScene }) => {
        if (cancelled || !el) return;
        scene.current = createCampusScene(el);
        requestAnimationFrame(() => !cancelled && setStatus('ready'));
      })
      .catch(() => !cancelled && setStatus('failed'))
      .finally(() => document.documentElement.removeAttribute('data-story'));
    return () => {
      cancelled = true;
      scene.current?.dispose();
      scene.current = null;
      document.body.classList.remove('story-open');
      document.documentElement.removeAttribute('data-story');
    };
  }, []);

  useEffect(() => scene.current?.setChapter(chapter), [chapter, status]);
  useEffect(() => scene.current?.setPaused(paused), [paused, status]);
  useEffect(() => {
    if (previous === null) return;
    const t = setTimeout(() => setPrevious(null), 900);
    return () => clearTimeout(t);
  }, [previous, run]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') finish();
      else if (['ArrowRight', 'ArrowDown', 'PageDown'].includes(e.key)) go(chapter + 1);
      else if (['ArrowLeft', 'ArrowUp', 'PageUp'].includes(e.key)) go(chapter - 1);
      else if (e.key === ' ' && (e.target as HTMLElement)?.tagName !== 'BUTTON') {
        e.preventDefault();
        setPaused((p) => !p);
      } else return;
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [chapter, go, finish]);

  const onWheel = (e: React.WheelEvent) => {
    if (Math.abs(e.deltaY) < 24 || performance.now() < wheelLock.current) return;
    wheelLock.current = performance.now() + 1200;
    go(chapter + (e.deltaY > 0 ? 1 : -1));
  };
  const onTouchStart = (e: React.TouchEvent) => {
    touchStart.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    const s = touchStart.current;
    touchStart.current = null;
    if (!s) return;
    const dx = e.changedTouches[0].clientX - s.x;
    const dy = e.changedTouches[0].clientY - s.y;
    const d = Math.abs(dx) > Math.abs(dy) ? -dx : -dy;
    if (Math.abs(d) > 50) go(chapter + (d > 0 ? 1 : -1));
  };

  const current = chapters[chapter];
  const ChipIcon = chipIcons[chapter] ?? Check;
  // Hold the clock until the campus has loaded so nobody misses the opening chapter.
  const holding = paused || status === 'loading';
  const playState = { animationPlayState: holding ? 'paused' : 'running' } as CSSProperties;

  return (
    <div
      className={cn(
        'story',
        `story-${status}`,
        closing && 'story-closing',
        paused && 'story-paused'
      )}
      role="dialog"
      aria-modal="true"
      aria-label="The CampusFlow story"
      onWheel={onWheel}
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
    >
      <div className="story-backdrop" aria-hidden="true">
        <span className="blob blob-a" />
        <span className="blob blob-b" />
        <span className="blob blob-c" />
      </div>
      <div ref={stage} className="story-stage" aria-hidden="true" />
      <div className="story-veil" aria-hidden="true" />

      <header className="story-top">
        <span className="story-brand">
          <span className="brand-symbol">
            <GraduationCap size={20} />
          </span>
          Campus<b>Flow</b>
        </span>
        <span className="story-count" aria-live="polite">
          {chapter < FINALE
            ? `${String(chapter + 1).padStart(2, '0')} / ${String(FINALE).padStart(2, '0')}`
            : 'The end · and every beginning'}
        </span>
        <button ref={skipButton} className="story-skip" onClick={finish}>
          {chapter < FINALE ? 'Skip story' : 'Close'} <X size={15} />
        </button>
      </header>

      <main className="story-body">
        {chapter < FINALE ? (
          <>
            <div className="story-copy-wrap">
              {previous !== null && (
                <Copy key={`out-${previous}-${run}`} index={previous} leaving />
              )}
              <Copy key={`in-${chapter}-${run}`} index={chapter} />
            </div>
            <div className="story-chips" key={`chips-${chapter}-${run}`}>
              {current.chips.map((chip) => (
                <div
                  key={chip.title}
                  className={`story-chip tone-${chip.tone}`}
                  style={{
                    animationDelay: `${Math.round(chip.at * current.duration)}ms`,
                    ...playState,
                  }}
                >
                  <span>
                    <ChipIcon size={16} />
                  </span>
                  <div>
                    <strong>{chip.title}</strong>
                    <small>{chip.note}</small>
                  </div>
                  <Check size={14} className="story-chip-check" />
                </div>
              ))}
            </div>
          </>
        ) : (
          <div className="story-finale" key={`finale-${run}`}>
            <span className="story-eyebrow">
              <i />
              One campus · Every permission
            </span>
            <h2>
              <Words text="Completely connected." />
            </h2>
            <p>
              From the first request to a welcome back at the gate, CampusFlow keeps every student,
              approver and guard on the same page.
            </p>
            <div className="story-finale-actions">
              <button className="story-cta" onClick={finish}>
                Enter CampusFlow <ArrowRight size={18} />
              </button>
              <button className="story-ghost" onClick={() => go(0)}>
                <RotateCcw size={15} /> Watch again
              </button>
            </div>
          </div>
        )}
      </main>

      <footer className="story-bottom">
        <div className="story-progress" role="group" aria-label="Story chapters">
          {chapters.map((c, i) => (
            <button
              key={i}
              aria-label={`Chapter ${i + 1}: ${c.title}`}
              aria-current={i === chapter ? 'step' : undefined}
              className={cn(i < chapter && 'done', i === chapter && 'active')}
              onClick={() => go(i)}
            >
              <i
                key={i === chapter ? `run-${run}` : 'idle'}
                style={
                  i === chapter ? { animationDuration: `${c.duration}ms`, ...playState } : undefined
                }
                onAnimationEnd={i === chapter ? () => go(chapter + 1) : undefined}
              />
            </button>
          ))}
        </div>
        <div className="story-controls">
          <button
            aria-label="Previous chapter"
            onClick={() => go(chapter - 1)}
            disabled={chapter === 0}
          >
            <ChevronLeft size={18} />
          </button>
          <button
            aria-label={paused ? 'Play story' : 'Pause story'}
            onClick={() => setPaused((p) => !p)}
            disabled={chapter === FINALE}
          >
            {paused ? <Play size={16} /> : <Pause size={16} />}
          </button>
          <button
            aria-label="Next chapter"
            onClick={() => go(chapter + 1)}
            disabled={chapter === FINALE}
          >
            <ChevronRight size={18} />
          </button>
        </div>
        <span className="story-hint">Scroll, swipe or use arrow keys</span>
      </footer>
    </div>
  );
}
