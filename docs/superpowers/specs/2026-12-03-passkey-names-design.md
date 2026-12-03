# Passkey names on /konto — design

Date: 2026-12-03
Status: Proposed

## Route

The account page moves from `/profil` to `/konto` (file `src/pages/konto.tsx`, nav label
"Konto"), with a permanent redirect from `/profil` so old links keep working.

## Problem

`/konto` (formerly `/profil`) lists every passkey as "Passkey" with a "Ta bort" button, because `addPasskey()` is
called without a name. With two or more passkeys you can't tell which one to remove. Browsers
never expose the real device name, so the best default is browser + operating system.

## Approach

Give new passkeys a default name, show more about each passkey, and let the user rename them.

### Default name

A pure helper `deviceName()` in `src/utils/` builds "{browser} på {device}", e.g.
"Safari på iPhone", "Chrome på Windows".

- Input: `navigator.userAgentData` when present (Chromium), else the user-agent string.
- Browsers, checked in this order: Edge, Samsung Internet, Opera, Firefox, Chrome, Safari.
- Devices: iPhone, iPad, Android, Windows, Mac, Linux, ChromeOS. An iPad that reports a Mac
  user agent (`maxTouchPoints > 1`) counts as iPad.
- Fallback: the browser alone, else "Passkey".
- No new dependency.

The `Passkeys` component in `src/pages/konto.tsx` passes it as
`authClient.passkey.addPasskey({ name: deviceName() })`.

### Row layout

```
🔑  Safari på iPhone                      [Byt namn] [Ta bort]
    iCloud-nyckelring · Tillagd 3 dec 2026 · Synkas mellan enheter
```

- Title: `name`, else the provider name from the AAGUID, else "Passkey".
- Second line, parts joined by " · ", each left out when unknown:
  - provider name, unless it is already the title;
  - "Tillagd {d MMM yyyy}" (date-fns, Swedish locale is set globally);
  - "Synkas mellan enheter" when `backedUp`.
- Key icon on the left. The buttons stack under the text on narrow screens.

Provider name comes from a local copy, in `src/utils/passkeys.ts`, of `commonAuthenticatorNames`
in `@better-auth/passkey` (about 14 AAGUIDs such as Google Password Manager, Windows Hello,
1Password). Importing `getAuthenticatorName` from the package root put the plugin's server
endpoints in the browser bundle (seen in `pnpm build`), so the map is copied and a test keeps it
equal to the package's. Apple sends an all-zero AAGUID, so iPhone and Mac passkeys get no
provider name.

### Rename

- "Byt namn" turns the title into a text field with "Spara" and "Avbryt".
- Enter saves, Escape cancels.
- The name is trimmed and must be 1–50 characters.
- Saves with `authClient.passkey.updatePasskey({ id, name })`, then refetches the list.
- Errors show a toast, like the rest of the page.

## Tests

Vitest unit tests in `test/` (`test/**/*.test.ts`):

- `deviceName()` over real user-agent strings (and `userAgentData`), including the iPad-as-Mac
  case and the fallbacks.
- The title / second-line helper.

## Non-goals

- Last-used time (not stored).
- Changes to sign-in.
