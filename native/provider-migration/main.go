// Command provider-migration only accepts an offline canvas document.
// No connection string, production write or image submission is supported.
package main

import (
	"bytes"
	"crypto/sha256"
	_ "embed"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"unicode/utf8"

	"gitea.nkit.top/xurx/Ordiweft/pkg/pluginmigration"
)

//go:embed rules.json
var mapping []byte
var invalid = errors.New("invalid or ambiguous offline canvas export")

// Map decoding would silently drop duplicate keys. Reject ambiguity before
// touching a node, including duplicate keys in opaque provider settings.
func unique(d *json.Decoder, depth int) error {
	if depth > 256 {
		return invalid
	}
	t, err := d.Token()
	if err != nil {
		return invalid
	}
	if t != json.Delim('{') && t != json.Delim('[') {
		return nil
	}
	seen := map[string]bool{}
	for d.More() {
		if t == json.Delim('{') {
			key, err := d.Token()
			k, ok := key.(string)
			if err != nil || !ok || seen[k] {
				return invalid
			}
			seen[k] = true
		}
		if err := unique(d, depth+1); err != nil {
			return err
		}
	}
	_, err = d.Token()
	return err
}

func project(body, styles []byte) ([]byte, int, error) {
	if !json.Valid(body) || !utf8.Valid(body) {
		return nil, 0, invalid
	}
	d := json.NewDecoder(bytes.NewReader(body))
	d.UseNumber()
	if unique(d, 0) != nil {
		return nil, 0, invalid
	}
	var doc map[string]json.RawMessage
	var nodes, edges []json.RawMessage
	var list []struct{ ID, Text string }
	if json.Unmarshal(body, &doc) != nil || json.Unmarshal(doc["nodes"], &nodes) != nil || nodes == nil || json.Unmarshal(doc["edges"], &edges) != nil || edges == nil || json.Unmarshal(styles, &list) != nil || len(list) == 0 {
		return nil, 0, invalid
	}
	lookup := map[string]string{}
	for _, item := range list {
		if item.ID == "" || lookup[item.ID] != "" {
			return nil, 0, invalid
		}
		lookup[item.ID] = item.Text
	}
	rules, err := pluginmigration.Parse(mapping)
	if err != nil {
		return nil, 0, err
	}
	before := append([]json.RawMessage(nil), nodes...)
	rules.Project(nodes, lookup)
	n := 0
	for i, raw := range nodes {
		if !bytes.Equal(raw, before[i]) {
			n++
		}
	}
	if n == 0 {
		return body, 0, nil
	}
	doc["nodes"], err = json.Marshal(nodes)
	if err != nil {
		return nil, 0, err
	}
	out, err := json.Marshal(doc)
	return out, n, err
}

func read(path string) ([]byte, error) {
	f, err := os.Open(path)
	if err != nil {
		return nil, invalid
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil || !info.Mode().IsRegular() {
		return nil, invalid
	}
	const max = 128 << 20
	b, err := io.ReadAll(io.LimitReader(f, max+1))
	if err != nil || len(b) > max {
		return nil, invalid
	}
	return b, nil
}
func save(path string, b []byte) error {
	f, err := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
	if err != nil {
		return err
	}
	_, e := f.Write(b)
	return errors.Join(e, f.Close())
}
func run() error {
	in := flag.String("input", "", "exported canvas JSON")
	styles := flag.String("styles", "", "reviewed style_templates.json")
	output := flag.String("out", "", "optional new file, dry-run if omitted")
	flag.Parse()
	if flag.NArg() != 0 {
		return invalid
	}
	body, err := read(*in)
	if err != nil {
		return err
	}
	templates, err := read(*styles)
	if err != nil {
		return err
	}
	out, n, err := project(body, templates)
	if err != nil {
		return err
	}
	again, count, err := project(out, templates)
	if err != nil || count != 0 || !bytes.Equal(out, again) {
		return invalid
	}
	if *output != "" && save(*output, out) != nil {
		return errors.New("cannot create new output file")
	}
	fmt.Printf("changed=%d written=%t original=%x projected=%x\n", n, *output != "", sha256.Sum256(body), sha256.Sum256(out))
	return nil
}
func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
