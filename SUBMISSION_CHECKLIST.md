# Assessment submission checklist

- [x] Fresh Git repository and public GitHub remote.
- [x] Automated API tests, build and test report.
- [x] Restore the venue, end-date and price filters in the redesigned frontend. Date inputs are converted to local-day boundaries.
- [x] Remove the unsupported admin revenue estimate. The current API does not provide overall revenue or booking analytics.
- [x] Verify booking, cancellation, and admin creation/editing in the redesigned UI.
- [ ] Verify browser-based event deletion and remaining mobile screens.
- [x] Add a screenshot of the running sign-in screen to the README.
- [ ] Add dashboard and booking screenshots to the README.
- [ ] Export every AI conversation used for this assessment into `prompts/` in its original format (or provide public share links). Redact only the permitted sensitive information.
- [ ] Update the README's AI usage section with your own accurate account and reflection.
- [x] Add Tailwind to the React frontend alongside the existing custom CSS.
- [x] Document the genuine date-boundary red–green–refactor cycle and the limitations of the initial commit history.
- [ ] Verify real OTP inbox delivery after restarting the backend with SMTP settings.
- [ ] Optional: deploy the app and add the live link. SQLite requires durable storage; a host with an ephemeral filesystem will lose data after restarts.
- [ ] Verify the final GitHub Actions run and submit the repository link.
