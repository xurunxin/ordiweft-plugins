# Official account protocol snapshot

These seven JSON schemas were generated from the installed official OpenAI Codex CLI **0.162.0** using `codex app-server generate-json-schema`. `manifest.json` records their SHA256 digests; the protocol test checks their exact bytes. `.gitattributes` preserves those bytes across Windows checkouts. They are evidence for the account bridge, not a browser RPC API.

Upstream: [openai/codex](https://github.com/openai/codex). The upstream Apache-2.0 [LICENSE](LICENSE) and [NOTICE](NOTICE) are preserved here for this generated material. This attribution does not select or change a license for the surrounding repository. Runtime bridge code exposes only the methods documented in `docs/API-CONTRACT.md`.
