package dashscope

import (
	"encoding/json"
	"flag"
	"fmt"
	"io"

	"gitea.nkit.top/xurx/Ordiweft/pkg/pluginhost"
)

const ManifestCommandName = "bailian-manifest"

// ManifestCommand preserves the offline manifest used by historical packers.
func ManifestCommand(args []string, out io.Writer) error {
	flags := flag.NewFlagSet(ManifestCommandName, flag.ContinueOnError)
	flags.SetOutput(io.Discard)
	version := flags.String("version", "", "release version")
	if err := flags.Parse(args); err != nil || flags.NArg() != 0 || !pluginhost.ValidVersion(*version) {
		return fmt.Errorf("bailian-manifest requires a package version")
	}
	m := PortableManifest(New().Manifest(), *version)
	encoder := json.NewEncoder(out)
	encoder.SetIndent("", "  ")
	return encoder.Encode(m)
}
