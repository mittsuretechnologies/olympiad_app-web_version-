// The mobile app's screens, as Reports → App Tab Activity shows them.
//
// The app's usage tracker (Olympiad_App Components/utils/usageTracker.js)
// sends the focused navigation route's name — the names in
// Components/navigation/AppTabs.js and StackNavigator.js — plus a few pop-ups
// that are sections of their own but not routes (Notifications, VideoPlayer),
// 'Launch' (opening splash, before the navigator) and 'Setup' (no route on
// screen: the terms / change-password gates).
//
// Screens are grouped into sections — what a person would call a part of the
// app. Adding a screen to the app? Add its route name here, or it shows under
// "Other" with its raw name.

export type SectionKey =
  | 'home' | 'qlips' | 'videoPlayer' | 'search' | 'chat' | 'play' | 'profile' | 'notifications'
  | 'upload' | 'videoLists' | 'otherProfiles' | 'binku' | 'coins' | 'school' | 'account' | 'launch' | 'other';

export interface SectionInfo {
  key: SectionKey;
  label: string;
  description: string;
  // Colour in charts. Only the eight main sections have their own; the rest
  // share "Other" grey in charts (tables still list them by name). Fixed per
  // section — never by rank — so a section keeps its colour across date ranges.
  color: string;
  charted: boolean;
}

const OTHER_GREY = '#9ca3af';

// Order = colour order (validated categorical palette, adjacent pairs pass for
// colour-blind readers in stacked bars).
export const SECTIONS: SectionInfo[] = [
  { key: 'home',          label: 'Home',            description: 'Home screen',                                         color: '#257de0', charted: true },
  { key: 'qlips',         label: 'Qlips',           description: 'Qlips (reels) feed tab',                              color: '#f47230', charted: true },
  { key: 'videoPlayer',   label: 'Video player',    description: 'Videos opened from Home, profiles, school pages or a shared link', color: '#00b894', charted: true },
  { key: 'search',        label: 'Search',          description: 'Search screen',                                       color: '#f2a600', charted: true },
  { key: 'chat',          label: 'Chat',            description: 'Chat tab and conversations (shared Qlips)',          color: '#ee7fac', charted: true },
  { key: 'play',          label: 'Play (games)',    description: 'Play tab and every game',                             color: '#008a17', charted: true },
  { key: 'profile',       label: 'My profile',      description: 'Own profile screen',                                  color: '#6a4ce2', charted: true },
  { key: 'notifications', label: 'Notifications',   description: 'Notifications sheet on Home',                         color: '#ec4647', charted: true },
  { key: 'upload',        label: 'Upload',          description: 'Upload tab',                                          color: OTHER_GREY, charted: false },
  { key: 'videoLists',    label: 'Video collections', description: '"See all" lists opened from Home rows',            color: OTHER_GREY, charted: false },
  { key: 'otherProfiles', label: "Others' profiles", description: "Other people's and schools' profiles",              color: OTHER_GREY, charted: false },
  { key: 'binku',         label: 'Binku',           description: 'Binku assistant (full screen)',                       color: OTHER_GREY, charted: false },
  { key: 'coins',         label: 'Coins & rewards', description: 'Coins, rewards, refer a friend, coin history',        color: OTHER_GREY, charted: false },
  { key: 'school',        label: 'School & passport', description: 'My School and Passport',                            color: OTHER_GREY, charted: false },
  { key: 'account',       label: 'Login & setup',   description: 'Login, sign-up, forgot password, first-time setup',   color: OTHER_GREY, charted: false },
  { key: 'launch',        label: 'App opening',     description: 'Opening splash, before the first screen shows',       color: OTHER_GREY, charted: false },
  { key: 'other',         label: 'Other',           description: 'Screens not listed in the report yet',                color: OTHER_GREY, charted: false },
];

export const OTHER_COLOR = OTHER_GREY;
export const SECTION_BY_KEY = new Map(SECTIONS.map(s => [s.key, s]));

const SCREENS: Record<string, { section: SectionKey; label: string }> = {
  Home:              { section: 'home',          label: 'Home' },
  Reels:             { section: 'qlips',         label: 'Qlips feed' },
  VideoPlayer:       { section: 'videoPlayer',   label: 'Video player (pop-up)' },
  SharedVideo:       { section: 'videoPlayer',   label: 'Shared video link' },
  Search:            { section: 'search',        label: 'Search' },
  Chat:              { section: 'chat',          label: 'Chat tab' },
  ReelInbox:         { section: 'chat',          label: 'Chat inbox' },
  ReelConversation:  { section: 'chat',          label: 'Chat conversation' },
  Games:             { section: 'play',          label: 'Play tab (game list)' },
  Profile:           { section: 'profile',       label: 'My profile' },
  Notifications:     { section: 'notifications', label: 'Notifications' },
  Upload:            { section: 'upload',        label: 'Upload' },
  RowVideos:         { section: 'videoLists',    label: 'Row "See all"' },
  HomeSectionVideos: { section: 'videoLists',    label: 'Section "See all"' },
  PublicProfile:     { section: 'otherProfiles', label: 'Public profile' },
  Binku:             { section: 'binku',         label: 'Binku' },
  Coins:             { section: 'coins',         label: 'Coins' },
  Rewards:           { section: 'coins',         label: 'Rewards' },
  Refer:             { section: 'coins',         label: 'Refer a friend' },
  CoinHistory:       { section: 'coins',         label: 'Coin history' },
  MySchool:          { section: 'school',        label: 'My School' },
  Passport:          { section: 'school',        label: 'Passport' },
  Login:             { section: 'account',       label: 'Login' },
  Signup:            { section: 'account',       label: 'Sign up' },
  SchoolSignup:      { section: 'account',       label: 'School sign up' },
  ForgotPassword:    { section: 'account',       label: 'Forgot password' },
  Setup:             { section: 'account',       label: 'First-time setup (terms / password)' },
  Launch:            { section: 'launch',        label: 'Opening splash' },
};

export function screenInfo(screen: string): { section: SectionKey; label: string } {
  // Every game arrives as "Game:<route>" and counts as Play — no list of games
  // to keep up to date; the report deliberately doesn't split them.
  if (screen.startsWith('Game:')) return { section: 'play', label: 'Games' };
  return SCREENS[screen] ?? { section: 'other', label: screen };
}

export const sectionOf = (screen: string): SectionKey => screenInfo(screen).section;
export const sectionLabel = (key: SectionKey): string => SECTION_BY_KEY.get(key)?.label ?? key;
// Colour in charts: own colour for the eight main sections, grey for the rest.
export const sectionColor = (key: SectionKey): string => SECTION_BY_KEY.get(key)?.color ?? OTHER_GREY;
