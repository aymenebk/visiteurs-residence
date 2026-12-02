// Metro inlines `process.env.EXPO_PUBLIC_*`; this is the only part of `process` the package uses.
declare const process: { env: Record<string, string | undefined> };
