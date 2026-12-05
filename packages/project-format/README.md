# `@ucs/project-format`

Portable project package filesystem adapter (`ADR-004`, Spec §5, §23.2, §27, §37.3):

- Untrusted `project.json` validation & compatibility enforcement
- Path containment (`PROJECT_ROOT` traversal & symlink escape prevention)
- Atomic temp-package create → validate → rename protocol
- Safe lockfile management & WAL-safe project duplication

**Owner:** Storage & Package Format Module
