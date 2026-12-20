package modelpricing

import sdk "gitea.nkit.top/xurx/Ordiweft/pkg/pluginpricing"

// Subscription metadata is separate from model rates. These labels and
// account states never authorize spending or change a metered cost.
func SubscriptionCatalog() sdk.SubscriptionCatalog {
	return sdk.SubscriptionCatalog{
		CreditLabels: map[string]string{"MINIMAX_CREDIT": "MiniMax 积分"},
		Plans: map[string]sdk.PlanProfile{
			"chatgpt": {Label: "ChatGPT", StatusTopic: "chatgpt",
				AllowedStatuses: []string{"empty", "signed_out", "stored", "limited", "review", "recovery_required"},
				StatusNotices: map[string]string{
					"limited": "用量受限，已暂停。请在运营概览中核对用量。",
					"review":  "用量待核对，已暂停。请检查原请求。",
					"stored":  "", "empty": "", "signed_out": "",
				}},
			"opencode-go": {Label: "OpenCode Go", MonthlyRequired: true},
			"minimax":     {Label: "MiniMax"},
		},
		LegacyPlans: []sdk.LegacyPlan{{Name: "minimax-plan", Unavailable: "MiniMax Agent 订阅额度暂不可用"}},
		APIBalances: []sdk.BalanceSource{
			{Provider: "apimart", Label: "APIMart", Unit: "积分"},
			{Provider: "fish-audio", Label: "Fish Audio", Unit: "API credit"},
		},
		ChannelBalances: []sdk.BalanceSource{
			{Provider: "minimax", Label: "MiniMax Design", Unit: "订阅积分"},
			{Provider: "volcengine", Label: "即梦", Unit: "订阅积分"},
		},
	}
}
