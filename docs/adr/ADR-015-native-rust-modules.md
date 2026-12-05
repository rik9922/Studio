# ADR-015: Native Rust modules
- Status: deferred
- Date: 2026-12-05
- Owners: Performance & Desktop Architecture Lead
- Requirements: §0.2 (Constraint 8), §4.2

## Context
While native Rust modules could theoretically accelerate large-file hashing, archive extraction, image processing, or computational geometry, Section 0.2.8 explicitly prohibits adding Rust before a measured requirement justifies it, and Section 4.2 requires profiling first.

## Decision drivers
- Avoid premature multi-toolchain complexity across macOS arm64 and Windows x64 (`rustc`/`cargo` is also not installed on the local development host).
- Optimize only against measured bottlenecks on agreed benchmark fixtures (§11.1).

## Options considered
1. **TypeScript / Node.js workers + native OS/SQLite primitives first; defer Rust until profiling proves a bottleneck.**
2. **Introduce Rust N-API / native crates upfront** (rejected — violates §0.2.8 and §4.2).

## Decision
**Deferred pending profiling.** Do not create `native/rust/` or require `rustc`/`cargo` unless measured benchmarks on 100k-word / 500-image fixtures demonstrate an unresolvable bottleneck in Node.js/TypeScript workers.

## Evidence / POC results
Local audit (`docs/product/REPOSITORY_AUDIT.md`) confirms `rustc`/`cargo` is absent; no profiling bottlenecks have been measured yet.

## Consequences and trade-offs
- Faster onboarding, simpler CI builds on macOS and Windows, and zero Rust ABI packaging overhead in v0.1.

## Security and licensing impact
- If Rust is introduced later, maintain `Cargo.lock` in VCS and audit crate licenses (`MIT OR Apache-2.0` preferred) in `DEPENDENCY_INVENTORY.md`.

## Revisit conditions
- Revisit only if measured profiling during Stages 1–5 proves Node.js workers cannot meet latency/memory targets.
