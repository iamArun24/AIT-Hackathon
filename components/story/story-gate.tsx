'use client';
import { useEffect, useState, type ReactNode } from 'react';
import { PlayCircle } from 'lucide-react';
import { STORY_EVENT, STORY_SEEN_KEY } from './story-data';
import { StoryIntro } from './story-intro';

/**
 * Runs before hydration (see layout). Plays the story once per browser session on the landing,
 * sign-in and approver/student dashboards. Gate scanners open straight to work, and viewers who
 * prefer reduced motion are never shown it automatically. `?story=1` forces it.
 */
export const storyBootScript = `(function(){try{var d=document.documentElement,p=location.pathname;
var force=new URLSearchParams(location.search).get('story')==='1';
var page=/^\\/(login|student|faculty|warden|admin)?\\/?$/.test(p);
var calm=window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches;
if(force||(page&&!calm&&!sessionStorage.getItem('${STORY_SEEN_KEY}'))){d.setAttribute('data-story','pending');
setTimeout(function(){if(!window.__cfStory)d.removeAttribute('data-story')},6000)}}catch(e){}})();`;

/** A data attribute rather than a class: React owns <html className> and would overwrite it. */
const storyPending = () => document.documentElement.getAttribute('data-story') === 'pending';

export function StoryGate() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (storyPending()) setOpen(true);
    const replay = () => setOpen(true);
    window.addEventListener(STORY_EVENT, replay);
    return () => window.removeEventListener(STORY_EVENT, replay);
  }, []);
  return open ? <StoryIntro onClose={() => setOpen(false)} /> : null;
}

export function ReplayStoryButton({
  className,
  children = 'Watch the CampusFlow story',
}: {
  className?: string;
  children?: ReactNode;
}) {
  return (
    <button
      type="button"
      className={className ?? 'story-replay'}
      onClick={() => window.dispatchEvent(new Event(STORY_EVENT))}
    >
      <PlayCircle size={16} />
      {children}
    </button>
  );
}
