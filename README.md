# DevBridge

**A collaboration-first developer networking API.** DevBridge helps developers discover people they can build with through technical skills, complementary skills, collaboration goals, availability, and project interests. Each suggestion includes an explainable compatibility score and reasons.

This repository contains the backend REST API, built with Node.js, Express, MongoDB, and Mongoose.

## Features

- Signup, login, and logout with cookie-based JWT authentication.
- Private profile viewing, validated profile editing, and password changes.
- Developer discovery with pagination, filters, and explainable matching scores.
- Connection requests, skip actions, and recipient-only accept/reject reviews.
- Received-request and accepted-connection lists.
- Account deletion with related connection activity cleanup.
- Password hashing, environment-based secrets, safe user serialization, and baseline HTTP security headers.
- Exact-origin CORS policy with browser Origin validation for state-changing requests.
- Process-local rate limiting for signup and login.

## Tech stack

- Node.js 20.19+
- Express 5
- MongoDB and Mongoose
- JSON Web Tokens and HTTP-only cookies
- bcrypt and validator
- Node.js built-in test runner

## Getting started

1. Install Node.js 20.19+ and MongoDB (local or Atlas).
2. Clone and install dependencies:

   ```bash
   git clone https://github.com/sujeetv-125/devTinderv.git
   cd devTinderv
   npm ci
   ```

3. Create your local environment file:

   ```bash
   cp .env.example .env
   ```

4. Set `MONGODB_URI` and a random `JWT_SECRET` of at least 32 characters in `.env`. Never commit `.env`.
5. If a browser frontend calls the API, set `FRONTEND_ORIGINS` to its exact origin (or comma-separated origins), for example `http://localhost:5173`. Do not include a path or trailing slash.
6. Start the API:

   ```bash
   npm run dev
   ```

The default port is `7777`. Use `GET /health` to check process availability.

Generate a JWT secret locally:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

## Environment variables

| Variable | Required | Description |
|---|---|---|
| `MONGODB_URI` | Yes | MongoDB connection string |
| `JWT_SECRET` | Yes | Random secret with at least 32 characters |
| `PORT` | No | Defaults to `7777` |
| `NODE_ENV` | No | Set to `production` when deployed |
| `FRONTEND_ORIGINS` | Browser use | Comma-separated exact HTTP(S) origins; no wildcard, path, or trailing slash |

Browser requests carrying an unlisted `Origin` are rejected. Requests without an `Origin` header remain usable for command-line and server-to-server clients. Credentialed browser requests must use `credentials: "include"`.

## API reference

All endpoints are available under `/api/v1`. Root-level aliases are temporarily retained for compatibility with the original project.

### Authentication

| Method | Endpoint | Description |
|---|---|---|
| POST | `/api/v1/signup` | Create an account |
| POST | `/api/v1/login` | Log in and set an HTTP-only cookie |
| POST | `/api/v1/logout` | Clear the session cookie |

Signup request:

```json
{
  "firstName": "Aarav",
  "lastName": "Sharma",
  "emailId": "aarav@example.com",
  "password": "Use-A-Strong-Password-123!"
}
```

### Profile

| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/v1/profile/view` | View your profile |
| PATCH | `/api/v1/profile/edit` | Update allowed profile fields |
| PATCH | `/api/v1/profile/password` | Change your password |

Supported profile fields: `firstName`, `lastName`, `photoUrl`, `about`, `skills`, `skillsWanted`, `lookingFor`, `availability`, and `preferredProjects`.

### Developer discovery

| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/v1/feed` | Discover compatible developers |

Query parameters: `page`, `limit` (maximum 30), `skill`, `lookingFor`, and `availability`.

Each result includes `compatibilityScore` (0–100) and `matchReasons`. This is a deterministic heuristic, not a machine-learning prediction.

### Connections

| Method | Endpoint | Description |
|---|---|---|
| POST | `/api/v1/request/send/:status/:toUserId` | Send interest or skip a developer |
| PATCH | `/api/v1/request/review/:status/:requestId` | Accept or reject a received request |
| GET | `/api/v1/user/requests/received` | List pending incoming requests |
| GET | `/api/v1/user/connections` | List accepted connections |

Send status must be `interested` or `ignored`. Review status must be `accepted` or `rejected`. Only the recipient can review a pending request.

### Account

| Method | Endpoint | Description |
|---|---|---|
| DELETE | `/api/v1/users` | Delete your account and connection activity |

## Matching approach

The explainable compatibility score uses these weights:

```text
score = 0.40 × skill compatibility
      + 0.35 × collaboration-goal overlap
      + 0.15 × availability match
      + 0.10 × project-interest overlap
```

Skill compatibility is the stronger of shared-skill overlap and complementary-skill coverage. Each component is normalized from 0 to 1; the final score is an integer from 0 to 100. Match reasons describe the dimensions that contributed.

## Security notes and deployment limitations

- Passwords are hashed with bcrypt and excluded from normal model queries and JSON responses.
- Database credentials and JWT secrets are read from environment variables.
- Authentication cookies are HTTP-only, use `SameSite=Strict`, and use `Secure` in production.
- Profile updates use an explicit field allowlist and schema validation.
- Connection actions prevent self-interactions and duplicate interactions in either direction.
- Exact-origin CORS and Origin checks protect browser state-changing requests. This is not a replacement for reviewing the deployment's cookie, HTTPS, and frontend architecture.
- Signup and login are limited to 10 attempts per IP per 15-minute window in each Node.js process. This in-memory limiter is a basic abuse control, not a distributed production limiter; use Redis or an API gateway for multi-instance deployments.
- Do not enable Express proxy trust broadly. Configure only the known reverse-proxy hops before relying on client IP rate limiting.
- Serve the API only over HTTPS and configure the correct trusted proxy settings before relying on secure cookies or HSTS.
- Review cookie settings if the frontend and API are hosted on different sites; `SameSite=Strict` may prevent the browser from sending the session cookie.
- Add monitoring, backups, and integration tests against an isolated MongoDB database.
- Credentials that have ever been committed to a public repository must be rotated. Removing them from the latest commit does not remove them from Git history. Rotate the MongoDB database user's password and JWT secret before using this code.

## Validation

Run the test suite:

```bash
npm test
```

Unit tests cover matching, signup/profile validation, health/security headers, CORS preflight, rejection of unlisted origins, login rate limiting, and JSON 404 handling. MongoDB-backed integration tests exercise signup/login/profile access, recipient-only connection review, accepted connection retrieval, and duplicate signup handling.

Run unit and HTTP tests with `npm test`. Start a local MongoDB instance and run `npm run test:integration` for database-backed tests. GitHub Actions runs both suites against a MongoDB 7 service, alongside `npm ci` and `npm audit --audit-level=high`, on pushes and pull requests to `main`.

## Project structure

```text
src/
├── app.js
├── auth.js
├── config/database.js
├── middleware/
│   └── security.js
├── models/
│   ├── connectionRequest.js
│   └── user.js
├── routes/
│   ├── auth.js
│   ├── profile.js
│   ├── requests.js
│   └── users.js
└── utils/
    ├── matchingService.js
    └── validations.js
tests/
├── app.test.js
├── matchingService.test.js
└── validations.test.js
```

## Roadmap

- Distributed rate limiting and structured request logging.
- Authenticated route integration tests against an isolated MongoDB database.
- OpenAPI documentation and deployment pipeline.
- Frontend dashboard for discovery and collaboration profiles.
