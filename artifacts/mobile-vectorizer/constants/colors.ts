/**
 * Design tokens synced from the sibling web artifact (artifacts/vectorizer/src/index.css).
 * Deep Slate / Charcoal theme with orange primary accent — identical to the web app palette.
 */

const colors = {
  dark: {
    // Legacy aliases
    text: '#dde7f0',
    tint: '#ff8d00',

    // Core surfaces
    background: '#030711',   // hsl(224 71% 4%)
    foreground: '#dde7f0',   // hsl(213 31% 91%)

    // Cards / elevated surfaces
    card: '#090e1a',          // hsl(222 47% 7%)
    cardForeground: '#dde7f0',

    // Primary action — Brand Orange
    primary: '#ff8d00',       // hsl(33 100% 50%)
    primaryForeground: '#ffffff',

    // Secondary / muted interactive surfaces
    secondary: '#0f2648',     // hsl(216 34% 17%)
    secondaryForeground: '#ffffff',

    // Muted (dividers, placeholders)
    muted: '#0f2648',         // hsl(216 34% 17%)
    mutedForeground: '#94a3b8', // hsl(215 20.2% 65.1%)

    // Accent highlights
    accent: '#0f2648',
    accentForeground: '#ffffff',

    // Destructive
    destructive: '#ef4343',   // hsl(0 84% 60%)
    destructiveForeground: '#ffffff',

    // Success
    success: '#24c67b',       // hsl(152 69% 46%)
    successForeground: '#ffffff',

    // Borders / inputs
    border: '#0f2648',
    input: '#0f2648',
  },

  // Border radius (px) — matches web --radius: 0.5rem = 8px
  radius: 8,
};

// The app always uses dark mode to match the web app
export default { light: colors.dark, dark: colors.dark, radius: colors.radius };
