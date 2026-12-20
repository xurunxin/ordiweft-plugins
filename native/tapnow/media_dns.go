package tapnow

import (
	"context"
	"net"

	"gitea.nkit.top/xurx/Ordiweft/pkg/plugincontrol/mediafetch"
)

func lookupMediaIPs(ctx context.Context, host string) ([]net.IPAddr, error) {
	return mediafetch.LookupIPs(ctx, host)
}
