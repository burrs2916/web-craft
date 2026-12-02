//! Compile-time projection of the TS Capability Registry.
//!
//! `agent-api/actions.json` is generated from `src/canvasops/capabilities.ts`
//! (the single source of truth). `build.rs` compiles it into this module so
//! both the HTTP/MCP agent API and the in-app AI tool read the exact same
//! vocabulary, descriptions, routing owners and guardrail classes.
//!
//! Do not hand-edit the generated items; fix the TS registry and re-run
//! `npm run gen:api` before a Rust build.

include!(concat!(env!("OUT_DIR"), "/canvas_ops_actions.rs"));
