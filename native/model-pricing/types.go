package modelpricing

import "gitea.nkit.top/xurx/Ordiweft/pkg/pluginpricing"

var _ pluginpricing.Catalog = (*Catalog)(nil)

type Rates = pluginpricing.Rates
type Tier = pluginpricing.Tier
type Cost = pluginpricing.Cost
type Quote = pluginpricing.Quote
type InputCapabilities = pluginpricing.InputCapabilities
type SourceStatus = pluginpricing.SourceStatus
type OfficialSnapshot = pluginpricing.OfficialSnapshot
