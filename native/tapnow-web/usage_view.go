package tapnowweb

import (
	"context"
	"fmt"
	"math"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"gitea.nkit.top/xurx/Ordiweft/internal/plugincontrol"
)

var usageCategoryLabels = map[string]string{"agent": "Agent"}

func usageViewPath(load string, page, pageSize int, filter UsageFilter) string {
	q := url.Values{}
	q.Set("load", load)
	q.Set("page", strconv.Itoa(page))
	q.Set("pageSize", strconv.Itoa(pageSize))
	if filter.From != "" {
		q.Set("from", filter.From)
	}
	if filter.To != "" {
		q.Set("to", filter.To)
	}
	if filter.Model != "" {
		q.Set("model", filter.Model)
	}
	if filter.Operator != "" {
		q.Set("operator", filter.Operator)
	}
	return "/usage-view?" + q.Encode()
}

func usageNumberCell(value float64) plugincontrol.UsageCellView {
	return plugincontrol.UsageCellView{Text: strconv.FormatFloat(value, 'f', -1, 64), Format: "number"}
}

func usageOptionalNumberCell(value *float64) plugincontrol.UsageCellView {
	if value == nil {
		return plugincontrol.UsageCellView{Text: "", Format: "number"}
	}
	return usageNumberCell(*value)
}

func usageAggregateTable(title string, rows []Aggregate) plugincontrol.UsageTableView {
	out := make([]plugincontrol.UsageRowView, 0, len(rows))
	for _, row := range rows {
		name := row.Name
		if name == "" {
			name = "未提供"
		}
		out = append(out, plugincontrol.UsageRowView{Cells: []plugincontrol.UsageCellView{
			{Text: name},
			usageNumberCell(row.Consumed),
			usageNumberCell(row.Deposited),
			{Text: strconv.Itoa(row.Count)},
		}})
	}
	return plugincontrol.UsageTableView{
		Title:   title,
		Columns: []string{"名称", "消费", "充值", "笔数"},
		Rows:    out,
	}
}

func usageStatus(page *UsagePage) string {
	if page == nil {
		return ""
	}
	var parts []string
	parts = append(parts, fmt.Sprintf("统计范围：%s · %d 条", page.Summary.Scope, page.Summary.Count))
	if page.SyncedAt > 0 {
		complete := "缓存不完整"
		if page.Complete {
			complete = "全量同步完成"
		}
		parts = append(parts, fmt.Sprintf("同步 %s · %s", time.UnixMilli(page.SyncedAt).Format("2006-01-02 15:04:05"), complete))
	}
	return strings.Join(parts, " · ")
}

func renderUsageView(page *UsagePage, cached bool, pageNum, pageSize int, filter UsageFilter, configured bool) plugincontrol.UsageView {
	if pageNum < 1 {
		pageNum = 1
	}
	if pageSize < 1 {
		pageSize = 50
	}
	act := func(id, label, method, path, icon, variant string) plugincontrol.ConnectionAction {
		return plugincontrol.ConnectionAction{ID: id, Label: label, Method: method, Prefix: "admin", Path: path, Icon: icon, Variant: variant, Disabled: !configured}
	}
	actions := []plugincontrol.ConnectionAction{
		act("usage-live", "读取交易页", http.MethodGet, usageViewPath("live", 1, 50, UsageFilter{}), "file", "ghost"),
		act("usage-cached", "读取已同步缓存", http.MethodGet, usageViewPath("cached", 1, 50, UsageFilter{}), "database", "ghost"),
		act("usage-sync", "同步全部交易", http.MethodPost, "/usage-sync-view", "refresh", "ghost"),
	}
	view := plugincontrol.UsageView{
		Title:       "用量与交易",
		Description: "普通钱包与赠送额度分开统计。图像数量、视频秒数及模型从交易描述解析；仅已完成交易计入金额。每日汇总和日期筛选采用 UTC。",
		Status:      usageStatus(page),
		Actions:     actions,
		Filters: []plugincontrol.UsageFilterView{
			{Key: "from", Label: "开始日期", Type: "date", Value: filter.From},
			{Key: "to", Label: "结束日期（含当日）", Type: "date", Value: filter.To},
			{Key: "model", Label: "模型", Type: "text", Value: filter.Model, Placeholder: "精确模型名称"},
			{Key: "operator", Label: "操作者", Type: "text", Value: filter.Operator, Placeholder: "精确联系方式"},
		},
		FiltersVisible: page != nil && cached,
	}
	if page == nil {
		return view
	}
	view.FilterAction = &plugincontrol.ConnectionAction{
		ID: "usage-filter", Label: "筛选缓存", Method: http.MethodGet, Prefix: "admin", Path: "/usage-view",
		Query: map[string]string{"load": "cached", "page": "1", "pageSize": "50"}, Variant: "ghost", Icon: "filter",
	}
	view.Cards = []plugincontrol.UsageCardView{
		{Title: "普通钱包", Lines: []string{
			"消费 " + usageFloat(page.Summary.Main.Consumed) + " Tapies",
			"充值 " + usageFloat(page.Summary.Main.Deposited) + " · 净变动 " + usageFloat(page.Summary.Main.Net),
		}},
		{Title: "赠送额度", Lines: []string{
			"消费 " + usageFloat(page.Summary.Quota.Consumed) + " Tapies",
			"入账 " + usageFloat(page.Summary.Quota.Deposited) + " · 净变动 " + usageFloat(page.Summary.Quota.Net),
		}},
		{Title: "生成用量（含赠送额度）", Lines: []string{
			usageFloat(page.Summary.ImageCount) + " 张图片 · " + usageFloat(page.Summary.VideoSeconds) + " 秒视频",
		}},
	}
	view.Groups = []plugincontrol.UsageTableView{
		usageAggregateTable("模型消费（普通钱包）", page.Summary.ByModel),
		usageAggregateTable("操作者（普通钱包）", page.Summary.ByOperator),
		usageAggregateTable("每日趋势（UTC）（普通钱包）", page.Summary.ByDay),
	}
	rows := make([]plugincontrol.UsageRowView, 0, len(page.Transactions))
	for _, t := range page.Transactions {
		category := usageCategoryLabels[t.Category]
		if category == "" {
			category = "直接调用"
		}
		rows = append(rows, plugincontrol.UsageRowView{
			Cells: []plugincontrol.UsageCellView{
				{Text: strconv.FormatInt(t.At, 10), Format: "datetime"},
				{Text: t.Operator},
				{Text: t.Model, Sub: category + " · " + t.Kind},
				{Text: t.Type, Sub: t.Status},
				usageNumberCell(t.Amount),
				usageOptionalNumberCell(t.Usage),
				usageOptionalNumberCell(t.Balance),
			},
			Detail: t.Description,
		})
	}
	view.Table = &plugincontrol.UsageTableView{
		Columns:      []string{"时间", "操作者", "模型 / 来源", "类型 / 状态", "金额", "用量", "交易后余额"},
		Rows:         rows,
		DetailHeader: "描述",
		DetailLabel:  "查看",
		HideLabel:    "收起",
	}
	view.Pagination = &plugincontrol.UsagePaginationView{
		Page: page.Page, PageSize: page.PageSize, Total: page.Total,
		Label: fmt.Sprintf("第 %d 页 · 共 %d 条", page.Page, page.Total),
	}
	source, activeFilter := "live", UsageFilter{}
	if cached {
		source, activeFilter = "cached", filter
	}
	previousPage := page.Page
	if previousPage > 1 {
		previousPage--
	}
	nextPage := page.Page
	if page.Page*page.PageSize < page.Total {
		nextPage++
	}
	view.Pagination.Previous = &plugincontrol.ConnectionAction{
		ID: "usage-prev", Label: "上一页", Method: http.MethodGet, Prefix: "admin",
		Path: usageViewPath(source, previousPage, pageSize, activeFilter), Disabled: page.Page <= 1,
	}
	view.Pagination.Next = &plugincontrol.ConnectionAction{
		ID: "usage-next", Label: "下一页", Method: http.MethodGet, Prefix: "admin",
		Path: usageViewPath(source, nextPage, pageSize, activeFilter), Disabled: page.Page*page.PageSize >= page.Total,
	}
	return view
}

func usageFloat(value float64) string {
	if math.IsNaN(value) || math.IsInf(value, 0) {
		return "0"
	}
	rounded := math.Round(value*100) / 100
	return strconv.FormatFloat(rounded, 'f', -1, 64)
}

func (c *Controller) usageView(ctx context.Context, req plugincontrol.Request) (plugincontrol.Response, *plugincontrol.Error) {
	q := req.Query
	pageNum, pageSize := 1, 50
	var err error
	if q.Has("page") {
		pageNum, err = strconv.Atoi(q.Get("page"))
	}
	if err == nil && q.Has("pageSize") {
		pageSize, err = strconv.Atoi(q.Get("pageSize"))
	}
	if err != nil {
		return plugincontrol.Response{}, plugincontrol.Err(400, "bad_request", "invalid pagination")
	}
	filter := UsageFilter{From: q.Get("from"), To: q.Get("to"), Model: q.Get("model"), Operator: q.Get("operator")}
	configured := c.Client != nil && c.Client.AuthStatus().Configured
	load := q.Get("load")
	if load == "" {
		return plugincontrol.Response{Status: 200, Body: renderUsageView(nil, false, pageNum, pageSize, filter, configured)}, nil
	}
	cached := load == "cached"
	if load != "cached" && load != "live" {
		return plugincontrol.Response{}, plugincontrol.Err(400, "bad_request", "invalid usage view source")
	}
	page, usageErr := c.Client.Usage(ctx, pageNum, pageSize, cached, filter)
	if usageErr != nil {
		return plugincontrol.Response{}, plugincontrol.Err(502, "provider_error", usageErr.Error())
	}
	return plugincontrol.Response{Status: 200, Body: renderUsageView(&page, cached, pageNum, pageSize, filter, configured)}, nil
}

func (c *Controller) usageSyncView(ctx context.Context, req plugincontrol.Request, host plugincontrol.Host) (plugincontrol.Response, *plugincontrol.Error) {
	page, err := c.Client.SyncUsage(ctx)
	if err != nil {
		return plugincontrol.Response{}, plugincontrol.Err(502, "provider_error", err.Error())
	}
	if failure := c.importBilling(ctx, req, host); failure != nil {
		return plugincontrol.Response{}, failure
	}
	configured := c.Client.AuthStatus().Configured
	return plugincontrol.Response{Status: 200, Body: renderUsageView(&page, true, 1, page.PageSize, UsageFilter{}, configured)}, nil
}
