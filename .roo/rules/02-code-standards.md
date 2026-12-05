# Engineering Standards

- **Correctness & Verification**: Never claim tests, builds, or checks pass without running them after your final edit and observing full output.
- **Minimal, Modular Changes**: Keep functions focused, avoid duplicating logic, and preserve existing comments/docstrings unless obsolete.
- **Security Hygiene**: Never commit secrets, API keys, `.env` files, or credentials. Validate external inputs and guard against injection/path-traversal bugs.
- **Shell Script Hygiene**: Use `set -euo pipefail`, quote variable expansions, and avoid GNU-only flags (`sed -i`) so scripts work on macOS and Linux.
- **Conventional Commits**: Use clear prefixes (`feat:`, `fix:`, `chore:`, `docs:`, `refactor:`, `test:`) when committing changes.
