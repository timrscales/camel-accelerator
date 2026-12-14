# Camel Accelerator Tracker

Weekly founder tracker for the Camel Accelerator at Campbell University. Founders keep a weekly entry (win / challenge / goal, PULL statement, One Metric That Matters), log customer conversations with a PULL scorecard, and can run optional short tests with a kill line. Program staff see every company.

Adapted from the Duke New Ventures Tracker (`timrscales/new-ventures-tracker`). Table names match that project so fixes can be ported between the two: in the database a company is a row in `teams`, and a founder is a `members` row with role `founder`.

## How it's built

- **Site:** static files (`index.html`, `style.css`, `app.js`) served by GitHub Pages from the `main` branch.
- **Data and logins:** Supabase project "Camel Accelerator Tracker" (`klsjyonuqubirepwtlxz`). Founders see only their own company; staff see every company. This is enforced by row-level security in the database, not by the page code, so the publishable key in `app.js` is safe to publish.
- **Schema:** `supabase/migrations/`, applied in filename order.
- **Accounts:** staff add founders on the Roster page (`email, name, company`). Each gets a temporary password, shown once, and must choose their own at first sign-in. The database clears the "must change password" flag only when the password actually changes. Staff reset forgotten passwords from the same page. Account actions run in the `admin` edge function (`supabase/functions/admin`, deployed with JWT verification off because it checks the caller itself).
- **First staff account:** open the site with `#setup` on the end of the address. It works once, for the owner's email only, and shows a temporary password.

## Weekly rhythm

- The first Wednesday workshop is Week 0: founders write their starting PULL statement.
- Week 1 starts the Thursday after it (set on the Program settings page). Each week runs Thursday through the next Wednesday workshop.
- The weekly entry is due Tuesday at 11:59pm. A week locks for founders at the end of its Wednesday workshop day (Eastern). The starting statement stays open until Week 1's workshop. Staff can always edit.
- Defaults: 10 weeks, 2 target-customer conversations per week. Both are editable in Program settings.
- Tests are optional, at most one per week. A conversation test needs at least 3 conversations.
- Unit economics is optional.

## Changing the schema

Add a new numbered file in `supabase/migrations/` and apply it to the Supabase project. Don't edit files that have already been applied.
