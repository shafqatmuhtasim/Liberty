/* Made-up but product-shaped content. All three variants read and write the same state,
   so ticking something in one shows up in the others. */
const ROOMS = {
  today: { name: 'Today', scene: 'natural-falls', icon: 'sun', sub: 'Daily companion' },
  zitemaker: { name: 'Zitemaker', scene: 'halftone-needle', icon: 'briefcase', sub: 'Agency' },
  minecraft: { name: 'Minecraft', scene: 'natural-cabin', icon: 'cube', sub: 'Plugins' },
  startup: { name: 'Startup', scene: 'halftone-peak', icon: 'rocket-launch', sub: 'Not building yet' },
  life: { name: 'Life', scene: 'natural-oasis', icon: 'leaf', sub: 'Sleep, habits, journal' },
  learn: { name: 'Learn', scene: 'mesh-sky', icon: 'graduation-cap', sub: 'Two active tracks' },
  inbox: { name: 'Inbox', scene: 'mesh-moss', icon: 'tray', sub: 'Everything that wants you' },
  lockdown: { name: 'Lockdown', scene: 'mesh-night', icon: 'lock-simple', sub: 'Off' },
};
/* focus: where the subject sits (0-1), used to crop orbs. banner: vertical position in the Horizon banner.
   ink: 'dark' images fade into the page under dark type; 'light' ones stay a crisp window with white type. */
const IMAGES = {
  'natural-falls': { set: 'natural', name: 'Falls', focus: [0.48, 0.64], zoom: 3.4, banner: '68%', ink: 'light' },
  'natural-cabin': { set: 'natural', name: 'Cabin', focus: [0.565, 0.45], zoom: 4.2, banner: '55%', ink: 'light' },
  'natural-oasis': { set: 'natural', name: 'Oasis', focus: [0.5, 0.56], zoom: 2.8, banner: '66%', ink: 'light' },
  'halftone-peak': { set: 'halftone', name: 'Peak', focus: [0.83, 0.77], zoom: 3, banner: '100%', ink: 'dark' },
  'halftone-needle': { set: 'halftone', name: 'Needle', focus: [0.87, 0.72], zoom: 3.4, banner: '100%', ink: 'dark' },
  'halftone-tower': { set: 'halftone', name: 'Tower', focus: [0.89, 0.62], zoom: 3, banner: '100%', ink: 'dark' },
  'mesh-moss': { set: 'mesh', name: 'Moss', focus: [0.78, 0.34], zoom: 2.2, banner: '40%', ink: 'light' },
  'mesh-ember': { set: 'mesh', name: 'Ember', focus: [0.55, 0.42], zoom: 2.2, banner: '45%', ink: 'light' },
  'mesh-night': { set: 'mesh', name: 'Night', focus: [0.76, 0.6], zoom: 2.2, banner: '62%', ink: 'light' },
  'mesh-sky': { set: 'mesh', name: 'Sky', focus: [0.42, 0.45], zoom: 2.2, banner: '35%', ink: 'dark' },
};
const SETS = [['natural', 'Natural'], ['halftone', 'Halftone'], ['mesh', 'Gradient']];
const SPACE_IDS = ['zitemaker', 'minecraft', 'startup', 'life'];
const STREAM_IDS = ['today', ...SPACE_IDS];

const PRIORITIES = {
  plugin: { when: 'next at 10:00', title: 'Fix the vanishing shop signs', space: 'minecraft', meta: 'VaultShop 2.4, about 90 min', first: 'Open ShopSignListener and read only the save method.' },
  reply: { when: '10 minutes', title: 'Reply to Nadia about the landing page', space: 'zitemaker', meta: '10 min, draft is ready', first: 'Read the draft once. Change one line if you must.' },
  gym: { when: 'this evening', title: 'Gym, push day', space: 'life', meta: '18:00, moved after your short night', first: 'Put your shoes by the door.' },
  pitch: { when: '30 minutes', title: 'Write down who the startup is for', space: 'startup', meta: '30 min, only if energy holds', first: 'One sentence. Ugly is fine.' },
  trace: { when: '10 minutes', title: 'Read the one stack trace', space: 'minecraft', meta: '10 min, no fixing required', first: 'Open the failing test output.' },
  walk: { when: 'whenever you’re up', title: 'Eat something, then walk for 15 minutes', space: 'life', meta: 'Counts as a win today', first: 'Stand up.' },
};
const PLAN = { low: ['trace', 'walk'], normal: ['plugin', 'reply', 'gym'], full: ['plugin', 'reply', 'gym', 'pitch'] };
const ENERGY = [
  { v: 'low', label: 'Low battery' },
  { v: 'normal', label: 'Normal' },
  { v: 'full', label: 'Full send' },
];
const ENERGY_LINE = {
  low: 'Low tank today. Two small things and nothing else.',
  normal: 'Short night. Three things, and the scary one goes first.',
  full: 'You’ve got fuel. Four things, and the scary one still goes first.',
};

const TIMELINE = [
  { at: 9.5, time: '09:30', title: 'Slow start', note: 'Coffee before X' },
  { at: 10, time: '10:00', title: 'Deep work on VaultShop', space: 'minecraft', note: '2 h 30' },
  { at: 12.5, time: '12:30', title: 'Lunch' },
  { at: 14, time: '14:00', title: 'Call with Nadia', space: 'zitemaker', note: '30 min' },
  { at: 15, time: '15:00', title: 'Review what the agents did' },
  { gym: true, at: 18, time: '18:00', title: 'Gym', space: 'life', note: 'Push day' },
  { at: 23.5, time: '23:30', title: 'Lights out', note: 'Last night was 01:20' },
];

const SIGNALS = [
  { id: 'ci', src: 'github', icon: 'github-logo', source: 'GitHub, vaultshop', time: '8 min', title: 'Tests failed on main', text: 'persistsSignsAfterRestart expected 4 signs, found 0', urgent: true },
  { id: 'ticket', src: 'discord', icon: 'discord-logo', source: 'Discord, #support', time: '31 min', title: '2 new tickets', text: '“my shop signs vanish after every restart??”', urgent: true },
  { id: 'nadia', src: 'gmail', icon: 'envelope-simple', source: 'Gmail, Nadia', time: '1 h', title: 'Can we move our call?', text: '“Would 4pm tomorrow work instead? Totally fine if not.”' },
  { id: 'invoice', src: 'zitemaker', icon: 'briefcase', source: 'Zitemaker dashboard', time: '3 h', title: 'Invoice 0042 was opened', text: 'Viewed twice, not paid yet' },
  { id: 'dentist', src: 'gmail', icon: 'calendar-blank', source: 'Calendar', time: '5 h', title: 'Dentist on Monday, 11:00', text: 'Added from your confirmation email' },
];

const MICRO = [
  { id: 'water', icon: 'drop', title: 'Refill your water', time: '1 min' },
  { id: 'answer', icon: 'chat-circle', title: 'Answer one Discord ticket', time: '2 min' },
  { id: 'drill', icon: 'brain', title: 'One question on Bukkit threads', time: '2 min' },
];

const BOARDS = {
  zitemaker: {
    cards: [
      { id: 'z1', col: 0, title: 'Landing page for Nadia’s studio', meta: 'Draft due Tue' },
      { id: 'z2', col: 0, title: 'Send December invoices', meta: '3 clients' },
      { id: 'z3', col: 1, title: 'Pricing page copy', meta: 'Waiting on you' },
      { id: 'z4', col: 2, title: 'Design system tokens', meta: 'Shipped Nov 30' },
    ],
    decisions: [['No more rushed fixed-price jobs', 'Decided 28 Nov, after the March overrun'], ['One revision round included', 'Decided 14 Nov']],
    people: [['Nadia', 'Prefers calls after 15:00. Replies fast on email.'], ['Rafi', 'Does illustration. Pay on delivery.']],
  },
  minecraft: {
    cards: [
      { id: 'm1', col: 0, title: 'Update the changelog', meta: 'VaultShop 2.4' },
      { id: 'm2', col: 0, title: 'Test on the 1.21 server', meta: '20 min' },
      { id: 'm3', col: 1, title: 'Signs vanish after restart', meta: '2 players reporting' },
      { id: 'm4', col: 2, title: 'Economy rounding fix', meta: 'Merged yesterday' },
    ],
    decisions: [['Drop 1.19 support in 3.0', 'Decided 21 Nov'], ['Free updates for all 2.x buyers', 'Decided 2 Oct']],
    people: [['Mika', 'Beta server owner. Best bug reports you get.'], ['Tom', 'Helps in #support on weekends.']],
  },
  startup: {
    cards: [
      { id: 's1', col: 0, title: 'Book conversation two', meta: 'Before Friday' },
      { id: 's2', col: 0, title: 'Write the five questions', meta: 'No pitching' },
      { id: 's3', col: 1, title: 'Notes from Sam’s call', meta: 'Half written' },
      { id: 's4', col: 2, title: 'Pick one audience', meta: 'Solo agency owners' },
    ],
    decisions: [['No code until five conversations', 'Decided 19 Nov'], ['Solo agency owners first', 'Decided 26 Nov']],
    people: [['Sam', 'Runs a two-person studio. Said “I’d pay for this” once.'], ['Priya', 'Intro to three more owners, if you ask.']],
  },
};
const COLUMNS = ['To do', 'Doing', 'Done'];

const SKILLS = [
  { id: 'threads', label: 'Threads', x: 96, y: 62, level: 4 },
  { id: 'locks', label: 'Locks', x: 330, y: 50, level: 3 },
  { id: 'scheduler', label: 'Bukkit scheduler', x: 196, y: 168, level: 2 },
  { id: 'async', label: 'Async events', x: 420, y: 184, level: 1 },
  { id: 'futures', label: 'CompletableFuture', x: 286, y: 286, level: 0 },
];
const EDGES = [['threads', 'scheduler'], ['locks', 'scheduler'], ['locks', 'async'], ['scheduler', 'futures'], ['async', 'futures']];
const DRILLS = {
  threads: ['Two threads add to the same ArrayList. What can go wrong?', 'What does add() change besides the element slot?', 'If both read size as 3, where do both write?'],
  locks: ['When would you pick a ReadWriteLock over synchronized?', 'How often are signs read compared with written?', 'Can two readers hold it at once? Why does that help?'],
  scheduler: ['Your async task writes the sign file. Which thread should read the world, and why?', 'Which thread is the Bukkit API safe to call from?', 'What does your task touch that the main thread also touches?'],
  async: ['An async chat event wants to teleport the player. What do you do?', 'Is teleport safe off the main thread?', 'How would you hand that one line back to the main thread?'],
  futures: ['What does thenApplyAsync change compared with thenApply?', 'Which thread runs the function in each case?', 'What if the future is already complete?'],
};

const BLOCKED = ['x.com', 'reddit.com', 'youtube.com/shorts', 'Adult sites', 'Steam', 'Minecraft launcher'];
const PRESETS = [{ v: '45', label: '45 min' }, { v: '120', label: '2 hours' }, { v: 'bed', label: 'Until bedtime' }];

const seed = () => ({
  today: [
    { id: 'a', who: 'liber', text: 'Morning. You were up until 01:20, so I kept today to three things.', time: '09:12' },
    { id: 'b', who: 'receipt', text: 'Moved gym from 17:00 to 18:00', effect: 'gym' },
    { id: 'c', who: 'user', text: 'ugh the sign bug is lowkey scaring me', time: '09:38' },
    { id: 'd', who: 'thought', secs: 4 },
    { id: 'e', who: 'liber', text: 'It’s probably one listener that saves too early. Want only the first five minutes of it?', chips: ['Shrink it', 'Not yet'] },
    { id: 'f', who: 'proposal', text: 'Add “Signs vanish after restart” to Minecraft', source: 'From a Discord message, so I’m asking first', status: 'open' },
  ],
  zitemaker: [
    { id: 'z-a', who: 'liber', text: 'Nadia asked to move the call. I drafted a reply. You’re the one who sends it.', time: '09:05' },
    { id: 'z-b', who: 'draft', to: 'Nadia', text: 'Hi Nadia, 4pm tomorrow works. I’ll bring the first landing page draft.', status: 'draft' },
  ],
  minecraft: [
    { id: 'm-a', who: 'liber', text: 'Tests are red on main, and it’s the same sign bug your players report. One bug, two alarms.', time: '09:01' },
    { id: 'm-b', who: 'block', kind: 'release' },
  ],
  startup: [
    { id: 's-a', who: 'liber', text: 'Five conversations before any code. You have one done. Who’s second?', time: 'Yesterday' },
    { id: 's-b', who: 'user', text: 'priya said she could intro me', time: 'Yesterday' },
    { id: 's-c', who: 'liber', text: 'Then the next step is one message to Priya. Two lines is enough.', time: 'Yesterday' },
  ],
  life: [
    { id: 'l-a', who: 'liber', text: 'Three short nights this week. Nothing to fix today, just an earlier lights out.', time: '08:50' },
    { id: 'l-b', who: 'block', kind: 'sleep' },
  ],
});

const SEED_LENGTH = Object.fromEntries(Object.entries(seed()).map(([k, v]) => [k, v.length]));

const S = {
  variant: 0,
  gymLater: true,
  room: 'today',
  energy: 'normal',
  done: new Set(),
  shrunk: new Set(),
  chats: seed(),
  draft: '',
  thinking: null,
  listening: false,
  drawer: true,
  popover: null,
  toast: null,
  spot: null,
  timer: null,
  signals: SIGNALS.map((s) => ({ ...s })),
  filter: 'all',
  cards: Object.fromEntries(Object.entries(BOARDS).map(([k, v]) => [k, v.cards.map((c) => ({ ...c }))])),
  checks: new Set(['r1']),
  skill: 'scheduler',
  attempts: [],
  revealed: false,
  answer: '',
  parked: ['That video on virtual threads', 'Pricing psychology thread'],
  park: '',
  journal: true,
  confirmForget: false,
  micro: new Set(),
  preset: '45',
  lock: null,
  tab: 'chat',
  sheet: null,
  agentStart: Date.now() - 192000,
};
