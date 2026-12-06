# Nav Cleanup Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Stop the desktop nav from wrapping and shorten the mobile hamburger by moving account links behind the profile icon.

**Architecture:** All UI changes stay in `src/components/layouts/Navigation.tsx`. Nav links move into two shared arrays (primary, "Mer") rendered by both desktop and mobile, so the two lists cannot drift. A small `useClickOutside` hook closes the Mer and profile dropdowns.

**Tech Stack:** Next.js 15 Pages Router, React, Tailwind CSS.

**Spec:** `docs/superpowers/specs/2026-12-05-nav-cleanup-design.md`

## Global Constraints

- All UI copy in Swedish, exactly: "Mer", "Logga in", "Bli medlem", "Hämta medlemskap", existing link labels unchanged.
- "Mer" dropdown shows at md to <xl (768–1279px); at xl (≥1280px) all 8 links inline.
- Mer contents, in order: Säsong för säsong, Forum, Sånger, Om oss.
- No "Skapa konto" anywhere in the nav (login page already links to `/skapakonto`).
- Feature-flag gating of every existing item stays as it is today.
- No new dependencies.

## Review Focus

The repo's vitest suite is node-only and DB-backed with no component testing setup; adding jsdom + testing-library for one component is out of proportion. Verification is by browser at fixed widths (Task 3). These are the cases most likely to bite and must each be checked there:

1. Width 768–1023px, signed out, memberships on: does logo + 4 links + Mer + Bli medlem + Logga in fit one row? If not, raise the hamburger breakpoint to lg (spec's builder call).
2. Profile menu on a 375px phone: dropdown fully on-screen (not clipped off the left edge), tappable, closes on outside tap.
3. Opening the hamburger while the profile menu is open (and vice versa) closes the other.
4. Mer dropdown: clicking a link inside navigates *and* closes; external links (Forum, Sånger) open in a new tab.
5. Signed-in non-member on mobile: "Bli medlem" still reachable (hamburger), "Mina medlemskap" in profile menu.

---

### Task 1: Shared link arrays, single login button, "Mer" dropdown (desktop)

**Files:**
- Create: `src/hooks/useClickOutside.ts`
- Modify: `src/components/layouts/Navigation.tsx`

**Interfaces:**
- Produces: `useClickOutside(ref: RefObject<HTMLElement | null>, onOutside: () => void): void` — registers a `mousedown` listener on `document` and calls `onOutside` when the target is outside `ref.current` (same pattern as `GameMultiSelect.tsx:27-35`). Also used by Task 2.
- Produces (module-local in Navigation.tsx): `type NavLink = { href: string; label: string; external?: boolean; show?: boolean }`, `primaryLinks: NavLink[]` (Bortaresor `show: featureFlags.ENABLE_AWAYGAMES`, Nyheter, Bortaguiden, Krönikor), `moreLinks: NavLink[]` (Säsong för säsong, Forum `external`, Sånger `external`, Om oss). External links render with `target="_blank"`.

- [ ] **Step 1:** Create `useClickOutside` in `src/hooks/useClickOutside.ts`.
- [ ] **Step 2:** In Navigation.tsx, replace the 8 hard-coded desktop links with `primaryLinks` + `moreLinks`. At xl: render all of them inline. Below xl (md–xl): render `primaryLinks` inline plus a `MoreMenu` component — a "Mer ▾" button toggling a dropdown (styled like `UserMenu`: `bg-gray-700`, rounded, shadow) listing `moreLinks`; closes on link click and via `useClickOutside`. Use `hidden md:flex xl:hidden` / `hidden xl:flex` to switch.
- [ ] **Step 3:** Remove the desktop "Skapa konto" button. Keep "Bli medlem" and "Logga in".
- [ ] **Step 4:** Run `pnpm exec tsc --noEmit && pnpm lint`. Expected: no errors in changed files.
- [ ] **Step 5:** Commit: `git add src/hooks/useClickOutside.ts src/components/layouts/Navigation.tsx && git commit -m "Nav: single login button and Mer menu on small desktop"`

**Builder's call (flag to reviewer):** desktop today shows Bortaresor even when `ENABLE_AWAYGAMES` is off, mobile hides it; the shared array applies the flag on both. Flag is `true` in Production, so no visible change there.

### Task 2: Profile menu on mobile, trimmed hamburger

**Files:**
- Modify: `src/components/layouts/Navigation.tsx`

**Interfaces:**
- Consumes: `useClickOutside` (Task 1); `primaryLinks`, `moreLinks` (Task 1).

- [ ] **Step 1:** `UserMenu`: drop `hidden md:block` so it shows on all widths; make links call an `onNavigate` prop that closes the menu. Ensure it stays on-screen at 375px (right-anchored, fixed width e.g. `w-56`).
- [ ] **Step 2:** Close the profile menu on outside click with `useClickOutside` on the avatar wrapper. Replace the clickable `<div>`/`<p>` for avatar and "Logga ut" with `<button type="button">` for keyboard/tap accessibility.
- [ ] **Step 3:** Hamburger list becomes: Bli medlem (existing condition), Hämta medlemskap, then `primaryLinks` + `moreLinks`. Delete from it: Logga in, Skapa konto, Mina medlemskap, Admin, Mina bussresor, Konto, Logga ut.
- [ ] **Step 4:** Opening the hamburger sets the profile menu closed, and opening the profile menu sets the hamburger closed.
- [ ] **Step 5:** Run `pnpm exec tsc --noEmit && pnpm lint`. Expected: no errors.
- [ ] **Step 6:** Commit: `git commit -am "Nav: account links in profile menu on mobile"`

### Task 3: Browser verification and breakpoint check

**Files:**
- Modify (only if needed): `src/components/layouts/Navigation.tsx`

- [ ] **Step 1:** Start the dev server (`pnpm dev`, with the local MariaDB from docker-compose if signed-in states need it).
- [ ] **Step 2:** Signed out, check widths 375, 768, 1024, 1279, 1280, 1440: nav is a single row on desktop widths; Mer appears below 1280, disappears at 1280+. Screenshot each.
- [ ] **Step 3:** Signed in (admin and non-admin), check 375 and 1024: profile menu opens, contents per spec, closes on outside click; hamburger has no account items. Walk through Review Focus items 1–5.
- [ ] **Step 4:** If any desktop width wraps at md, change the nav's `md:` breakpoints to `lg:` (hamburger below 1024px), re-check, commit: `git commit -am "Nav: hamburger below lg to avoid wrapping"`.
