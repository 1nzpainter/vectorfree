// Dynamic Expo config — runs at build time (and dev time) so env vars are
// available even in production EAS bundles where EXPO_PUBLIC_* vars must be
// present during the build step, not at runtime.
//
// Usage with EAS: set CLERK_PUBLISHABLE_KEY as a secret/env in eas.json or
// the EAS dashboard; it will be baked into `Constants.expoConfig.extra`.

/** @param {{ config: import('@expo/config-types').ExpoConfig }} ctx */
module.exports = ({ config }) => ({
  ...config,
  extra: {
    ...config.extra,
    // Prefer CLERK_PUBLISHABLE_KEY (the canonical secret name) so the same
    // secret works for both the API server and mobile builds.
    clerkPublishableKey:
      process.env.CLERK_PUBLISHABLE_KEY ||
      process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY ||
      '',
  },
});
