# Nav cleanup: single login button, "Mer" menu, profile menu on mobile

## Why
With login enabled, the desktop nav wraps (logo + 8 links + Bli medlem + Skapa konto + Logga in),
and the mobile hamburger grows to ~15 items for signed-in users. The profile icon's dropdown is
hidden on mobile, so all account links currently live in the hamburger.

## Goals
- Desktop nav fits on one row from 768px up.
- Mobile hamburger holds content links only; account links live behind the profile icon.

## Non-goals
- No visual redesign, no new pages, no change to feature-flag semantics.

## Approaches considered
1. Merge buttons + "Mer" dropdown on small desktop (chosen).
2. Person icon for signed-out users holding Logga in / Skapa konto — rejected: less obvious to first-time visitors.
3. Raise hamburger breakpoint to 1280px — rejected as the primary fix: hides links on laptops. Kept as fallback (1024px) if 768px still wraps.

## Design
All in `src/components/layouts/Navigation.tsx`.

**Desktop**
- Signed out: only "Bli medlem" and "Logga in" buttons. "Skapa konto" button removed (login page already links to /skapakonto).
- 768–1279px (md to <xl): Bortaresor · Nyheter · Bortaguiden · Krönikor · "Mer ▾". Mer dropdown: Säsong för säsong, Forum, Sånger, Om oss.
- ≥1280px (xl): all 8 links inline, no Mer.
- Mer closes on link click and on outside click.

**Mobile**
- Profile icon opens the user menu on mobile too (Mina medlemskap, Mina bussresor, Konto, Admin, Logga ut).
- Removed from hamburger: those five account items, Logga in, Skapa konto.
- Hamburger keeps: Bli medlem, Hämta medlemskap, the 8 content links.
- Opening the hamburger closes the profile menu and vice versa.

## Builder's calls
- If the bar still wraps near 768px, raise the hamburger breakpoint to lg (1024px) rather than trimming more links.
- Verify in a browser at 375, 768, 1024, 1280px, signed out and signed in.
