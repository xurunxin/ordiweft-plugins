# Public generation SDK

`github.com/xurunxin/ordiweft-plugins/sdk/aigc` is the independently versioned
Go contract and validation module for generation adapters. It imports only the
standard library and provides no host, credentials or permission to execute.

This is the maintained implementation. Its initial files are byte-for-byte
promoted from the already public SDK snapshot identified by `UPSTREAM.json`,
including the original Apache-2.0 LICENSE and NOTICE. Existing versioned
source bundles remain immutable historical snapshots; they are not a second
maintained implementation. New SDK changes belong here.

Pin an exact reviewed module version. Consumers must not require the host root
module, use a host checkout, or add a local path replace. Build with
`GOWORK=off go build ./...`. The repository root has multiple modules; checks
must explicitly include this directory and each affected adapter.

Music and video generation models may declare `outputKinds: ["text"]` for a
single UTF-8 text result. Return one text medium validated by `ValidatePromptText`.
A text result cannot be mixed with audio, video or other media in that model.

Each model can declare `referenceMedia` per input kind (`image`, `video`, or
`audio`). The declaration supports exact MIME types, a byte cap, minimum and
maximum side length and pixel area, aspect ratio, a per-file duration range
and a total duration cap. Durations are in milliseconds. Omitted limits are
unrestricted. The host checks the original files before admission. Declare
`generation.reference-media-limits@1` in the package's host compatibility when
the package requires this preflight.
