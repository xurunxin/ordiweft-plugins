package codexauth

import (
	"errors"
	"flag"
	"os"
	"path/filepath"

	"gitea.nkit.top/xurx/Ordiweft/pkg/channels/codexaccount/codexbridge"
	"gitea.nkit.top/xurx/Ordiweft/pkg/pluginhost"
)

// Options are bound only at server startup. A package or remote client cannot
// choose a filesystem path, executable or process environment.
type Options struct {
	Home                       string
	binary                     string
	managed, reuse, allowReuse bool
	invalidDeployment          bool
}

func (o *Options) Flags(fs *flag.FlagSet) {
	// The old split entrypoint supplied these flags before every start.
	// Ignore the environment hint outside that entrypoint.
	home, mode := "", ""
	if os.Getenv("ORDIWEFT_SPLIT_BACKEND") == "1" {
		home, mode = "/owner-codex", os.Getenv("ORDIWEFT_CODEX_MODE")
	}
	o.invalidDeployment = mode != "" && mode != "direct" && mode != "existing" && mode != "managed"
	fs.StringVar(&o.Home, "codex-home", home, "Codex 主目录（默认取 CODEX_HOME 或 ~/.codex）")
	fs.BoolVar(&o.managed, "codex-managed-login", mode == "managed", "Enable owner-confirmed official server Codex login in a dedicated profile")
	fs.StringVar(&o.binary, "codex-binary", "codex", "Official native Codex executable (tested 0.162.0)")
	fs.BoolVar(&o.reuse, "codex-reuse-login", mode == "existing", "Reuse an explicitly selected existing owner official profile; requires absolute -codex-home")
	fs.BoolVar(&o.allowReuse, "codex-allow-reuse-login", false, "Allow administrator to select the fixed existing profile specified by absolute -codex-home")
}

func (o Options) Validate() error {
	if o.invalidDeployment {
		return errors.New("invalid account deployment mode")
	}
	if (o.reuse || o.allowReuse) && !filepath.IsAbs(o.Home) {
		return errors.New("reuse requires an explicit absolute official Codex profile")
	}
	return nil
}

func (o Options) Open(dir string) (pluginhost.AccountStore, pluginhost.AccountController, error) {
	if err := o.Validate(); err != nil {
		return nil, nil, err
	}
	if !o.managed && !o.reuse && !o.allowReuse {
		return NewStore(o.Home), nil, nil
	}
	existing, initial := "", "dedicated"
	if o.reuse || o.allowReuse {
		existing = o.Home
	}
	if o.reuse {
		initial = "existing"
	}
	profiles, err := codexbridge.NewProfiles(o.binary, filepath.Join(dir, "codex-account"), existing, filepath.Join(dir, "codex-account-workspace"), filepath.Join(dir, "codex-profile.json"), initial)
	if err != nil {
		return nil, nil, err
	}
	return NewManagedStore(profiles.ProfileHome(), profiles.Refresh), profiles, nil
}

// AccountPolicy and Open are bound through the same reviewed deployment
// options, so the server does not select an independently configured issuer.
func (Options) AccountPolicy() pluginhost.ManagedAccountPolicy { return Policy() }
