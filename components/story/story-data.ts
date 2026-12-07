export interface StoryChip {
  title: string;
  note: string;
  tone: 'lilac' | 'pink' | 'butter' | 'mint';
  /** Fraction of the chapter after which the chip appears. */
  at: number;
}
export interface StoryChapter {
  eyebrow: string;
  title: string;
  body: string;
  /** Milliseconds before the story moves on by itself. */
  duration: number;
  chips: StoryChip[];
}
export const chapters: StoryChapter[] = [
  {
    eyebrow: 'Chapter 01 · Morning on campus',
    title: 'Every campus day begins with a plan.',
    body: 'A trip home. A quick errand. A day away. Somewhere on campus, a student is ready to make a move.',
    duration: 6200,
    chips: [
      { title: 'Campus wakes up', note: 'Hostels · classrooms · gates', tone: 'butter', at: 0.3 },
    ],
  },
  {
    eyebrow: 'Chapter 02 · The request',
    title: 'A request, made in a moment.',
    body: 'No forms to chase, no signatures to hunt. Dates, destination and reason, submitted right from the hostel.',
    duration: 6200,
    chips: [{ title: 'Hostel leave', note: 'Submitted · route created', tone: 'pink', at: 0.45 }],
  },
  {
    eyebrow: 'Chapter 03 · The approvals',
    title: 'The right people, automatically.',
    body: 'Campus policy routes it to the assigned faculty, then the warden. Every decision is recorded and visible.',
    duration: 7600,
    chips: [
      { title: 'Faculty approved', note: 'Stage 1 of 2', tone: 'lilac', at: 0.38 },
      { title: 'Warden approved', note: 'Stage 2 of 2', tone: 'mint', at: 0.88 },
    ],
  },
  {
    eyebrow: 'Chapter 04 · The pass',
    title: 'Every approval in. One secure pass.',
    body: 'Once the last approver agrees, CampusFlow seals a digital gatepass with a short-lived, single-use QR.',
    duration: 6200,
    chips: [{ title: 'Gatepass issued', note: 'Fresh QR · single use', tone: 'butter', at: 0.4 }],
  },
  {
    eyebrow: 'Chapter 05 · The gate',
    title: 'Verified at the gate.',
    body: 'Security scans the QR, checks the campus ID and confirms the exit. Approval alone never marks anyone outside.',
    duration: 8000,
    chips: [
      { title: 'Exit verified', note: 'Gate scan · identity confirmed', tone: 'mint', at: 0.42 },
    ],
  },
  {
    eyebrow: 'Chapter 06 · Welcome back',
    title: 'And safely back again.',
    body: 'A fresh QR records the return. Wardens see who is out, who is back, and who might need a nudge.',
    duration: 7200,
    chips: [{ title: 'Return recorded', note: 'Welcome back to campus', tone: 'pink', at: 0.32 }],
  },
];
/** The finale is the chapter index after the last story chapter; it waits for the viewer. */
export const FINALE = chapters.length;
export const STORY_SEEN_KEY = 'campusflow.story.seen';
export const STORY_EVENT = 'campusflow:story';
