# SKOption | Course portal

A two-course, self-hosted learning site adapted from the supplied secure-video project. Each course has one video. It includes public enquiries, manual enrolment, timed student access and one **Course management** screen for the lesson and course details.

[Read the illustrated setup, security and cost guide](docs/SKOption-Video-Guide.pdf)

![Public course page](docs/homepage.png)

## Try it locally

Use Node.js 24 LTS or newer and a current FFmpeg build with libx264, AAC and HLS support. On Windows, extract the ZIP and double-click **Start-SKOption.cmd**. Alternatively run these commands in the project directory.

```sh
npm ci --ignore-scripts
npm run setup
npm start
```

Open **http://localhost:3000**. The first setup prints a random password for **Webadmin** once. Save it privately. There are no starter student accounts, fixed passwords, live videos or subscriptions. A repeat setup keeps the current password. To rotate it and close all administrator sessions, use `npm run setup -- --reset` from the server console. An operator can supply `INITIAL_ADMIN_PASSWORD` (12–128 characters) for setup only through a secure environment.

Use the exact origin shown by the server. The sign-in form checks the browser origin on every POST. Run only one server on the data directory.

## Run a course

1. Sign in as Webadmin. Under **Course management**, edit both sample titles, descriptions and whole-rupee fees. Save changes before uploading. A blank fee shows “Fee on enquiry”.
2. Upload one authorised MP4 per course, up to 2 GiB each, one at a time. Keep the page open through encoding. A successful upload clears previous progress for that course and puts the new lesson in draft. A failed encode leaves the last working asset in place. Under **My courses**, preview it, close the player, then tick **Publish lesson** and save under **Course management**.
3. A visitor submits the contact form for the selected course. **Enquiries** shows contact details and allows a follow-up note. Verify the identity, course and payment outside the portal before granting. The portal records the amount and approval time. It never charges a card or sends an email.
4. For a new student enter a custom password or let the portal generate one. Share it privately after verifying the contact, since it appears once. An existing student keeps their original credentials for the second course. Repeated approvals cannot extend a current entitlement.
5. Access starts at the following midnight in India and lasts 30 calendar days. Each course has a separate end date. Granting a draft also starts the clock, so publish first. Expired lessons stay listed but cannot be opened. New access after expiry requires a new enquiry.
6. **Students** shows student IDs, total sign-ins and last login. Revoke one course or reset a student's password, which invalidates all that student's sessions. Students see their own last ten sign-ins, total, course dates and last saved local playback position.

## What is protected

- `db.js` uses SQLite for users, enquiries, grants, sessions, playback leases, progress and login history. Passwords use salted scrypt. Session and playback tokens are stored as hashes. The seven-day session cookie is HTTP-only, SameSite Strict and Secure for HTTPS origins. Login and form submissions have rate limits.
- `server.js` checks the administrator role on the server. A third browser session signs out the oldest. This is a limit on active logins, not a hardware fingerprint or permanent device registration.
- `scripts/encrypt.js` converts the MP4 into AES-128 HLS at up to 720p with approximately six-second segments. Originals are removed after conversion. Keep your own original copies securely. Old encrypted versions remain private on disk for operator review and cleanup.
- `video.js` checks a random playback ticket, the session, publication state, enrolment and time window before serving each local manifest, key or segment. A ticket lasts at most two hours. One open player per account sends a heartbeat every 15 seconds and releases its lease on close or after 45 seconds of inactivity. A paused player still holds the lease. Buffered frames can continue briefly. Reopen the player after a timeout.
- `public/player.js` displays a moving account ID, masked email and last four phone digits. The label discourages sharing and may identify an account. A browser overlay can be removed, obscured or cropped. It does not prove who made a recording.
- **Local HLS does not block screen capture or guarantee download prevention.** A legitimate browser receives playable data. Browser inspection remains available. No software prevents external camera recording.

## Optional managed DRM

No provider is enabled by default. The optional VdoCipher code from the starting project is independent of local uploads. To use it, upload directly to the provider, review its privacy terms, set `VDOCIPHER_API_SECRET` on the server and restart. Enter the provider's video ID for that course and publish. A provider ID takes priority over local content. Removing it may reselect an older local lesson. Uploading a new local video clears the provider ID.

A server-side [OTP request](https://www.vdocipher.com/docs/server/playbackauth/otp/) asks the provider to draw a moving, masked identifier. This sends that label to the provider. The site checks access before requesting a 120-second start token. Failures do not silently switch to local HLS. The provider controls issued playback sessions, device rules, marking and revocation. Configure domain restrictions and concurrency policies with the provider. The portal heartbeat closes a cooperative embed but cannot independently revoke an issued licence. Local resume tracking applies to HLS only. No paid credentials or DRM-capable devices were tested. The mobile folder contains reference snippets from the source ZIP, not a shipped app.

## Hosting and maintenance

This version needs a persistent server with Node.js and FFmpeg. SQLite replaces the previous hosted database proposal for this build. It will not run unchanged in a static host or Workers deployment. See [.env.example](.env.example).

- Run as an unprivileged service with `NODE_ENV=production`, `APP_ORIGIN=https://your-domain.example` (exact origin, no trailing slash), `HOST=127.0.0.1` and a private, persistent `DATA_DIR` outside the site. Set the same directory for setup and runtime. Change the domain before use. Set `TRUST_PROXY=loopback` only behind a local reverse proxy that overwrites forwarding headers.
- Send all requests through HTTPS, with path and origin preserved. Never expose `private/`, the SQLite files, encryption keys, test results or environment files. Do not cache API or media responses or record cookies, query strings, request bodies or passwords in logs. Restrict file permissions. Keep FFmpeg patched and isolate transcoding from other services.
- Allow uploads up to 2 GiB with sufficient request and upstream timeouts for processing. The Node upload request limit is one hour, plus up to three hours for encoding. [Cloudflare Free proxy](https://developers.cloudflare.com/workers/platform/limits/) limits requests to 100 MB, so the current single-request uploader needs a suitable HTTPS origin for a 700 MB MP4.
- Size disk space for input, output, previous versions and backups. Back up the database consistently with SQLite backup tools and separately protect the media directory and keys. Practise restoration. Define retention, privacy and deletion procedures for contacts, login history and unused assets before collecting real enquiries. Configure monitoring and edge rate limiting. Test a complete large upload and playback on real devices before launch.
- Public course copy is illustrative. Replace it and confirm support contacts, consent wording and payment policies before launch. No checkout, email automation, trading tools or takedown service is included.

## Verification

`npm test` runs server integration tests with temporary SQLite databases, synthetic users, a generated test MP4 and a mock DRM endpoint. `npm run test:browser` needs a local Microsoft Edge installation (or set `TEST_CHANNEL=chrome` for Chrome), FFmpeg on PATH and port 38226 free. It runs a clean, isolated enrolment, upload and playback flow and writes screenshots to ignored `test-results/`. Tests never require your own account or provider credentials.
