# Test Report

## Verification command

```powershell
npm test
npm run build
```

## Latest local result

Verified on 12 December 2026.

| Check | Result |
| --- | --- |
| API test cases | 9 passed, 0 failed |
| Cancelled/skipped tests | 0 |
| Frontend production build | Passed |
| Browser smoke test | Passed |

## Covered business rules

- Duplicate accounts are rejected.
- Only administrators can create and manage events.
- Event codes are unique.
- Invalid or over-capacity ticket quantities are rejected without changing availability.
- Booking reduces inventory; cancellation restores it and cannot be repeated.
- Only the booking owner can cancel, and booking or cancellation is rejected after an event starts.
- Registration requires a valid, unused email verification code (using a test mail sender).
- Administrators can update events, add seats, and delete events.
- Event searches filter by venue, category, and price.
- Date-only event searches include the complete selected UTC end date.

## TDD example

The date-only search boundary was developed in three commits: `599df29` adds the failing test (red), `480ddac` fixes the behavior (green), and `f779b87` extracts the boundary helper (refactor). The initial project commit does not demonstrate this sequence.

## Continuous verification

The GitHub Actions workflow repeats dependency installation, the API test suite, and the production frontend build on every push and pull request to `main`.

## Manual browser smoke test

The API and Vite frontend were started locally on 12 December 2026. A new account was registered through the browser UI, authenticated successfully, and received the upcoming seeded event list. This confirms that the frontend can reach the live API rather than only passing isolated API tests.

After the redesign, a local admin account was used to verify sign-in, the booking dialog and quantity calculation, booking confirmation, the ticket wallet, cancellation, and event creation and editing in the admin form. Editing preserved the selected local event time. The test booking was cancelled, restoring its seats; the temporary test event was removed through the API. The admin dashboard was also inspected at a 390-pixel mobile viewport. Browser-based deletion, other mobile screens, and real SMTP delivery remain unverified in this smoke test.
