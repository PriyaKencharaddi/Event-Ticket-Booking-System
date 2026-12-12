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
| API test cases | 6 passed, 0 failed |
| Cancelled/skipped tests | 0 |
| Frontend production build | Passed |

## Covered business rules

- Duplicate accounts are rejected.
- Only administrators can create and manage events.
- Event codes are unique.
- Invalid or over-capacity ticket quantities are rejected without changing availability.
- Booking reduces inventory; cancellation restores it and cannot be repeated.
- Administrators can update events, add seats, and delete events.
- Event searches filter by venue, category, and price.

## Continuous verification

The GitHub Actions workflow repeats dependency installation, the API test suite, and the production frontend build on every push and pull request to `main`.
