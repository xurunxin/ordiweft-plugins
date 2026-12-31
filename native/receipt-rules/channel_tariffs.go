// SPDX-License-Identifier: Apache-2.0
package receipts

import (
	"encoding/json"
	"maps"
	"slices"
	"sync"
)

// The model sets are reviewed with the four releases. Never infer prices for
// an alias, a newly declared model, or an operator-supplied tariff file.
var channelTariffs = sync.OnceValue(func() string {
	type record = map[string]json.RawMessage
	var root record
	decode := func(raw []byte, dst any) {
		if err := json.Unmarshal(raw, dst); err != nil {
			panic(err)
		}
	}
	encode := func(v any) json.RawMessage {
		raw, err := json.Marshal(v)
		if err != nil {
			panic(err)
		}
		return raw
	}
	decode([]byte(tariffs), &root)
	var base []record
	decode(root["prices"], &base)
	prices := slices.Clone(base)
	seed := []string{"doubao-seedream-5-5-261028", "doubao-seedream-5-0-pro-260628", "doubao-seedream-5-0-flash-260915",
		"doubao-seedream-5-0-260128", "doubao-seedream-4-5-251128", "doubao-seedream-4-0-250828",
		"doubao-seedance-2-5-260628", "doubao-seedance-2-5-flash-261115", "doubao-seedance-2-0-260128",
		"doubao-seedance-2-0-fast-260128", "doubao-seedance-2-0-mini-260615", "doubao-seed-audio-1-5-261128"}
	mini := []string{"speech-2.8-hd", "speech-2.8-turbo", "speech-2.6-hd", "speech-2.6-turbo", "music-3.0", "voice-design", "MiniMax-H3-Image",
		"MiniMax-H3-Image-Highspeed", "MiniMax-H3", "MiniMax-H3-Highspeed", "MiniMax-H3-Lite", "MiniMax-H3-Max"}
	for _, spec := range []struct {
		provider, original string
		models             []string
		subscription       bool
	}{
		{"jimeng", "volcengine", slices.Concat(seed, []string{"doubao-seedance-2-6-261215", "doubao-seedance-2-6-flash", "happywan"}), true},
		{"volcengine-ark", "volcengine", slices.Concat(seed, []string{"seed-audio-1.0"}), false},
		{"minimax-design", "minimax", slices.Concat(mini, []string{"nano_banana_2_flash", "nano_banana_2", "elevenlabs-music-v2", "happywan", "happywan-prime", "wan3.0-video", "wan3.0-video-prime", "kling-v3-omni-video", "seed-audio-1.0"}), true},
		{"minimax-asr", "minimax", []string{"asr-1.0"}, false},
		{"minimax-api", "minimax", slices.Concat(mini, []string{"MiniMax-H3-Regeneration", "asr-1.0"}), false},
	} {
		for _, price := range base {
			var source, model string
			decode(price["provider"], &source)
			decode(price["model"], &model)
			if source != spec.original || !slices.Contains(spec.models, model) {
				continue
			}
			next := maps.Clone(price)
			next["provider"] = encode(spec.provider)
			delete(next, "aliases")
			prices = append(prices, next)
		}
		for _, section := range []string{"sources", "metering", "quantities", "credits", "budgets"} {
			var table record
			decode(root[section], &table)
			value, ok := table[spec.original]
			if !ok || section == "credits" && !spec.subscription {
				continue
			}
			// A wildcard describes the shared unit, not a grant for a missing model.
			if section == "budgets" || section == "quantities" {
				var fields, models record
				decode(value, &fields)
				if section == "budgets" {
					models = fields
				} else {
					decode(fields["video"], &models)
				}
				for id := range models {
					if id != "*" && !slices.Contains(spec.models, id) {
						delete(models, id)
					}
				}
				if section == "quantities" {
					fields["video"] = encode(models)
				}
				value = encode(fields)
			}
			table[spec.provider] = value
			root[section] = encode(table)
		}
	}
	root["prices"] = encode(prices)
	return string(encode(root))
})
