# Event Ticket Booking System

A full-stack ticket-booking assessment solution: a JWT-protected Express API backed by SQLite and a responsive React/Vite single-page app.

The frontend uses Tailwind utilities alongside the existing custom CSS design system.

## Application preview

The TicketView sign-in screen:

![TicketView sign-in screen](docs/ticketview-login.png)

## What it supports

- Registration and login with JWT authentication.
- Admin-only creation, editing, deletion, and seat additions for events.
- Upcoming-event listing and name/venue/category/date/price searching.
- Atomic bookings that reduce availability, reject invalid quantities, and prevent bookings for past events.
- Personal booking history and cancellation before an event begins; cancellation restores seats and cannot be repeated.
- Admins can configure a row-based seating layout with independently priced tiers for an event before bookings exist. Users can select available seats, and cancelling releases them. Events without a layout continue to support quantity-based booking.
- A responsive React dashboard for browsing, booking, and cancelling.

## Project structure

```text
server/             API routes, SQLite setup, email delivery and event search
src/                React interface and styles
test/               API and business-rule tests
docs/               Application screenshots
.github/workflows/  Automated test and build workflow
```

The API uses SQLite for persistent local storage, bcrypt for password hashing, and JWTs for authenticated requests. Booking and cancellation update ticket availability in database transactions. The React frontend communicates with the API through HTTP.

## Run locally

Requires Node.js 20+.

Registration requires SMTP settings in `.env`: `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, and `SMTP_FROM`. Set `SMTP_SECURE=true` for an implicit TLS connection (normally port 465). Use credentials from your email provider; never commit them. Existing accounts can still log in. Restart the API after changing `.env`.

```powershell
npm install
Copy-Item .env.example .env
npm run seed
npm run start
```

In another terminal:

```powershell
npm run web
```

Open `http://localhost:5173`. The API runs at `http://localhost:8000`.

The development seed account is `admin@evently.local` with password `ChangeMe123!`. Change or remove this account before deployment.

## Tests

```powershell
npm test
```

The tests cover duplicate registration, admin authorization, unique event codes, ticket-count and capacity validation, inventory reduction, and inventory restoration on cancellation.

GitHub Actions runs `npm ci`, `npm test`, and `npm run build` on every push and pull request to `main`.

See [TEST_REPORT.md](TEST_REPORT.md) for the latest verified result and covered business rules.

The date-only event search boundary was developed with a recorded red–green–refactor cycle: `599df29` adds the failing test, `480ddac` implements the fix, and `f779b87` extracts the date conversion helper. Earlier functionality was included in the initial commit, so its test-first sequence is not visible in the repository history.

## API overview

| Method | Route | Access |
| --- | --- | --- |
| POST | `/api/auth/register`, `/api/auth/login` | Public |
| POST | `/api/auth/verify-email` | Public |
| GET | `/api/events`, `/api/events/search` | Authenticated |
| POST | `/api/events` | Admin |
| PUT/DELETE | `/api/events/:id` | Admin |
| POST | `/api/events/:id/add-seats` | Admin |
| GET/PUT | `/api/events/:id/seating` | Authenticated / Admin |
| POST | `/api/events/:id/book` | Authenticated |
| GET | `/api/bookings/me` | Authenticated |
| POST | `/api/bookings/:id/cancel` | Booking owner |

Send `Authorization: Bearer <token>` for authenticated routes. Prices are currently represented as whole rupees throughout the UI and API.

## My AI Usage

I used OpenAI Codex to help plan the project structure, write implementation drafts, and produce automated tests. I reviewed the generated code, ran the test suite, and adjusted it for the stated booking rules. AI assistance was useful for accelerating scaffolding, but the author remains responsible for validating correctness, security, and the final submission.

The assessment requires an unedited export of every AI conversation used for the work. Put genuine exports or public share links in `prompts/`; do not replace them with summaries or fabricated transcripts. Redact only credentials, personal information, and local file paths where necessary.

## Production notes

Set a strong `JWT_SECRET`, restrict CORS to the deployed frontend origin, use HTTPS, and migrate SQLite to PostgreSQL for multi-instance deployment. The booking and cancellation handlers use transactions so seats and booking records stay consistent.
