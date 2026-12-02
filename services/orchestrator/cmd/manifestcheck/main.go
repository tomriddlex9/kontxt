// manifestcheck verifies publisher signatures and compiles all CEL before startup.
package main

import (
	"flag"
	"fmt"
	"os"
	"time"

	"contextstudio/orchestrator/internal/engine"
	"contextstudio/orchestrator/internal/gateway"
	"contextstudio/orchestrator/internal/identity"
	"contextstudio/orchestrator/internal/manifest"
	"contextstudio/orchestrator/internal/rules"
)

func main() {
	dir := flag.String("dir", "../../.local/manifests", "signed manifest directory")
	key := flag.String("key", "../../.local/keys/manifest-public.pem", "Ed25519 public PEM")
	flag.Parse()
	if err := check(*dir, *key); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func check(dir, key string) error {
	pub, err := identity.LoadPublicKey(key)
	if err != nil {
		return err
	}
	ms, err := manifest.LoadDir(dir, pub)
	if err != nil {
		return err
	}
	c, err := rules.NewCompiler()
	if err != nil {
		return err
	}
	e := engine.New(gateway.New(time.Second, time.Minute), c, pub)
	for _, m := range ms {
		if err = e.Load(m); err != nil {
			return err
		}
	}
	fmt.Printf("Verified signatures and compiled CEL for %d manifests\n", len(ms))
	return nil
}
