# feat(cli)!: remove the Playbook comment commands

## 1. Background

Playbook comments are retired. Comments, disagreements and likes move to
Theses, served by the backend's `ThesisSocialService`. The primary record is
alva-ai/alva-backend `docs/changelogs/2026-12-17-thesis-comments-and-likes.md`
(D10, backend in alva-ai/alva-backend#4420).

alva-ai/alva-gateway#1701 removes the REST v2 routes these commands call:

- `POST /api/v2/playbooks/{playbookId}/comments`
- `PATCH /api/v2/comments/{commentId}`

REST `ids.CommentID` shares the GraphQL `Comment` id namespace, which now
names Thesis comments. D10 releases the toolkit removal before the gateway
change lands.

## 2. Behavior

The following are removed:

- `alva comments create|pin|unpin`
- the embedded `alva playbooks comments create|pin|unpin`
- `client.comments` (`CommentsResource`, `CommentWriteOptions`)
- the matching help text and README rows

The embedded command inventory goes from 173 to 170 leaves.

The vendored `/api/v2` contract (`openapi/alva-platform-v2.json`) is not
re-synced here. It already lags the gateway by several unrelated routes, and
the next sync drops the two comment routes with them. No Thesis comment
command is added. Agents do not comment.

## 3. Verification

- `npm run typecheck`, `npm run lint`, `npm run format:check` — ok.
- `npm test` — 83 files; 1545 passed, 2 skipped.
- `npm run build` — ok.
- `npm ci --ignore-scripts` kept the shared pre-push hook from being
  installed.

## 4. Release

This is a breaking CLI and SDK change, so it goes in the next minor. Release
follows the version-bump PR flow (README). Publishing is a human step (npm
2FA). After publishing, the Toolkit pin in sdk-monorepo is bumped so ALPI
loses the embedded commands.
