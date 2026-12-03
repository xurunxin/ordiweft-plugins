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
