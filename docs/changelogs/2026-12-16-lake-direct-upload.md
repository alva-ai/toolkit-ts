# Lake direct upload of large objects

## What

- `client.lake.startObjectUpload` / `completeObjectUpload` call gateway
  #1689's `POST /me/dataset-object-uploads` and
  `POST /me/dataset-object-uploads/{uploadId}/complete`.
- `client.lake.uploadObject(body, {size, read}, options)` stores an object of
  up to 5 GiB without passing its bytes through Alva: it declares the object
  (size, SHA-256, optional MD5 that storage enforces), PUTs the bytes to the
  returned resumable session URL in `Content-Range` chunks (16 MiB by
  default, a multiple of 256 KiB), and records it. After a failed chunk
  (network error, 429, 5xx) it asks storage how many bytes it holds and
  resumes from there, with backoff, up to `retries` failures in a row. When
  the lake already holds the same content under the key, nothing is sent.
  No Alva credential is sent to storage.
- `alva lake objects put --file` sends a local file over 48 MiB this way
  (SHA-256 and MD5 computed locally, read 16 MiB at a time); smaller files
  and `--path` keep the inline 64 MiB route with server-side text
  extraction.
- `alva lake objects get --output <file>` downloads a whole object of any
  size in 32 MiB ranged reads and prints `{path, size, contentType, sha256}`;
  a file whose SHA-256 differs from the record's (the object was replaced
  mid-download) is refused.
- The vendored contract gains only the two upload paths and their schemas.

## Verification

- `npx vitest run` (new: chunking with a mid-upload 503 and resume, the
  already-stored shortcut, CLI `--file` over the threshold and `--output`
  ranges), `tsc --noEmit`, `eslint .`, `prettier --check .`.
