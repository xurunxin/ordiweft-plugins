// Command declarations prints reviewed, offline declarations for the package
// generator. It reads no credentials, installs nothing and contacts no services.
package main

import (
	"encoding/json"
	"flag"
	"log"
	"os"

	catalog "github.com/xurunxin/ordiweft-plugins/native/model-gateway"
)

func main() {
	aliases := flag.Bool("aliases", false, "print secondary keys separately for review, never overwrite primary declarations")
	additional := flag.Bool("additional", false, "print only the additional reviewed declarations, instead of the four split channels")
	flag.Parse()
	if err := json.NewEncoder(os.Stdout).Encode(proposals(*additional || *aliases, *aliases)); err != nil {
		log.Fatal(err)
	}
}

func declarations(additional bool) map[string]map[string]map[string]string {
	return proposals(additional, false)
}
func proposals(additional, aliases bool) map[string]map[string]map[string]string {
	seen := map[[2]string]string{}
	out := map[string]map[string]map[string]string{}
	for _, m := range catalog.Catalog() {
		target, ok := catalog.PhysicalMapping(m)
		if additional {
			target, ok = m, catalog.Additional(m)
		}
		if !ok {
			continue
		}
		id := [2]string{target.Provider, target.Model}
		prev := seen[id]
		alias := prev != "" && prev != target.Key
		if alias && (target.Provider != "apimart" || target.Route != "api-extended") {
			log.Fatal("unreviewed alias")
		}
		seen[id] = target.Key
		if aliases != alias {
			continue
		}
		if out[target.Provider] == nil {
			out[target.Provider] = map[string]map[string]string{}
		}
		rows := out[target.Provider]
		if prev := rows[target.Model]; prev != nil && prev["key"] != target.Key {
			log.Fatal("conflicting model declarations")
		}
		rows[target.Model] = map[string]string{"key": target.Key, "channelId": target.Provider + "/" + target.Route, "converter": "v1", "receipt": "channel-v1"}
	}
	return out
}
