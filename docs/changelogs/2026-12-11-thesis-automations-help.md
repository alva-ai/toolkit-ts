# docs(thesis): automations help matches the feeds-only attach

Local record. Primary record: alva-backend
`docs/changelogs/2026-12-10-thesis-automation-attach.md` (redesign,
alva-backend#4262).

The shipped backend attaches automations (feeds) only. A Thesis attachment
is a feed on its latest published version, carries to new versions and is
visible to the Thesis's readers. `--cronjob` (`cronjobId`) is refused with
INVALID_ARGUMENT "only automations attach to a thesis". The CLI help, the
agent help, the `theses` SDK docs and the README now say so. The
`--cronjob` flag stays so the server's error reaches the caller. This
supersedes the cronjob wording in `2026-12-10-thesis-automations-cli.md`.
