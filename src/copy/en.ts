/**
 * All user-facing text lives here so it's easy to review, translate, and scan
 * for words we never use (see src/safety/vocabulary.ts).
 * Use {app} for the instance's app name and {currency} for its coin name.
 */
export const copy = {
  common: {
    continue: "Continue",
    save: "Save",
    saving: "Saving…",
    saved: "Saved",
    cancel: "Cancel",
    back: "Back",
    signOut: "Sign out",
    loading: "Loading…",
    somethingWrong: "Something went wrong. Try again in a moment.",
    or: "or",
  },
  landing: {
    tagline: "Fantasy football for your group chat. Real stats, loud opinions, zero real money.",
    getStarted: "Start your SZN",
    signIn: "I already have an account",
    openApp: "Open the app",
    features: [
      { emoji: "🏆", title: "Your league, your rules", body: "ESPN-style defaults out of the box. Change the scoring, rosters, waivers and trades however your league wants." },
      { emoji: "⚡", title: "A draft room that slaps", body: "Live snake drafts with a pick clock, queue, autodraft and a grade for every team when it's over." },
      { emoji: "📈", title: "Receipts on everything", body: "Fraud watch, coach ratings, playoff chances, heat checks and trade receipts. Updated every week." },
      { emoji: "🪙", title: "Coin picks", body: "Call upsets with fake {currency}. No real money, ever. Just bragging rights." },
    ],
    footer: "Free and open source. No ads. No real money. 13+.",
  },
  ageGate: {
    title: "Let's get you set up",
    question: "When were you born?",
    month: "Month",
    year: "Year",
    why: "We ask so we can apply the right safety settings. We only keep your birth month and year.",
  },
  blocked: {
    title: "Sorry, you can't create an account right now",
    body: "Thanks for your interest. You can still ask a parent or guardian about other ways to follow the game.",
    home: "Back to start",
  },
  signup: {
    title: "Create your account",
    email: "Email",
    password: "Password",
    passwordHint: "At least 8 characters, with letters and numbers.",
    submit: "Create account",
    google: "Continue with Google",
    haveAccount: "Already have an account?",
    signInLink: "Sign in",
    checkEmailTitle: "Check your email",
    checkEmailBody: "We sent you a link to confirm your account. Open it on this device to finish signing up.",
    errors: {
      invalidEmail: "Enter a valid email address.",
      weakPassword: "Use at least 8 characters with letters and numbers.",
      ageRequired: "Please answer the birthday question first.",
      taken: "That email can't be used. Try signing in instead.",
    },
  },
  login: {
    title: "Welcome back",
    email: "Email",
    password: "Password",
    submit: "Sign in",
    google: "Continue with Google",
    forgot: "Forgot password?",
    noAccount: "New here?",
    signUpLink: "Create an account",
    errors: {
      invalid: "That email and password don't match.",
      unconfirmed: "Confirm your email first. Check your inbox for the link.",
    },
    /** Shown when an email or sign-in link couldn't finish signing someone in. */
    linkErrors: {
      confirmed: "Your email is confirmed. Sign in to continue.",
      expired: "That link has expired or was already used. Sign in, or ask for a new link.",
      reset_elsewhere: "Open the reset link in the same browser where you asked for it, or ask for a new one.",
      link: "That link didn't work. Try signing in.",
    },
  },
  forgot: {
    title: "Reset your password",
    body: "Enter your email and we'll send you a link to choose a new password.",
    submit: "Send reset link",
    sent: "If that email has an account, a reset link is on its way.",
  },
  resetPassword: {
    title: "Choose a new password",
    submit: "Update password",
    done: "Password updated.",
  },
  onboarding: {
    title: "Make it yours",
    subtitle: "This is how your league-mates will see you.",
    displayName: "Display name",
    displayNameHint: "2 to 24 characters. Use a nickname, not your full name.",
    avatar: "Pick an avatar",
    color: "Pick a color",
    submit: "Let's go",
    errors: {
      nameLength: "Display names are 2 to 24 characters.",
      nameBlocked: "That name isn't allowed. Try another one.",
      already: "You're already set up.",
    },
  },
  nav: {
    home: "Home",
    leagues: "Leagues",
    players: "Players",
    profile: "Profile",
    admin: "Admin",
  },
  home: {
    greeting: "Yo {name}",
    kicker: "It's your SZN",
    gameDay: "Game day",
    gameDayKicker: "Week {week}",
    draftSoon: "Draft day loading",
    draftSoonBody: "Nobody's drafted yet. Build your queue now so you're not panic-picking later.",
    toDraft: "Enter the draft room",
    emptyTitle: "No league, no SZN",
    emptyBody: "Start a league and drop the invite in the group chat, or join one with a link. Takes about a minute.",
    createLeague: "Create a league",
    installTitle: "Add {app} to your home screen",
    installBodyIos: "Tap the Share button, then \"Add to Home Screen\". You'll get notifications and a full-screen app.",
    installBody: "Install the app for a full-screen experience and notifications.",
    installButton: "Install",
  },
  profile: {
    title: "Your profile",
    quietHours: "Quiet hours",
    quietHoursHint: "No push notifications between these hours.",
    quietFrom: "From",
    quietTo: "To",
    quietOff: "Off",
    teenNote: "Quiet hours are on by default for players under 18. You can change them.",
    timeZone: "Time zone",
    theme: "Look",
    themes: { system: "Auto", light: "Light", dark: "Dark" },
  },
  admin: {
    title: "Instance settings",
    subtitle: "Only you can see this page because you created the first account on this instance.",
    branding: "Branding",
    appName: "App name",
    accent: "Accent color",
    logoUrl: "Logo URL",
    logoUrlHint: "Optional. A square image URL.",
    currencyName: "Coin name",
    currencyHint: "The name of the fake in-app currency, like Coins or Clout. It is never real money.",
    safety: "Safety",
    coinPicks: "Coin picks",
    coinPicksHint: "Let leagues turn on the fake-coin picks game.",
    ai: "AI recaps and roasts",
    aiHint: "Only works if the server has an Anthropic API key. Output is always kid-friendly.",
    photoUploads: "Photo uploads",
    photoUploadsHint: "Off by default. When off, people choose from built-in avatars and logos.",
    useDefault: "Leave blank to use the default.",
    dataSync: "NFL data sync",
    dataSyncEmpty: "No sync has run yet. See \"Turn on NFL data syncing\" in docs/SELF_HOSTING.md.",
  },
  setup: {
    title: "Almost there",
    body: "This instance isn't connected to a database yet. Copy .env.example to .env.local, add your Supabase keys, and restart the server. See docs/SELF_HOSTING.md.",
  },
  offline: {
    title: "You're offline",
    body: "Reconnect to see the latest scores. We'll pick up right where you left off.",
    retry: "Try again",
  },
  privacy: {
    title: "Privacy",
  },
} as const;

/** Replace {placeholders} in a copy string. */
export function fill(text: string, values: Record<string, string>): string {
  return text.replace(/\{(\w+)\}/g, (match, key: string) => values[key] ?? match);
}

export const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
] as const;
