// Command declarations prints reviewed, offline declarations for the package
// generator. It reads no credentials, installs nothing and contacts no services.
package main

import (
	"encoding/json"
	"log"
	"os"

	catalog "github.com/xurunxin/ordiweft-plugins/native/model-gateway"
)

func main() {
	out := map[string]map[string]map[string]string{}
	for _, m := range catalog.Catalog() {
		target, ok := catalog.PhysicalMapping(m)
		if !ok {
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
	if err := json.NewEncoder(os.Stdout).Encode(out); err != nil {
		log.Fatal(err)
	}
}
